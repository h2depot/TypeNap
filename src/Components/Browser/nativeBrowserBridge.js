import { Webview, getAllWebviews } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { invoke } from '@tauri-apps/api/core';
import { frame, cancelFrame } from 'framer-motion';
import { setNativeBrowserZoomActive } from '../../InputEvent/contentZoom';
import { installBrowserContextMenu } from './browserContextMenu';
import { overlayShape } from './overlayShape';
import { viewportShape } from './viewportShape';
import { enqueueSceneLayout } from './sceneLayoutQueue';
import { usesGtkBrowser, usesMacBrowser } from './platform';

// StrictMode and HMR share a queue per tab, never a global close-all operation.
const queues = window.__typenapBrowserQueues ??= new Map();

export function createNativeBrowserBridge(element, { tabId, url, onReady, onClosed, onError }) {
    const gtk = usesGtkBrowser();
    const mac = usesMacBrowser();
    const clearLayout = label => mac ? invoke('browser_clear_layout', { label }) : Promise.resolve();
    const owner = String(tabId);
    const prefix = `search-${owner.length}-${owner}-`;
    let child = null, binding = null, disposed = false, visible = false, shown = false;
    let interactive = false, pending = false, busy = false, request = null;
    const pager = element.closest('[data-tab-viewport]') ?? element;
    const serial = job => {
        const result = (queues.get(tabId) ?? Promise.resolve()).then(job);
        const tail = result.catch(() => {});
        queues.set(tabId, tail);
        void tail.then(() => { if (queues.get(tabId) === tail) queues.delete(tabId); });
        return result;
    };
    const fail = error => {
        element.removeAttribute('data-native-browser-pending');
        if (!disposed) onError(String(error));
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
    const sample = () => {
        const blocked = !!document.querySelector('[role="dialog"][aria-modal="true"]');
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
    const apply = async next => {
        if (!child || disposed) return;
        const release = enqueueSceneLayout.hold();
        try {
            if (!next.visible) {
                request = null;
                element.removeAttribute('data-native-browser-visible');
                element.removeAttribute('data-native-browser-pending');
                binding?.dismiss();
                if (shown) { await child.hide(); shown = false; await clearLayout(child.label); }
            } else {
                await submit(next);
                if (!disposed && visible) {
                    if (!shown) { await child.show(); shown = true; }
                    element.removeAttribute('data-native-browser-pending');
                    if (!disposed && !document.querySelector('[role="dialog"][aria-modal="true"]')) element.setAttribute('data-native-browser-visible', '');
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
        if (shown && next.visible) {
            if (request?.key !== JSON.stringify(next)) void submit(next).catch(fail);
            return;
        }
        if (!shown && !next.visible) return;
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
        element.removeAttribute('data-native-browser-pending');
        try { await binding?.dispose(); }
        finally {
            binding = null;
            try { if (old) { await old.hide(); await clearLayout(old.label); await old.close(); } }
            finally { shown = false; onClosed(old?.label); }
        }
    };
    const create = serial(async () => {
        if (disposed) return;
        for (const old of await getAllWebviews()) {
            if (old.label.startsWith(prefix)) {
                await invoke('browser_context_menu_uninstall', { label: old.label });
                await old.hide();
                await clearLayout(old.label);
                await old.close();
            }
        }
        if (disposed) return;
        const b = layout().bounds;
        const view = new Webview(getCurrentWindow(), prefix + crypto.randomUUID(), {
            url, ...b, visible: false, focus: false, dragDropEnabled: false,
            zoomHotkeysEnabled: true,
        });
        const stops = [];
        try {
            await new Promise((resolve, reject) => {
                view.once('tauri://created', resolve).then(stop => stops.push(stop));
                view.once('tauri://error', event => reject(event.payload)).then(stop => stops.push(stop));
            });
            child = view;
            if (disposed) { await close(); return; }
            binding = await installBrowserContextMenu(view, synchronize, fail).catch(error => { fail(error); return null; });
            if (disposed) { await close(); return; }
            // Leave the composition wheel handler uninstalled so native zoom
            // stays enabled and wheel input reaches WebView2 directly.
            await apply(sample());
            if (!disposed) onReady(view.label);
        } catch (error) { await close(); throw error; }
        finally { stops.forEach(stop => stop()); }
    }).catch(fail);
    frame.postRender(tick, true);
    return {
        create,
        setVisible(value, canInteract) {
            visible = value; interactive = canInteract;
            if (visible && !shown) element.setAttribute('data-native-browser-pending', '');
            else element.removeAttribute('data-native-browser-pending');
            tick();
        },
        async dispose() {
            disposed = true; cancelFrame(tick);
            setNativeBrowserZoomActive(element, false);
            element.removeAttribute('data-native-browser-visible');
            element.removeAttribute('data-native-browser-pending');
            return serial(close).catch(error => console.error('Browser cleanup failed', error));
        },
    };
}
