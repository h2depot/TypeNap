import { Webview, getAllWebviews } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { invoke } from '@tauri-apps/api/core';
import { frame, cancelFrame } from 'framer-motion';
import { installBrowserContextMenu } from './browserContextMenu';
import { overlayShape } from './overlayShape';

// StrictMode and HMR share a queue per tab, never a global close-all operation.
const queues = window.__typenapBrowserQueues ??= new Map();
export function createNativeBrowserBridge(element, { tabId, url, onReady, onClosed, onError }) {
    const owner = String(tabId);
    const prefix = `search-${owner.length}-${owner}-`;
    let child = null, binding = null, disposed = false, visible = false, shown = false;
    let interactive = false, pending = null, busy = false, last = '';
    const serial = job => {
        const result = (queues.get(tabId) ?? Promise.resolve()).then(job);
        const tail = result.catch(() => {});
        queues.set(tabId, tail);
        void tail.then(() => { if (queues.get(tabId) === tail) queues.delete(tabId); });
        return result;
    };
    const fail = error => { if (!disposed) onError(String(error)); };
    const layout = () => {
        const b = element.getBoundingClientRect();
        const v = (element.closest('[data-tab-viewport]') ?? element).getBoundingClientRect();
        const ratio = window.devicePixelRatio || 1;
        const snap = value => Math.round(value * ratio) / ratio;
        const bounds = { x: b.left, y: b.top, width: Math.max(1, snap(b.width)), height: Math.max(1, snap(b.height)) };
        const host = { x: snap(v.left), y: snap(Math.max(v.top, b.top)), width: Math.max(1, snap(v.width)),
            height: Math.max(1, snap(Math.min(v.bottom, b.bottom) - Math.max(v.top, b.top))) };
        const left = Math.max(0, host.x), top = Math.max(0, host.y);
        const right = Math.max(left, Math.min(window.innerWidth, host.x + host.width));
        const bottom = Math.max(top, Math.min(window.innerHeight, v.bottom, host.y + host.height));
        const overlays = [...document.querySelectorAll('[data-browser-overlay]')]
            .filter(node => node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden')
            .map(node => ({ node, rect: node.getBoundingClientRect() }))
            .filter(({ rect }) => rect.right > host.x && rect.bottom > host.y && rect.left < host.x + host.width && rect.top < host.y + host.height)
            .slice(0, 128).map(({ node, rect }) => ({ x: rect.left - host.x, y: rect.top - host.y,
                width: rect.width, height: rect.height, ...overlayShape(node, rect, host) }));
        return { bounds, host, clip: { x: left - host.x, y: top - host.y, width: right - left, height: bottom - top }, overlays, interactive };
    };
    const sample = () => {
        const blocked = !!document.querySelector('[role="dialog"][aria-modal="true"]');
        return { visible: visible && !blocked, geometry: layout() };
    };
    const apply = async next => {
        if (!child || disposed) return;
        if (!next.visible) {
            binding?.dismiss();
            if (shown) { await child.hide(); shown = false; }
        } else {
            await invoke('browser_layout', { label: child.label, ...next.geometry });
            if (!disposed && visible && !shown) { await child.show(); shown = true; }
        }
        last = JSON.stringify(next);
    };
    const flush = () => {
        if (busy || !pending || !child || disposed) return;
        busy = true;
        void serial(async () => {
            const next = pending; pending = null;
            if (next && !disposed && JSON.stringify(next) !== last) await apply(next);
        }).catch(fail).finally(() => { busy = false; if (pending) flush(); });
    };
    const tick = () => {
        if (disposed || !child) return;
        const next = sample();
        if (!busy && JSON.stringify(next) === last) return;
        pending = next;
        flush();
    };
    const synchronize = () => serial(async () => {
        if (!disposed && child) await apply(sample());
    });
    const close = async () => {
        const old = child; child = null; pending = null;
        try { await binding?.dispose(); }
        finally {
            binding = null;
            try { if (old) await old.close(); }
            finally { shown = false; onClosed(old?.label); }
        }
    };
    const create = serial(async () => {
        if (disposed) return;
        for (const old of await getAllWebviews()) {
            if (old.label.startsWith(prefix)) {
                await invoke('browser_context_menu_uninstall', { label: old.label });
                await old.close();
            }
        }
        if (disposed) return;
        const b = layout().bounds;
        const view = new Webview(getCurrentWindow(), prefix + crypto.randomUUID(), {
            url, ...b, visible: false, focus: false, dragDropEnabled: false,
        });
        const stops = [];
        try {
            await new Promise((resolve, reject) => {
                view.once('tauri://created', resolve).then(stop => stops.push(stop));
                view.once('tauri://error', event => reject(event.payload)).then(stop => stops.push(stop));
            });
            child = view;
            if (disposed) { await close(); return; }
            await invoke('browser_install_trackpad', { label: view.label });
            binding = await installBrowserContextMenu(view, synchronize, fail).catch(error => { fail(error); return null; });
            if (disposed) { await close(); return; }
            await apply(sample());
            if (!disposed) onReady(view.label);
        } catch (error) { await close(); throw error; }
        finally { stops.forEach(stop => stop()); }
    }).catch(fail);
    frame.postRender(tick, true);
    return {
        create,
        setVisible(value, canInteract) { visible = value; interactive = canInteract; tick(); },
        async dispose() {
            disposed = true; pending = null; cancelFrame(tick);
            return serial(close).catch(error => console.error('Browser cleanup failed', error));
        },
    };
}
