import { frame, cancelFrame } from 'framer-motion';

// Observe layout changes instead of reading every surface's layout and
// computed style on every animation frame.
export function observeAppBackground(shell, measure) {
    let pending = false, disposed = false;
    const observed = new Set();
    const sample = () => {
        pending = false;
        if (disposed) return;
        measure();
        const nodes = new Set([shell, ...shell.querySelectorAll('[data-shell-viewport], [data-app-background]')]);
        for (const node of observed) if (!nodes.has(node)) { resize.unobserve(node); observed.delete(node); }
        for (const node of nodes) if (!observed.has(node)) { resize.observe(node); observed.add(node); }
    };
    const schedule = () => {
        if (disposed || pending) return;
        pending = true;
        frame.postRender(sample);
    };
    const resize = new ResizeObserver(schedule);
    const mutations = new MutationObserver(records => {
        if (records.some(({ target, type, attributeName }) => {
            const node = target.parentElement && !target.closest ? target.parentElement : target;
            if (node.closest?.('.app-frame-background')) return false;
            if (type === 'attributes' && attributeName === 'style' && node.matches?.('[data-tab-transition-veil]')) return false;
            if (type === 'attributes' && attributeName === 'style' &&
                node.matches?.('[data-content-zoom]') && !node.querySelector('[data-app-background]')) return false;
            if (node.matches?.('[data-tab-indicator]') && type === 'attributes' &&
                ['style', 'hidden', 'data-ready', 'data-following'].includes(attributeName)) return false;
            return true;
        })) schedule();
    });
    mutations.observe(document.documentElement, { subtree: true, childList: true, attributes: true });
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    sample();
    return () => {
        disposed = true;
        cancelFrame(sample);
        resize.disconnect(); mutations.disconnect();
        window.removeEventListener('resize', schedule);
        window.removeEventListener('scroll', schedule, true);
    };
}
