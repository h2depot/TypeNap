import { invoke } from '@tauri-apps/api/core';
import { usesWindowsBrowser } from './platform';

// Share one IPC transaction/Commit across the native pages sampled in a frame.
export function createSceneLayoutQueue(send, schedule = queueMicrotask, useIndividual = () => !usesWindowsBrowser()) {
    const pending = new Map();
    const applied = new Map();
    const holds = new Set();
    const shape = ({ label: _label, zoom: _zoom, bounds: { x: _x, y: _y, ...size }, ...geometry }) => JSON.stringify({ size, ...geometry });
    let scheduled = false, busy = false, successful = true;
    const isIdle = () => !holds.size && !busy && !scheduled && !pending.size;
    const requestFlush = () => {
        if (!scheduled && !busy && pending.size) { scheduled = true; schedule(flush); }
    };
    const flush = async () => {
        scheduled = false;
        if (!pending.size) return;
        busy = true;
        const batch = [...pending.values()]; pending.clear();
        try {
            if (useIndividual()) {
                for (const { layout } of batch) await send('browser_layout', layout);
            } else {
                await send('browser_scene_layout', { layouts: batch.map(({ layout, cache }) => {
                    if (layout.bounds && cache.shape === shape(layout)) {
                        return { label: layout.label, position: { x: layout.bounds.x, y: layout.bounds.y },
                            pixelRatio: layout.pixelRatio, ...(layout.zoom && { zoom: layout.zoom }) };
                    }
                    return layout;
                }) });
            }
            batch.forEach(({ layout, cache }) => {
                if (layout.bounds && applied.get(layout.label) === cache) cache.shape = shape(layout);
            });
            batch.forEach(entry => entry.waiters.forEach(({ resolve }) => resolve()));
            successful = true;
        } catch (error) {
            // A batch can fail after a partial native update. Re-establish every
            // affected page's complete geometry before sending translations.
            batch.forEach(({ cache }) => { cache.shape = null; });
            batch.forEach(entry => entry.waiters.forEach(({ reject }) => reject(error)));
            successful = false;
        } finally {
            busy = false; requestFlush();
        }
    };
    const enqueue = layout => new Promise((resolve, reject) => {
        const entry = pending.get(layout.label) ?? { waiters: [], cache: applied.get(layout.label) ?? { shape: null } };
        applied.set(layout.label, entry.cache);
        entry.layout = layout; entry.waiters.push({ resolve, reject });
        pending.set(layout.label, entry);
        requestFlush();
    });
    // Presentation must not run ahead of the shared native scene transaction.
    enqueue.isIdle = isIdle;
    enqueue.isReady = () => isIdle() && successful;
    enqueue.hold = () => {
        const release = () => holds.delete(release);
        holds.add(release);
        return release;
    };
    enqueue.forget = label => {
        applied.delete(label);
        const entry = pending.get(label);
        pending.delete(label);
        entry?.waiters.forEach(({ resolve }) => resolve());
    };
    return enqueue;
}

export const enqueueSceneLayout = createSceneLayoutQueue(invoke);
