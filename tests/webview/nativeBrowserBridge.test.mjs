import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
const text = (await fs.readFile(new URL('../../src/Components/Browser/nativeBrowserBridge.js', import.meta.url), 'utf8'))
    .replace(/^import .*;\r?\n/gm, '').replaceAll('export ', '');
const flush = () => new Promise(resolve => setImmediate(resolve));
function harness() {
    const views = [], calls = [], ticks = new Set(), errors = [], registered = [], closed = [];
    let wait = null, modal = false;
    const rect = { left: 20, top: 30, right: 520, bottom: 330, width: 500, height: 300 };
    class View {
        constructor(_window, label, options) { this.label = label; this.options = options; this.events = {}; views.push(this); }
        async once(name, fn) { this.events[name] = fn; return () => delete this.events[name]; }
        created() { this.ready = true; this.events['tauri://created'](); }
        async close() { assert.ok(this.ready); this.closed = true; calls.push(['close', this.label]); }
        async show() { calls.push(['show', this.label]); }
        async hide() { calls.push(['hide', this.label]); }
    }
    const create = vm.runInNewContext(`(function(){${text};return createNativeBrowserBridge;})()`, {
        window: { devicePixelRatio: 1, innerWidth: 1000, innerHeight: 700 },
        document: { querySelector: () => modal, querySelectorAll: () => [] },
        Webview: View, getAllWebviews: async () => views.filter(v => v.ready && !v.closed),
        getCurrentWindow: () => ({}), crypto: { randomUUID: () => String(views.length) }, console,
        frame: { postRender: fn => ticks.add(fn) }, cancelFrame: fn => ticks.delete(fn),
        installBrowserContextMenu: async child => ({ dismiss() {}, async dispose() { calls.push(['uninstall', child.label]); } }),
        invoke: async (name, args) => { calls.push([name, args]); if (name === 'browser_layout' && wait) await wait; },
    });
    const element = { getBoundingClientRect: () => rect, closest: () => ({ getBoundingClientRect: () => rect }) };
    return { views, calls, errors, registered, closed,
        bridge: tabId => create(element, { tabId, url: 'https://example.com',
            onReady: label => registered.push(label), onClosed: label => closed.push(label), onError: error => errors.push(error) }),
        tick: () => ticks.forEach(fn => fn()), setWait: value => { wait = value; }, setModal: value => { modal = value; },
    };
}
async function ready(h, bridge, index) { await flush(); h.views[index].created(); await bridge.create; }

test('a tab finishing creation after disposal closes before its replacement is created', async () => {
    const h = harness(), first = h.bridge('a'); await flush();
    const disposal = first.dispose(), second = h.bridge('a'); await flush();
    assert.equal(h.views.length, 1);
    h.views[0].created(); await first.create; await disposal; await flush();
    assert.equal(h.views[0].closed, true);
    assert.equal(h.calls.filter(c => c[0] === 'show').length, 0);
    await ready(h, second, 1); await second.dispose();
});
test('closing one tab leaves other tabs alive and preserves their registration', async () => {
    const h = harness(), a = h.bridge('a'), b = h.bridge('b');
    await ready(h, a, 0); await ready(h, b, 1);
    await a.dispose();
    assert.equal(h.views[0].closed, true); assert.ok(!h.views[1].closed);
    assert.equal(h.registered.length, 2);
    await b.dispose();
});
test('preview input is disabled, unchanged geometry is coalesced, hide/show keeps the same child', async () => {
    const h = harness(), bridge = h.bridge('a'); bridge.setVisible(true, false);
    await ready(h, bridge, 0);
    let layouts = () => h.calls.filter(c => c[0] === 'browser_layout');
    assert.equal(layouts().at(-1)[1].interactive, false);
    h.tick(); h.tick(); await flush(); assert.equal(layouts().length, 1);
    bridge.setVisible(false, false); await flush(); assert.ok(h.calls.some(c => c[0] === 'hide'));
    bridge.setVisible(true, true); await flush(); assert.equal(layouts().at(-1)[1].interactive, true);
    assert.equal(h.views.length, 1); await bridge.dispose();
});
test('disposing during layout never shows the late child and waits for cleanup', async () => {
    const h = harness(); let release;
    h.setWait(new Promise(resolve => { release = resolve; }));
    const bridge = h.bridge('a'); bridge.setVisible(true, true);
    await flush(); h.views[0].created(); await flush();
    const disposal = bridge.dispose(); release(); await bridge.create; await disposal;
    assert.ok(!h.calls.some(c => c[0] === 'show')); assert.equal(h.views[0].closed, true);
});
test('modal backdrop hides the child and restores it without recreation', async () => {
    const h = harness(), bridge = h.bridge('a'); bridge.setVisible(true, true); await ready(h, bridge, 0);
    h.setModal(true); h.tick(); await flush(); assert.ok(h.calls.some(c => c[0] === 'hide'));
    h.setModal(false); h.tick(); await flush();
    assert.equal(h.calls.filter(c => c[0] === 'show').length, 2);
    assert.equal(h.views.length, 1); await bridge.dispose();
});

test('cleanup of a short tab ID cannot close another tab with that ID as a prefix', async () => {
    const h = harness(), longer = h.bridge('a-b'); await ready(h, longer, 0);
    const shorter = h.bridge('a'); await ready(h, shorter, 1);
    assert.ok(!h.views[0].closed);
    await shorter.dispose(); assert.ok(!h.views[0].closed);
    await longer.dispose();
});
