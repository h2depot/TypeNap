import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { create } from 'zustand';

const source = (await fs.readFile(new URL('../../src/Components/Browser/browserContextMenu.js', import.meta.url), 'utf8'))
  .replace(/^import .*;\r?\n/gm, '').replaceAll('export ', '');
const storeSource = (await fs.readFile(new URL('../../src/store/contextMenuStore.js', import.meta.url), 'utf8'))
  .replace(/^import .*;\r?\n/gm, '').replaceAll('export ', '');
const flush = () => new Promise(resolve => setImmediate(resolve));
function harness({ supported = true, failInstall = false } = {}) {
  const events = new Map(), calls = [];
  const store = vm.runInNewContext(`(function(){${storeSource};return useContextMenuStore;})()`, { create });
  const child = { label: 'browser-test', async setFocus() { calls.push('child-focus'); } };
  const context = {
    window: { devicePixelRatio: 2 }, document: { hasFocus: () => true },
    useContextMenuStore: store,
    getCurrentWebview: () => ({ async setFocus() { calls.push('parent-focus'); } }),
    listen: async (name, fn) => { events.set(name, fn); calls.push(name); return () => events.delete(name); },
    invoke: async (command, args) => {
      calls.push({ command, args });
      if (command === 'browser_context_menu_install') {
        if (failInstall) throw new Error('setup failure');
        return supported;
      }
    },
  };
  const api = vm.runInNewContext(`(function(){${source};return { installBrowserContextMenu, contextMenuPosition };})()`, context);
  const errors = [];
  return { ...api, store, calls, errors, events, child,
    install: sync => api.installBrowserContextMenu(child, sync ?? (async () => calls.push('layout')), error => errors.push(error)),
    emit: (name, payload) => events.get(name)?.({ payload }),
  };
}
const request = (requestId = '1') => ({ label: 'browser-test', requestId, x: 1600, y: 1200,
  items: [{ label: 'コピー(&C)', commandId: 7, disabled: false },
    { label: '無効', commandId: 8, disabled: true }, { label: '', isSeparator: true }] });

test('registers receivers before native installation, filters children, and converts parent DPI coordinates', async () => {
  const h = harness(); const binding = await h.install();
  assert.deepEqual(h.calls.slice(0, 2), ['browser-context-menu', 'browser-context-menu-dismiss']);
  h.emit('browser-context-menu', { ...request(), label: 'browser-other' });
  assert.equal(h.store.getState().isOpen, false);
  h.emit('browser-context-menu', request());
  assert.equal(h.store.getState().x, 800);
  assert.equal(h.store.getState().y, 600);
  assert.equal(h.store.getState().options[0].label, 'コピー(C)');
  assert.equal(h.store.getState().options[1].onClick, undefined);
  await binding.dispose();
});

test('waits for native clipping before parent and menu focus', async () => {
  const h = harness(); let release;
  const binding = await h.install(() => new Promise(resolve => { release = resolve; }));
  h.emit('browser-context-menu', request());
  const ready = h.store.getState().onReady({ querySelector: () => ({ focus: () => h.calls.push('item-focus') }) });
  assert.ok(!h.calls.includes('parent-focus'));
  release(); await ready;
  assert.deepEqual(h.calls.slice(-2), ['parent-focus', 'item-focus']);
  await binding.dispose();
});

test('selection completes the matching native request once; plain dismiss cancels', async () => {
  const h = harness(); const binding = await h.install();
  h.emit('browser-context-menu', request());
  h.store.getState().options[0].onClick();
  h.store.getState().closeMenu(); h.store.getState().closeMenu(); await flush();
  let finishes = h.calls.filter(c => c.command === 'browser_context_menu_finish');
  assert.equal(finishes.length, 1);
  assert.equal(finishes[0].args.commandId, 7);
  assert.equal(finishes[0].args.requestId, '1');
  h.emit('browser-context-menu', request('2'));
  binding.dismiss(); await flush();
  finishes = h.calls.filter(c => c.command === 'browser_context_menu_finish');
  assert.equal(finishes.at(-1).args.commandId, null);
  await binding.dispose();
});

test('replacement ignores stale cancellation and never steals focus from the new request', async () => {
  const h = harness(); const binding = await h.install();
  h.emit('browser-context-menu', request('1'));
  h.emit('browser-context-menu', request('2'));
  h.emit('browser-context-menu-dismiss', { label: 'browser-test', requestId: '1' });
  await flush();
  assert.equal(h.store.getState().isOpen, true);
  assert.ok(!h.calls.includes('child-focus'));
  h.emit('browser-context-menu-dismiss', { label: 'browser-test', requestId: '2' });
  await flush();
  assert.equal(h.store.getState().isOpen, false);
  assert.ok(!h.calls.includes('child-focus'));
  await binding.dispose();
});

test('disposal cancels menu, removes receivers and uninstalls before the child is destroyed', async () => {
  const h = harness(); const binding = await h.install();
  h.emit('browser-context-menu', request());
  await binding.dispose(); await flush();
  assert.equal(h.store.getState().isOpen, false);
  assert.equal(h.events.size, 0);
  assert.equal(h.calls.at(-1).command, 'browser_context_menu_uninstall');
  assert.ok(!h.calls.includes('child-focus'));
});

test('unsupported runtime and registration failure release listeners', async () => {
  const h = harness({ supported: false }); const binding = await h.install();
  assert.equal(h.events.size, 0); await binding.dispose();
  const failed = harness({ failInstall: true });
  await assert.rejects(failed.install(), /setup failure/);
  assert.equal(failed.events.size, 0);
});

test('closing while clipping is pending cannot focus a stale menu', async () => {
  const h = harness(); let release;
  const binding = await h.install(() => new Promise(resolve => { release = resolve; }));
  h.emit('browser-context-menu', request());
  const ready = h.store.getState().onReady({ querySelector: () => { throw new Error('stale focus'); } });
  binding.dismiss(); release(); await ready;
  assert.ok(!h.calls.includes('parent-focus'));
  await binding.dispose();
});

test('GTK rows preserve fractional coordinates and command zero across the overlay handoff', async () => {
  const h = harness();
  const binding = await h.install();
  h.emit('browser-context-menu', {
    ...request('gtk'),
    x: 1035, y: 709,
    items: [
      { label: '戻る', disabled: true, commandId: null },
      { label: '', isSeparator: true },
      { label: '再読み込み', commandId: 0, disabled: false },
    ],
  });
  const menu = h.store.getState();
  assert.deepEqual([menu.x, menu.y], [517.5, 354.5]);
  assert.equal(menu.options[0].onClick, undefined);
  assert.equal(menu.options[1].onClick, undefined);
  await menu.onReady({ querySelector: () => null });
  menu.options[2].onClick();
  menu.closeMenu();
  await flush();
  const finish = h.calls.find(c => c.command === 'browser_context_menu_finish');
  assert.equal(finish.args.commandId, 0);
  assert.equal(finish.args.requestId, 'gtk');
  await binding.dispose();
});

test('GTK keeps the menu on document blur and dismisses on native window deactivation', async () => {
  const h = harness();
  const binding = await h.install();
  h.emit('browser-context-menu', { ...request(), nativeWindowDismiss: true });
  h.store.getState().closeOnBlur();
  assert.equal(h.store.getState().isOpen, true);
  h.emit('browser-context-menu-dismiss', { label: 'browser-test', requestId: '1' });
  await flush();
  assert.equal(h.store.getState().isOpen, false);
  assert.ok(!h.calls.includes('child-focus'));
  h.emit('browser-context-menu', request('2'));
  h.store.getState().closeOnBlur();
  assert.equal(h.store.getState().isOpen, false);
  await binding.dispose();
});

test('macOS preserves literal ampersands and returns the native item ID', async () => {
  const h = harness();
  const binding = await h.install();
  h.emit('browser-context-menu', { ...request('mac-1'), platform: 'macos',
    items: [{ label: 'A & B › C && D', commandId: 2, checked: true }] });
  const item = h.store.getState().options[0];
  assert.equal(item.label, 'A & B › C && D');
  assert.equal(item.checked, true);
  item.onClick();
  h.store.getState().closeMenu();
  await flush();
  const finish = h.calls.find(c => c.command === 'browser_context_menu_finish');
  assert.equal(finish.args.commandId, 2);
  assert.equal(finish.args.requestId, 'mac-1');
  await binding.dispose();
});

test('page output preserves shortcut and lets the native sheet keep focus', async () => {
  const h = harness();
  const binding = await h.install();
  h.emit('browser-context-menu', { ...request(), platform: 'macos',
    items: [{ label: '印刷…', commandId: -2, shortcut: '⌘P', pageOutput: true }] });
  const item = h.store.getState().options[0];
  assert.equal(item.shortcut, '⌘P');
  item.onClick();
  h.store.getState().closeMenu();
  await flush();
  assert.equal(h.calls.find(c => c.command === 'browser_context_menu_finish').args.commandId, -2);
  assert.ok(!h.calls.includes('child-focus'));
  await binding.dispose();
});
