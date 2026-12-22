import { useLayoutEffect, useRef } from 'react';
import { useTabStore } from '../store/tabStore';

// One selection surface, independent of the draggable header buttons.
// Follow drag positions directly; tab selection uses the CSS transition.
export default function useTabIndicator({ selectedIndex, appMode, order, dragging }) {
    const rowRef = useRef(null);
    const indicatorRef = useRef(null);
    const dragUntil = useRef(0);

    useLayoutEffect(() => {
        const row = rowRef.current;
        const indicator = indicatorRef.current;
        const buttons = [...row.querySelectorAll('[data-tab-header]')];
        let frame;
        if (dragging) dragUntil.current = Infinity;
        else if (dragUntil.current === Infinity) dragUntil.current = performance.now() + 250;

        const paint = (following = performance.now() < dragUntil.current) => {
            const state = useTabStore.getState();
            const visible = state.appMode === 'workspace' && !!buttons[state.selectedIndex];
            indicator.hidden = !visible;
            if (!visible) {
                buttons.forEach(button => button.parentElement.style.setProperty('--tab-selection-weight', '0'));
                return;
            }
            const selected = buttons[state.selectedIndex].getBoundingClientRect();
            const bounds = row.getBoundingClientRect();
            const x = selected.left - bounds.left + row.scrollLeft;
            const y = selected.top - bounds.top;
            indicator.dataset.following = String(following);
            indicator.style.transform = `translate3d(${x}px, ${y}px, 0)`;
            indicator.style.width = `${selected.width}px`;
            indicator.style.height = `${selected.height}px`;
            buttons.forEach((button, index) => button.parentElement.style.setProperty('--tab-selection-weight', index === state.selectedIndex ? '1' : '0'));
        };
        let initialResize = true;
        const resize = new ResizeObserver(() => {
            // Each selection reconnects the observer. Its initial delivery is
            // not a resize and must not interrupt the click transition.
            if (initialResize) initialResize = false;
            else paint(true);
        });
        resize.observe(row);
        buttons.forEach(button => resize.observe(button));
        paint();

        // DnD transforms do not trigger ResizeObserver. Follow them through the
        // drop transition too, rather than leaving the selection behind.
        const tick = () => {
            indicator.dataset.ready = 'true';
            if (performance.now() < dragUntil.current) {
                paint(true);
                frame = requestAnimationFrame(tick);
            } else paint();
        };
        frame = requestAnimationFrame(tick);

        const active = buttons[selectedIndex];
        if (active && appMode === 'workspace' && !dragging) {
            const bounds = active.getBoundingClientRect();
            const viewport = row.getBoundingClientRect();
            if (bounds.left < viewport.left || bounds.right > viewport.right) {
                const left = row.scrollLeft + (bounds.left < viewport.left ? bounds.left - viewport.left : bounds.right - viewport.right);
                row.scrollTo({ left, behavior: 'smooth' });
            }
        }
        return () => {
            cancelAnimationFrame(frame);
            resize.disconnect();
        };
    }, [selectedIndex, appMode, order, dragging]);

    return { rowRef, indicatorRef };
}
