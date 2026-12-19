import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { animate, useMotionValue, useTransform } from 'framer-motion';
import { listen } from '@tauri-apps/api/event';
import { useBrowserStore } from '../store/webbrowser/browserStore';
import { isContentZoomed } from './contentZoom';
import { reportTabPageProgress } from './tabPaging';
import { SWIPE_IDLE_MS, wheelPixels, movePage, landedPage } from './swipeGesture';

export default function useTabSwipe({ tabs, selectedIndex, isActive, onSelect, viewportRef }) {
    const position = useMotionValue(selectedIndex);
    const x = useTransform(position, value => `${-value * 100}%`);
    const [moving, setMoving] = useState(false);
    const latest = useRef(null);
    latest.current = { tabs, selectedIndex, isActive, onSelect };
    const gesture = useRef(null), timer = useRef(null), animation = useRef(null);
    const composing = useRef(false);
    const cancelRef = useRef(() => {});
    const order = tabs.map(tab => tab.id).join(',');
    useLayoutEffect(() => {
        const cancel = () => {
            clearTimeout(timer.current); animation.current?.stop(); gesture.current = null;
            position.set(latest.current.selectedIndex); setMoving(false); reportTabPageProgress();
        };
        cancelRef.current = cancel;
        cancel();
        return cancel;
    }, [selectedIndex, order, isActive, position]);
    useEffect(() => {
        const viewport = viewportRef.current;
        if (!viewport) return;
        let disposed = false, unlisten, last = -Infinity, allowed = null;
        const blocked = () => !latest.current.isActive || composing.current ||
            document.querySelector('[role="menu"], [role="dialog"], [role="tooltip"]');
        const input = packet => {
            const state = latest.current;
            if (disposed || blocked()) { cancelRef.current(); return; }
            const width = viewport.clientWidth;
            const delta = wheelPixels(packet, width);
            if (!width || !delta) return;
            if (!gesture.current) {
                if (Math.abs(delta.x) <= Math.abs(delta.y)) return;
                animation.current?.stop();
                gesture.current = { start: state.selectedIndex };
                setMoving(true);
            }
            position.set(movePage(position.get(), delta.x, width, gesture.current.start, state.tabs.length));
            clearTimeout(timer.current);
            timer.current = setTimeout(() => {
                if (!gesture.current || blocked()) { cancelRef.current(); return; }
                const target = landedPage(position.get(), latest.current.tabs.length);
                gesture.current = null;
                animation.current = animate(position, target, { duration: .28, ease: [.22, 1, .36, 1],
                    onComplete: () => { setMoving(false); latest.current.onSelect(target); reportTabPageProgress(); } });
            }, SWIPE_IDLE_MS);
        };
        const wheel = event => {
            const now = performance.now();
            if (now - last > SWIPE_IDLE_MS) allowed = null;
            last = now;
            if (event.defaultPrevented || event.ctrlKey || blocked() || isContentZoomed(event.target)) return;
            if (event.target.closest?.('[data-browser-overlay],button,input,textarea,[contenteditable="true"],header,nav,aside,[role="toolbar"],.graph-map')) { allowed = false; return; }
            for (const node of event.composedPath()) {
                if (node === viewport) break;
                if (node.nodeType === 1 && node.scrollWidth > node.clientWidth + 1 &&
                    /^(auto|scroll|overlay)$/.test(getComputedStyle(node).overflowX)) { allowed = false; return; }
            }
            if (allowed === null) allowed = Math.abs(event.deltaX) > Math.abs(event.deltaY);
            if (!allowed) return;
            event.preventDefault(); input(event);
        };
        const stopProgress = position.on('change', value => reportTabPageProgress(value));
        listen('browser-trackpad', ({ payload }) => {
            const state = latest.current;
            const tab = state.tabs[state.selectedIndex];
            if (tab && payload.label === useBrowserStore.getState().webviews[tab.id]) input(payload);
        }).then(stop => { if (disposed) stop(); else unlisten = stop; }).catch(console.error);
        const start = () => { composing.current = true; cancelRef.current(); };
        const end = () => { composing.current = false; };
        const cancel = () => cancelRef.current();
        viewport.addEventListener('wheel', wheel, { passive: false });
        window.addEventListener('compositionstart', start, true);
        window.addEventListener('compositionend', end, true);
        window.addEventListener('blur', cancel);
        window.addEventListener('resize', cancel);
        return () => {
            disposed = true; unlisten?.(); stopProgress(); cancel();
            viewport.removeEventListener('wheel', wheel);
            window.removeEventListener('compositionstart', start, true);
            window.removeEventListener('compositionend', end, true);
            window.removeEventListener('blur', cancel);
            window.removeEventListener('resize', cancel);
        };
    }, [viewportRef, position]);
    return { position, x, moving };
}
