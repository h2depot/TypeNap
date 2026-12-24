
import { useEffect } from 'react';
import { select } from 'd3-selection';
import { zoom, zoomIdentity, zoomTransform } from 'd3-zoom';

const controllers = new WeakMap();

const activeGraph = surface =>
    surface?.querySelector('.graph-map:not([hidden], .roadmap__canvas)');

const nativeBrowserZoomActive = surface =>
    surface?.querySelector('[data-native-browser-zoom]');

// Reset the enclosing React surface before measuring/showing a native page.
export function setNativeBrowserZoomActive(element, active) {
    if (element.hasAttribute('data-native-browser-zoom') === active) return;
    element.toggleAttribute('data-native-browser-zoom', active);
    if (active) controllers.get(element.closest('[data-content-zoom]'))?.reset();
}

const hasOverlay = () =>
    !!document.querySelector('[role="dialog"], [role="menu"]');

const ZOOM_RESPONSE = 60;
const PIXEL_WHEEL_ZOOM_SENSITIVITY = 0.01;
const POSITION_EPSILON = 0.01;
const SCALE_EPSILON = 0.002;

export function ContentZoomInput() {
    useEffect(() => {
        window.addEventListener('wheel', handleContentWheel, {
            passive: false,
            capture: true
        });

        return () => window.removeEventListener(
            'wheel',
            handleContentWheel,
            { capture: true }
        );
    }, []);

    return null;
}

function mountZoom(viewport, applyTransform, { filter = () => false, fitOnResize = false } = {}) {
    const selection = select(viewport);

    let width = viewport.clientWidth;
    let height = viewport.clientHeight;

    const extent = () => [[0, 0], [width, height]];

    // Target and rendered transforms.
    let target = zoomTransform(viewport);
    let rendered = {
        x: target.x,
        y: target.y,
        k: target.k
    };

    let frame = null;
    let lastTime = 0;

    function animate(now) {
        const dt = Math.max(0, (now - lastTime) / 1000);
        lastTime = now;

        const alpha = 1 - Math.exp(-ZOOM_RESPONSE * dt);

        rendered.x += (target.x - rendered.x) * alpha;
        rendered.y += (target.y - rendered.y) * alpha;
        rendered.k += (target.k - rendered.k) * alpha;

        const settled =
            Math.abs(target.x - rendered.x) < POSITION_EPSILON &&
            Math.abs(target.y - rendered.y) < POSITION_EPSILON &&
            Math.abs(target.k - rendered.k) < SCALE_EPSILON;

        if (settled) {
            rendered = {
                x: target.x,
                y: target.y,
                k: target.k
            };

            applyTransform(rendered);
            frame = null;
            return;
        }

        applyTransform(rendered);
        frame = requestAnimationFrame(animate);
    }

    function updateTarget(transform) {
        target = transform;

        if (frame === null) {
            lastTime = performance.now();
            frame = requestAnimationFrame(animate);
        }
    }

    const behavior = zoom()
        .touchable(false)
        .scaleExtent([1, 3])
        .extent(extent)
        .translateExtent(extent())
        .filter(filter)
        .wheelDelta(event =>
            -event.deltaY *
            (event.deltaMode === 1
                ? 0.05
                : event.deltaMode ? 1 : PIXEL_WHEEL_ZOOM_SENSITIVITY)
        )
        .on('zoom', ({ transform }) => {
            updateTarget(transform);
        });

    selection
        .call(behavior)
        .on('mousedown.zoom dblclick.zoom', null);

    applyTransform(rendered);

    const resize = new ResizeObserver(([entry]) => {
        const resized = width !== entry.contentRect.width || height !== entry.contentRect.height;
        width = entry.contentRect.width;
        height = entry.contentRect.height;
        behavior.translateExtent(extent());
        if (fitOnResize && resized && width > 0 && height > 0 && target.k > 1) {
            selection.call(behavior.scaleBy, 1);
        }
    });

    resize.observe(viewport);

    function dispose() {
        if (frame !== null) {
            cancelAnimationFrame(frame);
            frame = null;
        }

        resize.disconnect();
        selection.on('.zoom', null);
    }
    function reset() {
        selection.call(behavior.transform, zoomIdentity);
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
        rendered = { x: 0, y: 0, k: 1 };
        applyTransform(rendered);
    }

    return { behavior, selection, dispose, reset };
}

export function mountContentZoom(surface) {
    const controller = mountZoom(surface.parentElement, ({ x, y, k }) => {
        surface.style.setProperty('--content-transform', `translate3d(${x}px, ${y}px, 0px) scale(${k})`);
    }, {
        filter: event => event.type === 'wheel' && event.ctrlKey && Number.isFinite(event.deltaY) &&
            !activeGraph(surface) && !nativeBrowserZoomActive(surface) && !hasOverlay()
    });
    controllers.set(surface, controller);
    return () => {
        controller.dispose();
        controllers.delete(surface);
    };
}

export function mountBrowserContentZoom(viewport, applyTransform) {
    const { behavior, selection, dispose } = mountZoom(viewport, applyTransform, { fitOnResize: true });
    return {
        wheel(deltaY, point) {
            if (hasOverlay() || !Number.isFinite(deltaY) || !point.every(Number.isFinite)) return;
            const delta = behavior.wheelDelta()({ deltaY, deltaMode: 0 });
            selection.call(behavior.scaleBy, 2 ** delta, point);
        },
        pan(deltaX, deltaY) {
            if (hasOverlay() || !Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return;
            const { k } = zoomTransform(viewport);
            if (k > 1) selection.call(behavior.translateBy, -deltaX / k, -deltaY / k);
        },
        dispose() {
            dispose();
            selection.property('__zoom', null);
        }
    };
}

export function handleContentWheel(event) {
    const surface = event.target?.closest?.('[data-content-zoom]');
    const graph = activeGraph(surface);

    if (event.ctrlKey) {
        if (graph && event.target.closest('.graph-map')) {
            return false;
        }

        event.preventDefault();

        if (!surface || graph || nativeBrowserZoomActive(surface) || hasOverlay()) {
            event.stopPropagation();
        }

        return true;
    }

    const controller = controllers.get(surface);

    if (!controller || graph || nativeBrowserZoomActive(surface) || hasOverlay()) {
        return false;
    }

    const scale = zoomTransform(surface.parentElement).k;

    if (scale <= 1) {
        return false;
    }

    event.preventDefault();
    event.stopPropagation();

    const unitX = event.deltaMode === 1
        ? 20
        : event.deltaMode === 2
            ? surface.parentElement.clientWidth
            : 1;

    const unitY = event.deltaMode === 1
        ? 20
        : event.deltaMode === 2
            ? surface.parentElement.clientHeight
            : 1;

    controller.behavior.translateBy(
        controller.selection,
        -event.deltaX * unitX / scale,
        -event.deltaY * unitY / scale
    );

    return true;
}
