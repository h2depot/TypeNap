import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { enqueueSceneLayout } from '../Components/Browser/sceneLayoutQueue';
import { AppSurface } from '../Components/Workspace/AppBackground';
import './TabPages.css';

const TAB_TRANSITION = Object.freeze({
    coverMs: 90,
    revealMs: 150,
    contentReadyTimeoutMs: 600, // Wait for native creation, not URL loading.
    respectReducedMotion: true,
    easing: 'cubic-bezier(0.2, 0, 0, 1)',
});

const aborted = () => Object.assign(new Error('Tab transition cancelled'), { name: 'AbortError' });

// Wait only during a swap. Native creation/show/hide owns the shared queue;
// page navigation/loading is deliberately not part of this readiness condition.
function waitForTabContent(viewport, sceneQueue, signal, settings = TAB_TRANSITION) {
    return new Promise((resolve, reject) => {
        let frame, timer, frames = 0, finished = false;
        const finish = error => {
            if (finished) return;
            finished = true;
            cancelAnimationFrame(frame);
            clearTimeout(timer);
            signal.removeEventListener('abort', cancel);
            if (error) reject(error); else resolve();
        };
        const cancel = () => finish(aborted());
        const tick = () => {
            if (finished) return;
            if (++frames >= 2 && sceneQueue.isIdle() && !viewport.querySelector('[data-native-browser-pending]')) finish();
            else frame = requestAnimationFrame(tick);
        };
        if (signal.aborted) { reject(aborted()); return; }
        signal.addEventListener('abort', cancel, { once: true });
        timer = setTimeout(() => finish(), settings.contentReadyTimeoutMs);
        frame = requestAnimationFrame(tick);
    });
}

// A newer selection supersedes the old one; there is never an animation request queue.
function createTabTransition({ veil, swap, ready, onBusy, reducedMotion, onError = console.error,
    settings = TAB_TRANSITION }) {
    let current = null;
    const interrupt = () => {
        current?.abort.abort();
        current?.animation?.cancel();
    };
    const reset = () => {
        veil.style.opacity = '0'; veil.hidden = true; onBusy(false);
    };
    return {
        async show(target) {
            const replacing = !!current;
            interrupt();
            const job = current = { abort: new AbortController(), animation: null };
            const signal = job.abort.signal;
            const check = () => { if (signal.aborted || current !== job) throw aborted(); };
            const fade = async (from, to, ms) => {
                check();
                if (ms > 0 && veil.animate) {
                    job.animation = veil.animate([{ opacity: from }, { opacity: to }], { duration: ms, easing: settings.easing });
                    await job.animation.finished;
                    check(); job.animation = null;
                }
                veil.style.opacity = String(to);
            };
            try {
                onBusy(true);
                const instant = settings.respectReducedMotion !== false && reducedMotion();
                veil.hidden = instant;
                // Replacing an in-flight transition stays covered, without
                // briefly exposing the obsolete page between requests.
                if (!instant) await fade(replacing ? 1 : 0, 1, replacing ? 0 : settings.coverMs);
                check();
                await swap(target, signal);
                check();
                if (!instant) { await ready(signal); check(); await fade(1, 0, settings.revealMs); }
            } catch (error) {
                if (error.name !== 'AbortError' && !signal.aborted) onError(error);
            } finally {
                if (current === job) { current = null; reset(); }
            }
        },
        cancel() { interrupt(); current = null; reset(); },
    };
}

function useTabTransition({ tabs, selectedIndex, isActive, viewportRef, veilRef, settings = TAB_TRANSITION }) {
    const selectedId = tabs[selectedIndex]?.id;
    const [displayedId, setDisplayedId] = useState(selectedId);
    const [switching, setSwitching] = useState(false);
    const session = useRef({ controller: null, pending: null, disposed: false }).current;
    session.displayedId = displayedId;
    session.selectedId = selectedId;
    const order = JSON.stringify(tabs.map(tab => tab.id));

    useLayoutEffect(() => {
        session.disposed = false;
        const viewport = viewportRef.current;
        let restoreFocus = false;
        const controller = session.controller = createTabTransition({
            veil: veilRef.current,
            settings,
            reducedMotion: () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
            onError: error => { console.error('Tab transition failed', error); setDisplayedId(session.selectedId); },
            onBusy: value => {
                if (session.disposed) return;
                if (value) restoreFocus ||= viewport.contains(document.activeElement);
                setSwitching(value);
                if (!value && restoreFocus) {
                    // Never steal focus from a tab header or another UI control.
                    if (document.activeElement === document.body || viewport.contains(document.activeElement)) viewport.focus({ preventScroll: true });
                    restoreFocus = false;
                }
            },
            swap: (id, signal) => new Promise((resolve, reject) => {
                if (session.displayedId === id) { resolve(); return; }
                const abort = () => {
                    signal.removeEventListener('abort', abort);
                    if (session.pending?.id === id) session.pending = null;
                    reject(Object.assign(new Error('Tab swap cancelled'), { name: 'AbortError' }));
                };
                signal.addEventListener('abort', abort, { once: true });
                session.pending = { id, complete: () => { signal.removeEventListener('abort', abort); resolve(); } };
                setDisplayedId(id);
            }),
            ready: signal => waitForTabContent(viewport, enqueueSceneLayout, signal, settings),
        });
        const snap = () => { controller.cancel(); setDisplayedId(session.selectedId); };
        window.addEventListener('blur', snap);
        window.addEventListener('resize', snap);
        return () => {
            session.disposed = true; controller.cancel(); session.controller = null;
            window.removeEventListener('blur', snap);
            window.removeEventListener('resize', snap);
        };
    }, [viewportRef, veilRef, settings]);

    // Acknowledge the actual React commit, after the children's native layout
    // effects. Never reveal solely because a fixed animation timer elapsed.
    useLayoutEffect(() => {
        if (session.pending?.id === displayedId) {
            const pending = session.pending; session.pending = null; pending.complete();
        }
    }, [displayedId]);

    useLayoutEffect(() => {
        if (!isActive || !tabs.some(tab => tab.id === session.displayedId)) {
            session.controller?.cancel(); setDisplayedId(selectedId);
        } else if (selectedId !== session.displayedId || session.pending) {
            void session.controller?.show(selectedId);
        } else session.controller?.cancel();
    }, [selectedId, order, isActive, settings]);

    // Also cancel when an OS motion preference changes during an animation.
    useEffect(() => {
        const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
        const snap = () => { session.controller?.cancel(); setDisplayedId(session.selectedId); };
        preference?.addEventListener('change', snap);
        return () => preference?.removeEventListener('change', snap);
    }, []);
    return { displayedId, switching };
}

export default function TabPages({ tabs, selectedIndex, isActive, keepMounted, children, transitionSettings }) {
    const viewportRef = useRef(null);
    const veilRef = useRef(null);
    const { displayedId, switching } = useTabTransition({ tabs, selectedIndex, isActive, viewportRef, veilRef, settings: transitionSettings });
    return <div ref={viewportRef} className="tab-pages" data-tab-viewport tabIndex={-1} aria-busy={switching}>
        {tabs.map(tab => {
            const selected = tab.id === displayedId;
            const visible = isActive && selected;
            return <div key={tab.id} className="tab-pages__page" hidden={!selected}
                data-workspace-tab-type={tab.type} data-tab-page={tab.id}
                inert={!visible || switching} aria-hidden={!visible || switching}>
                <AppSurface className="app-page-background" />
                <div className="tab-pages__body" hidden={!visible}>
                    {(visible || keepMounted(tab)) && children(tab, { isActive: visible && !switching, isVisible: visible })}
                </div>
            </div>;
        })}
        <div ref={veilRef} className="tab-pages__veil" data-tab-transition-veil data-browser-overlay hidden aria-hidden="true" />
        <span className="tab-pages__announcement" aria-live="polite" aria-atomic="true">
            {isActive && !switching ? tabs.find(tab => tab.id === displayedId)?.title : ''}
        </span>
    </div>;
}
