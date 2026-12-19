import { useLayoutEffect, useRef } from 'react';
import { getVisiblePage } from './visiblePage.js';

export default function useVisiblePage(viewportRef, total, layoutKey, onPageChange) {
    const previous = useRef(null);
    useLayoutEffect(() => {
        const viewport = viewportRef.current;
        if (!viewport || !onPageChange) return;
        let frame;
        const measure = () => {
            const bounds = viewport.getBoundingClientRect();
            const left = bounds.left + viewport.clientLeft;
            const top = bounds.top + viewport.clientTop;
            const current = getVisiblePage({ left, top, right: left + viewport.clientWidth, bottom: top + viewport.clientHeight },
                Array.from(viewport.querySelectorAll('[data-writing-page]'), (sheet) => ({
                    page: Number(sheet.dataset.writingPage), rect: sheet.getBoundingClientRect(),
                })));
            if (previous.current?.current === current && previous.current?.total === total) return;
            previous.current = { current, total };
            onPageChange(previous.current);
        };
        const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
        const observer = new ResizeObserver(schedule);
        observer.observe(viewport);
        viewport.addEventListener('scroll', schedule, { passive: true });
        measure();
        return () => {
            cancelAnimationFrame(frame);
            observer.disconnect();
            viewport.removeEventListener('scroll', schedule);
        };
    }, [viewportRef, total, layoutKey, onPageChange]);
}
