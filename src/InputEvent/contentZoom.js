import { useEffect } from 'react';

export function ContentZoomInput() {
    useEffect(() => {
        window.addEventListener('wheel', handleContentWheel, { passive: false, capture: true });
        return () => window.removeEventListener('wheel', handleContentWheel, { capture: true });
    }, []);

    return null;
}

export function nextContentZoom(current, event) {
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 800 : 1;
    return Math.min(3, Math.max(1, current * Math.exp(-event.deltaY * unit * 0.005)));
}

const activeGraph = surface => surface?.querySelector('.graph-map:not([hidden], .roadmap__canvas)');
const scaleOf = surface => Number(surface.style.getPropertyValue('--content-zoom')) || 1;

export function isContentZoomed(target) {
    const surface = target?.closest?.('[data-content-zoom]');
    return !!surface && !activeGraph(surface) && scaleOf(surface) > 1;
}

function setPan(surface, zoom, bounds, x, y) {
    surface.style.setProperty('--content-zoom-x', `${Math.max(bounds.width * (1 - zoom), Math.min(0, x))}px`);
    surface.style.setProperty('--content-zoom-y', `${Math.max(bounds.height * (1 - zoom), Math.min(0, y))}px`);
}

export function handleContentPinch(event) {
    if (!event.ctrlKey) return false;
    const surface = event.target?.closest?.('[data-content-zoom]');
    // GraphMap keeps its existing canvas zoom, including its own toolbar behavior.
    const graph = activeGraph(surface);
    if (graph && event.target.closest('.graph-map')) return false;

    // Never let a pinch over the shell or an overlay zoom the whole WebView.
    event.preventDefault();
    event.stopPropagation();
    if (!surface || graph ||
        document.querySelector('[role="dialog"], [role="menu"]')) return true;
    const current = scaleOf(surface);
    const next = nextContentZoom(current, event);
    const bounds = surface.parentElement.getBoundingClientRect();
    const pointerX = event.clientX - bounds.left;
    const pointerY = event.clientY - bounds.top;
    const x = parseFloat(surface.style.getPropertyValue('--content-zoom-x')) || 0;
    const y = parseFloat(surface.style.getPropertyValue('--content-zoom-y')) || 0;
    // Keep the point under the fingers stationary. The page may extend past the frame.
    setPan(surface, next, bounds,
        pointerX - (pointerX - x) * next / current,
        pointerY - (pointerY - y) * next / current);
    surface.style.setProperty('--content-zoom', next);
    return true;
}

export function handleContentWheel(event) {
    if (event.ctrlKey) return handleContentPinch(event);
    if (!isContentZoomed(event.target) || document.querySelector('[role="dialog"], [role="menu"]')) return false;

    // Reserve the full two-finger gesture for moving the magnified page, even at an edge.
    event.preventDefault();
    event.stopPropagation();
    const surface = event.target.closest('[data-content-zoom]');
    const bounds = surface.parentElement.getBoundingClientRect();
    const x = parseFloat(surface.style.getPropertyValue('--content-zoom-x')) || 0;
    const y = parseFloat(surface.style.getPropertyValue('--content-zoom-y')) || 0;
    const unitX = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.width : 1;
    const unitY = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.height : 1;
    setPan(surface, scaleOf(surface), bounds, x - event.deltaX * unitX, y - event.deltaY * unitY);
    return true;
}
