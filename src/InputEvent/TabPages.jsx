import { useLayoutEffect, useRef, useState } from 'react';
import { hasOtherNativeBrowserSurface } from '../Components/Browser/nativeBrowserBridge';
import { AppSurface } from '../Components/Workspace/AppBackground';
import './TabPages.css';

const NATIVE_READY_TIMEOUT_MS = 600;

function nativeSurfaceFor(viewport, id) {
    return [...viewport.children].find(page => page.dataset.tabPage === String(id))
        ?.querySelector('[data-native-browser-target]');
}

function nativeSurfaceReady(target) {
    if (hasOtherNativeBrowserSurface(target)) return false;
    return !target?.hasAttribute('data-native-browser-target')
        || target.hasAttribute('data-native-browser-visible')
        || target.hasAttribute('data-native-browser-failed')
        || !!document.querySelector('[role="dialog"][aria-modal="true"]');
}

function useTabTransition(selectedId, isActive, viewportRef) {
    const [display, setDisplay] = useState(() => ({ id: selectedId, waiting: false }));
    const previousFocus = useRef(null);

    useLayoutEffect(() => {
        const viewport = viewportRef.current;
        if (!isActive) {
            previousFocus.current = null;
            if (display.id !== selectedId || display.waiting) setDisplay({ id: selectedId, waiting: false });
            return;
        }
        if (display.id !== selectedId) {
            const focused = document.activeElement;
            if (focused !== viewport && viewport.contains(focused)) previousFocus.current = focused;
            const target = nativeSurfaceFor(viewport, selectedId);
            const waiting = !!target || hasOtherNativeBrowserSurface();
            // Layout effects commit this swap before paint. Only a native handoff
            // needs an input lock while the destination is already painted.
            setDisplay({ id: selectedId, waiting });
            return;
        }
        if (!display.waiting) {
            if (previousFocus.current && (document.activeElement === document.body || document.activeElement === previousFocus.current)) {
                viewport.focus({ preventScroll: true });
            }
            previousFocus.current = null;
            return;
        }

        // Sample after the destination has committed. A newer selection cancels
        // this wait, and a stale completion cannot unlock a later handoff.
        const target = nativeSurfaceFor(viewport, selectedId);
        const finish = () => setDisplay(current => current === display ? { id: current.id, waiting: false } : current);
        let frame;
        const check = () => {
            if (nativeSurfaceReady(target)) finish();
            else frame = requestAnimationFrame(check);
        };
        check();
        const timeout = setTimeout(finish, NATIVE_READY_TIMEOUT_MS);
        return () => { cancelAnimationFrame(frame); clearTimeout(timeout); };
    }, [display, isActive, selectedId, viewportRef]);

    return display;
}

export default function TabPages({ tabs, selectedIndex, isActive, keepMounted, children }) {
    const viewportRef = useRef(null);
    const { id: displayedId, waiting: switching } = useTabTransition(tabs[selectedIndex]?.id, isActive, viewportRef);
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
        <span className="tab-pages__announcement" aria-live="polite" aria-atomic="true">
            {isActive && !switching ? tabs.find(tab => tab.id === displayedId)?.title : ''}
        </span>
    </div>;
}
