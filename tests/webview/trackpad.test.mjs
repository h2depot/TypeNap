import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

const source = await fs.readFile(new URL('../../src-tauri/src/trackpad.js', import.meta.url), 'utf8');
function harness(webkit = false) {
  const messages = [], handlers = [], pending = [];
  let now = 0;
  const root = { nodeType: 1, clientWidth: 800, scrollWidth: 800, overflowX: 'visible' };
  const window = { addEventListener: (name, fn) => { assert.equal(name, 'wheel'); handlers.push(fn); },
    chrome: { webview: { postMessage: text => messages.push(JSON.parse(text)) } } };
  if (webkit) {
    window.webkit = { messageHandlers: { napTrackpad: window.chrome.webview } };
    delete window.chrome;
  }
  const context = vm.createContext({ window, document: { scrollingElement: root },
    getComputedStyle: node => ({ overflowX: node.overflowX ?? 'visible' }),
    performance: { now: () => now }, queueMicrotask: fn => pending.push(fn) });
  vm.runInContext(source, context);
  return { messages, root, setTime: value => now = value,
    reinject: () => vm.runInContext(source, context),
    wheel(deltaX, options = {}) {
      const { path = [root], ...props } = options;
      const event = { deltaX, deltaY: 0, deltaMode: 0, ctrlKey: false, defaultPrevented: false,
        composedPath: () => path, ...props };
      handlers.forEach(fn => fn(event));
      return event;
    },
    flush: () => { while (pending.length) pending.shift()(); } };
}

test('forwards small continuous deltas without a threshold or cooldown', () => {
  const h = harness();
  for (const delta of [1, 2, 20, -20]) { h.wheel(delta); h.flush(); }
  assert.deepEqual(h.messages.map(message => message.deltaX), [1, 2, 20, -20]);
  assert.ok(h.messages.every(message => message.deltaMode === 0 && message.deltaY === 0));
  for (const delta of [0, NaN, Infinity]) { h.wheel(delta); h.flush(); }
  assert.equal(h.messages.length, 4);
});

test('reserves horizontal scrollable ancestors even at either boundary and through a shadow path', () => {
  const h = harness();
  const inner = { nodeType: 1, clientWidth: 100, scrollWidth: 100 };
  const scroller = { nodeType: 1, clientWidth: 200, scrollWidth: 1200, overflowX: 'auto' };
  for (const scrollLeft of [0, 500, 1000]) {
    scroller.scrollLeft = scrollLeft;
    h.wheel(60, { path: [inner, { nodeType: 11 }, scroller, h.root] }); h.flush();
    h.wheel(-60, { path: [inner, scroller, h.root] }); h.flush();
  }
  assert.equal(h.messages.length, 0);
  // A vertical-only container does not suppress a horizontal gesture.
  h.setTime(200);
  h.wheel(-40, { path: [inner, h.root] }); h.flush();
  assert.equal(h.messages.length, 1);
});

test('page-wide horizontal overflow suppresses switching; hidden local overflow does not', () => {
  const h = harness();
  h.root.scrollWidth = 1600;
  h.wheel(80); h.flush();
  assert.equal(h.messages.length, 0);
  h.root.scrollWidth = 800;
  h.setTime(200);
  const hidden = { nodeType: 1, clientWidth: 200, scrollWidth: 600, overflowX: 'hidden' };
  h.wheel(80, { path: [hidden, h.root] }); h.flush();
  assert.equal(h.messages.length, 1);
});

test('ignores pinch and page-consumed wheel; injection is idempotent', () => {
  const h = harness();
  h.wheel(80, { ctrlKey: true }); h.flush();
  h.setTime(200);
  const consumed = h.wheel(80); consumed.defaultPrevented = true; h.flush();
  assert.equal(h.messages.length, 0);
  h.setTime(400); h.reinject(); h.wheel(80); h.flush();
  assert.equal(h.messages.length, 1);
});

test('locks a vertical sequence and carries line/page units for parent normalization', () => {
  const h = harness();
  h.wheel(1, { deltaY: 10 }); h.flush();
  h.setTime(20); h.wheel(30); h.flush();
  assert.equal(h.messages.length, 0);
  h.setTime(200); h.wheel(2, { deltaMode: 1 }); h.flush();
  assert.equal(h.messages[0].deltaMode, 1);
  h.setTime(400); h.wheel(-1, { deltaMode: 2 }); h.flush();
  assert.equal(h.messages[1].deltaMode, 2);
});

test('WebKitGTK forwards one packet per horizontal update and preserves page scrolling', () => {
  const h = harness(true);
  h.reinject();
  h.wheel(2, { deltaY: 9 }); h.flush();
  h.setTime(200);
  h.wheel(50, { path: [{ nodeType: 1, overflowX: 'auto', clientWidth: 80, scrollWidth: 200 }] }); h.flush();
  h.setTime(400);
  h.wheel(-4.5, { deltaY: 1 }); h.flush();
  assert.deepEqual(h.messages, [
    { type: 'webview-nap-trackpad', deltaX: -4.5, deltaY: 1, deltaMode: 0 },
  ]);
});

 test("macOS transport preserves continuous wheel packets", () => {
  const h = harness(true);
  h.wheel(0.5); h.flush();
  h.reinject(); h.wheel(2); h.flush();
  assert.deepEqual(h.messages.map(message => message.deltaX), [0.5, 2]);
});
