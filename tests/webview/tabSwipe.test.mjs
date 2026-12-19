import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { wheelPixels, movePage, landedPage, SWIPE_IDLE_MS } from '../../src/InputEvent/swipeGesture.js';
const source = (await fs.readFile(new URL('../../src/InputEvent/useTabSwipe.js', import.meta.url), 'utf8'))
    .replace(/^import .*;\r?\n/gm, '').replace('export default ', '');
const flush = () => new Promise(resolve => setImmediate(resolve));
function harness({ selected = 0, count = 5 } = {}) {
    const wheel = new Map(), events = new Map(), windows = new Map(), timers = new Map();
    const cleanups = [], calls = [], subscriptions = new Set();
    let value = selected, timerId = 0, blocked = false;
    const position = { get: () => value, set: x => { value = x; subscriptions.forEach(fn => fn(x)); },
        on: (_, fn) => { subscriptions.add(fn); return () => subscriptions.delete(fn); } };
    const viewport = { clientWidth: 1000, addEventListener: (name, fn) => wheel.set(name, fn), removeEventListener: name => wheel.delete(name) };
    const run = vm.runInNewContext(`(function(){${source};return useTabSwipe;})()`, {
        useRef: value => ({ current: value }), useState: value => [value, () => {}],
        useLayoutEffect: fn => cleanups.push(fn()), useEffect: fn => cleanups.push(fn()),
        useMotionValue: () => position, useTransform: () => ({}),
        animate: (position, target, options) => { position.set(target); options.onComplete(); return { stop() {} }; },
        setTimeout: fn => { timers.set(++timerId, fn); return timerId; }, clearTimeout: id => timers.delete(id),
        performance: { now: () => 0 }, window: { addEventListener: (name, fn) => windows.set(name, fn), removeEventListener: name => windows.delete(name) },
        document: { querySelector: () => blocked }, getComputedStyle: node => ({ overflowX: node.overflowX ?? 'visible' }),
        listen: async (name, fn) => { events.set(name, fn); return () => events.delete(name); },
        useBrowserStore: { getState: () => ({ webviews: { ['tab-' + selected]: 'search-active' } }) },
        isContentZoomed: () => false, reportTabPageProgress() {}, console,
        wheelPixels, movePage, landedPage, SWIPE_IDLE_MS,
    });
    run({ tabs: Array.from({ length: count }, (_, i) => ({ id: 'tab-' + i })), selectedIndex: selected,
        isActive: true, onSelect: index => calls.push(index), viewportRef: { current: viewport } });
    const root = { nodeType: 1, scrollWidth: 1000, clientWidth: 1000, closest: () => null };
    return { position, calls, events, setBlocked: value => { blocked = value; },
        child: (label, deltaX) => events.get('browser-trackpad')({ payload: { label, deltaX, deltaY: 0, deltaMode: 0 } }),
        wheel: (deltaX, options = {}) => { let prevented = false; const path = options.path ?? [root, viewport];
            wheel.get('wheel')({ target: root, deltaX, deltaY: 0, deltaMode: 0, composedPath: () => path,
                preventDefault: () => { prevented = true; }, ...options }); return prevented; },
        settle: () => { for (const [id, fn] of [...timers]) { timers.delete(id); fn(); } },
        compose: () => windows.get('compositionstart')(),
        dispose: () => cleanups.reverse().forEach(fn => fn?.()),
    };
}
test('native packets from background tabs are ignored; active packets settle by visible distance', async () => {
    const h = harness(); await flush();
    h.child('search-inactive', 900); assert.equal(h.position.get(), 0);
    h.child('search-active', 300); assert.equal(h.position.get(), .3);
    h.child('search-active', 300); h.settle(); assert.deepEqual(h.calls, [1]); h.dispose();
});
test('DOM gestures use the dynamic tab count and cannot skip beyond a neighboring page', async () => {
    const h = harness({ selected: 3, count: 6 }); await flush();
    assert.equal(h.wheel(6000), true); assert.equal(h.position.get(), 4);
    h.settle(); assert.deepEqual(h.calls, [4]); h.dispose();
});
test('horizontal controls keep ownership even at their edge', async () => {
    const h = harness(); await flush();
    const scroller = { nodeType: 1, scrollWidth: 2000, clientWidth: 1000, overflowX: 'auto' };
    assert.equal(h.wheel(800, { path: [scroller] }), false);
    h.settle(); assert.deepEqual(h.calls, []); assert.equal(h.position.get(), 0); h.dispose();
});
test('composition and an open menu cancel movement without committing a new tab', async () => {
    const h = harness(); await flush();
    h.child('search-active', 700); h.compose(); h.settle();
    assert.equal(h.position.get(), 0); assert.deepEqual(h.calls, []); h.dispose();
    const other = harness(); await flush(); other.child('search-active', 700);
    other.setBlocked(true); other.settle(); assert.equal(other.position.get(), 0);
    assert.deepEqual(other.calls, []); other.dispose();
});
