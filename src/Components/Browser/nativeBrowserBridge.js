import { Webview, getAllWebviews } from '@tauri-apps/api/webview';
import { invoke } from '@tauri-apps/api/core';
import { frame, cancelFrame } from 'framer-motion';
import { setNativeBrowserZoomActive } from '../../InputEvent/contentZoom';
import { installBrowserContextMenu } from './browserContextMenu';
import { overlayShape } from './overlayShape';
import { viewportShape } from './viewportShape';
import { enqueueSceneLayout } from './sceneLayoutQueue';
import { usesGtkBrowser, usesMacBrowser, usesWindowsBrowser } from './platform';

// StrictMode and HMR share a queue per tab, never a global close-all operation.
const queues = window.__typenapBrowserQueues ??= new Map();
// The shell can replace the pager while a child is still closing.
let presentingSurface = null;

export function hasOtherNativeBrowserSurface(target) {
    return !!presentingSurface && presentingSurface.element !== target;
}

export function createNativeBrowserBridge(element, { tabId, url, isRestored, onReady, onClosed, onError }) {
    const gtk = usesGtkBrowser();
    const mac = usesMacBrowser();
    const windows = usesWindowsBrowser();
    const clearLayout = label => mac ? invoke('browser_clear_layout', { label }) : Promise.resolve();
    const setNativeVisible = (view, visible) => invoke('browser_set_visible', { label: view.label, visible });
    const owner = String(tabId);
    const prefix = `search-${owner.length}-${owner}-`;
    let child = null, binding = null, disposed = false, visible = false, shown = false;
    let interactive = false, pending = false, busy = false, request = null;
    const pager = element.closest('[data-tab-viewport]') ?? element;
    const surface = { element };
    const ownsPresentation = () => presentingSurface === surface;
    const canPresent = () => !presentingSurface || ownsPresentation();
    const releasePresentation = () => { if (ownsPresentation()) presentingSurface = null; };
    const serial = job => {
        const result = (queues.get(tabId) ?? Promise.resolve()).then(job);
        const tail = result.catch(() => {});
        queues.set(tabId, tail);
        void tail.then(() => { if (queues.get(tabId) === tail) queues.delete(tabId); });
        return result;
    };
    const report = error => { if (!disposed) onError(String(error)); };
    const fail = error => {
        if (!disposed) {
            element.setAttribute('data-native-browser-failed', '');
            report(error);
        }
    };
    const layout = () => {
        const pixelRatio = window.devicePixelRatio || 1;
        const b = element.getBoundingClientRect();
        const v = pager.getBoundingClientRect();
        const bounds = { x: b.left, y: b.top, width: Math.max(1, b.width), height: Math.max(1, b.height) };
        // WebView2 owns page zoom; keep the composition transform at identity.
        const zoom = { x: 0, y: 0, scale: 1 };
        const host = { x: v.left, y: Math.max(v.top, b.top), width: Math.max(1, v.width),
            height: Math.max(1, Math.min(v.bottom, b.bottom) - Math.max(v.top, b.top)) };
        const left = Math.max(0, host.x), top = Math.max(0, host.y);
        const right = Math.max(left, Math.min(window.innerWidth, host.x + host.width));
        const bottom = Math.max(top, Math.min(window.innerHeight, v.bottom, host.y + host.height));
        const overlayNodes = [...document.querySelectorAll('[data-browser-overlay]')]
            .filter(node => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden')
            .map(node => ({ node, rect: node.getBoundingClientRect() }))
            .filter(({ rect }) => rect.right > host.x && rect.bottom > host.y && rect.left < host.x + host.width && rect.top < host.y + host.height)
            .slice(0, 128);
        const overlays = overlayNodes.map(({ node, rect }) => ({ x: rect.left - host.x, y: rect.top - host.y,
                width: rect.width, height: rect.height, ...(!gtk && overlayShape(node, rect, host)) }));
        const viewport = { ...viewportShape(pager.closest('[data-browser-viewport]') ?? pager, host),
            reactFrame: !!element.closest('[data-native-shell]') };
        const geometry = { bounds, host, clip: { x: left - host.x, y: top - host.y, width: right - left, height: bottom - top },
            viewport, pixelRatio, overlays, interactive, zoom };
        return geometry;
    };
    const modalOpen = () => !!document.querySelector('[role="dialog"][aria-modal="true"]');
    const sample = () => {
        const blocked = modalOpen();
        setNativeBrowserZoomActive(element, visible && !blocked);
        return visible && !blocked ? { visible: true, geometry: layout() } : { visible: false };
    };
    const submit = next => {
        const key = JSON.stringify(next);
        if (request?.key === key) return request.promise;
        const current = request = { key };
        return current.promise = enqueueSceneLayout({ label: child.label, ...next.geometry }).catch(error => {
            if (request === current) request = null;
            throw error;
        });
    };
    const hide = async view => {
        request = null;
        await setNativeVisible(view, false);
        shown = false;
        try { await clearLayout(view.label); }
        finally { releasePresentation(); }
    };
    const apply = async next => {
        if (!child || disposed) return;
        const release = enqueueSceneLayout.hold();
        try {
            if (!next.visible) {
                element.removeAttribute('data-native-browser-visible');
                binding?.dismiss();
                if (ownsPresentation()) await hide(child);
            } else if (canPresent()) {
                // Claim before layout so another tab cannot show or install a
                // parent mask while this tab is showing, hiding, or in flight.
                presentingSurface = surface;
                try {
                    await submit(next);
                    if (disposed || !visible || modalOpen()) {
                        await hide(child);
                        return;
                    }
                    if (!shown) {
                        await setNativeVisible(child, true);
                        shown = true;
                    }
                    if (!disposed && visible && !modalOpen()) {
                        element.removeAttribute('data-native-browser-failed');
                        element.setAttribute('data-native-browser-visible', '');
                    }
                } catch (error) {
                    // Even a failed show may have reached the native controller.
                    // Release the claim only after compensating with a hide.
                    if (!shown && ownsPresentation()) await hide(child).catch(report);
                    throw error;
                }
            }
        } finally { release(); }
    };
    const tick = () => {
        if (disposed || !child) return;
        if (busy) { pending = true; return; }
        const next = sample();
        // Visible pages join the shared frame directly. Only show/hide needs
        // per-tab serialization; sample again when that operation actually runs.
        if (shown && next.visible && element.hasAttribute('data-native-browser-visible')) {
            if (request?.key !== JSON.stringify(next)) void submit(next).catch(fail);
            return;
        }
        if (next.visible ? !canPresent() : !ownsPresentation()) return;
        busy = true;
        const release = enqueueSceneLayout.hold();
        void serial(() => { if (!disposed && child) return apply(sample()); }).catch(fail).finally(() => {
            busy = false;
            if (pending) { pending = false; tick(); }
            release();
        });
    };
    const synchronize = () => serial(async () => {
        if (!disposed && child) await apply(sample());
    });
    const close = async () => {
        const old = child; child = null; pending = false; request = null;
        setNativeBrowserZoomActive(element, false);
        if (old) enqueueSceneLayout.forget(old.label);
        element.removeAttribute('data-native-browser-visible');
        try { await binding?.dispose(); }
        finally {
            binding = null;
            try {
                if (old) {
                    try { if (ownsPresentation()) await hide(old); }
                    finally {
                        await old.close();
                        releasePresentation();
                    }
                }
            } finally {
                shown = false;
                onClosed(old?.label);
            }
        }
    };
    const create = serial(async () => {
        if (disposed) return;
        for (const old of await getAllWebviews()) {
            if (old.label.startsWith(prefix)) {
                await invoke('browser_context_menu_uninstall', { label: old.label });
                await setNativeVisible(old, false);
                await clearLayout(old.label);
                await old.close();
            }
        }
        if (disposed) return;
        const b = layout().bounds;
        const label = prefix + crypto.randomUUID() + (isRestored ? '-restore' : '');
        try {
            await invoke('browser_create_webview', { label, url, width: b.width, height: b.height });
            const view = await Webview.getByLabel(label);
            if (!view) throw new Error('Browser webview closed during creation');
            child = view;
            if (!windows) await setNativeVisible(view, false);
            if (disposed) { await close(); return; }
            binding = await installBrowserContextMenu(view, synchronize, report).catch(error => {
                report(error);
                return null;
            });
            if (disposed) { await close(); return; }
            // Leave the composition wheel handler uninstalled so native zoom
            // stays enabled and wheel input reaches WebView2 directly.
            await apply(sample());
            if (!disposed) onReady(view.label);
        } catch (error) { await close(); throw error; }
    }).catch(fail);
    frame.postRender(tick, true);
    return {
        create,
        setVisible(value, canInteract) {
            visible = value; interactive = canInteract;
            tick();
        },
        async dispose() {
            disposed = true; cancelFrame(tick);
            setNativeBrowserZoomActive(element, false);
            element.removeAttribute('data-native-browser-visible');
            element.removeAttribute('data-native-browser-failed');
            return serial(close).catch(error => console.error('Browser cleanup failed', error));
        },
    };
}
