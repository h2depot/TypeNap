import { useLayoutEffect, useRef } from 'react';
import { useTabStore } from '../store/tabStore';
import { TAB_PAGE_PROGRESS } from './tabPaging';

// One selection surface, independent of the draggable header buttons. Native
// page scrolling drives it directly; clicks use the surface's CSS transition.
export default function useTabIndicator({ selectedIndex, appMode, order, dragging }) {
    const rowRef = useRef(null);
    const indicatorRef = useRef(null);
    const progress = useRef(null);
    const dragUntil = useRef(0);

    useLayoutEffect(() => {
        const row = rowRef.current;
        const indicator = indicatorRef.current;
        const buttons = [...row.querySelectorAll('[data-tab-header]')];
        let frame;
        progress.current = null;
        if (dragging) dragUntil.current = Infinity;
        else if (dragUntil.current === Infinity) dragUntil.current = performance.now() + 250;

        const paint = (following = progress.current !== null || performance.now() < dragUntil.current) => {
            const state = useTabStore.getState();
            const visible = state.appMode === 'workspace' && !!buttons[state.selectedIndex];
            indicator.hidden = !visible;
            if (!visible) {
                buttons.forEach(button => button.parentElement.style.setProperty('--tab-selection-weight', '0'));
                return;
            }
            const position = Math.max(0, Math.min(buttons.length - 1, progress.current ?? state.selectedIndex));
            const from = buttons[Math.floor(position)].getBoundingClientRect();
            const to = buttons[Math.ceil(position)].getBoundingClientRect();
            const amount = position % 1;
            const bounds = row.getBoundingClientRect();
            const x = from.left + (to.left - from.left) * amount - bounds.left + row.scrollLeft;
            const y = from.top + (to.top - from.top) * amount - bounds.top;
            indicator.dataset.following = String(following);
            indicator.style.transform = `translate3d(${x}px, ${y}px, 0)`;
            indicator.style.width = `${from.width + (to.width - from.width) * amount}px`;
            indicator.style.height = `${from.height + (to.height - from.height) * amount}px`;
            buttons.forEach((button, index) => button.parentElement.style.setProperty('--tab-selection-weight', String(Math.max(0, 1 - Math.abs(position - index)))));
        };
        const follow = event => {
            progress.current = event.detail.position;
            paint();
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
        window.addEventListener(TAB_PAGE_PROGRESS, follow);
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
            window.removeEventListener(TAB_PAGE_PROGRESS, follow);
        };
    }, [selectedIndex, appMode, order, dragging]);

    return { rowRef, indicatorRef };
}
