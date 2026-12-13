// Isolated UI fixture: every IPC operation is in memory. Never touches a user's library.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { mockIPC } from '@tauri-apps/api/mocks';
import WorkspaceContent from '../../src/Components/Workspace/WorkspaceContent';
import KeyboardShortcutEvent from '../../src/InputEvent/KeyboardShortcutEvent';
import { TNThemeContext } from '../../src/Components/TNDesignSystem/theme';
import { useTabStore } from '../../src/store/tabStore';
import { useFileStore } from '../../src/store/fileStore';
import { useStoryStore } from '../../src/store/storyStore';
import { useTxtStore } from '../../src/store/txtStore';
import { useAppSettings } from '../../src/store/saving/appSettings';
import { useStatsStore } from '../../src/store/saving/stats';
import { getFlowStoryStore } from '../../src/Components/FlowDesignSystem/flowPersistence';
import '../../src/App.css';
import '@fontsource/noto-color-emoji/emoji-400.css';

const text = { story_name: 'Fixture', name: 'Draft', access_id: '11111111-1111-4111-8111-111111111111', content_type: 'txt' };
const character = { story_name: 'Fixture', name: 'Character', access_id: '22222222-2222-4222-8222-222222222222', content_type: 'character' };
const story = { story_name: 'Fixture', contents: [text, character], char_cnt: 5, created_at: 1, last_update: 1 };
const documents = new Map([[text.access_id, 'Hello'], [character.access_id, { name: 'Character', summary: 'Original summary', imagePaths: [], templateStack: [] }]]);
let saved = null, textSaves = 0;
mockIPC((command, args) => {
  if (command === 'load_flow_views') return structuredClone(saved);
  if (command === 'save_flow_views') {
    if ((saved?.revision ?? 0) !== args.expectedRevision) throw new Error('Stale revision');
    saved = { schemaVersion: 1, revision: args.expectedRevision + 1, views: structuredClone(args.views), navigation: structuredClone(args.navigation) };
    return { revision: saved.revision };
  }
  if (command === 'load_txt' || command === 'load_json') return structuredClone(documents.get(args.contentsInfo.access_id));
  if (command === 'save_document_content' || command === 'save_json_content') {
    documents.set(args.contentsInfo.access_id, structuredClone(args.content)); textSaves++; return;
  }
  if (command === 'get_story_info') return story;
  if (command.startsWith('plugin:event|')) return 1;
  if (command === 'list_templates') return [];
  throw new Error(`Unexpected IPC: ${command}`);
});
useAppSettings.setState(state => ({ settings: { ...state.settings, SavingTab: 'Off', autoSave: false, specialEditor: 'none' }, isReady: true }));
useStatsStore.setState({ isReady: true, addRecentFile: async () => {}, recordCharacterChange: async () => {} });
useFileStore.setState({ storyList: [story], isReady: true, getStoryInfo: async () => story, fetchWholeTxtList: async () => {} });
useStoryStore.getState().initWorkspace('Fixture', [], 5, story);
useTabStore.setState({ tabsList: [{ id: 'story-tab', type: 'story', title: 'Fixture', props: { story_name: 'Fixture' } }], selectedIndex: 0, appMode: 'workspace', isReady: true });

function Fixture() {
  const tabs = useTabStore(state => state.tabsList);
  return <TNThemeContext.Provider value="dark"><div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
    <div>{tabs.map((tab, index) => <button key={tab.id} data-test-tab={tab.id} onClick={() => useTabStore.getState().setSelectedIndex(index)}>{tab.title}</button>)}</div>
    <WorkspaceContent isActive /><KeyboardShortcutEvent />
  </div></TNThemeContext.Provider>;
}
createRoot(document.getElementById('root')).render(<React.StrictMode><Fixture /></React.StrictMode>);

const passed = [];
const check = (condition, message) => { if (!condition) throw new Error(message); passed.push(message); };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(get, message) {
  for (let i = 0; i < 200; i++) { const value = get(); if (value) return value; await wait(25); }
  throw new Error(`Timed out: ${message}`);
}
const byLabel = label => [...document.querySelectorAll('button')].find(button => button.getAttribute('aria-label') === label && button.getClientRects().length);
let previousPanels = new Set();
async function clickLabel(label) {
  previousPanels = new Set(document.querySelectorAll('[data-tn-popup-panel]'));
  (await until(() => byLabel(label), label)).click(); await wait(40);
}
async function menu(label) {
  // AnimatePresence retains old, exiting menus. Choose the newly opened one.
  const panel = await until(() => [...document.querySelectorAll('[data-tn-popup-panel]')].findLast(panel => !previousPanels.has(panel)), 'new menu');
  const item = await until(() => [...panel.children].find(item => item.textContent === label), label);
  item.click(); await wait(40);
}
function input(element, value) {
  const prototype = element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
}
async function run() {
  await until(() => byLabel('Draft'), 'initial resources');
  check(!document.querySelector('nav').textContent.includes('アーキテクチャ'), 'Architecture entry removed');
  await clickLabel('追加'); await menu('フォルダを作成');
  input(await until(() => document.querySelector('#workspace-folder-name'), 'folder form'), '資料');
  await wait(25); document.querySelector('#workspace-folder-name').closest('form').requestSubmit();
  await until(() => byLabel('資料'), 'created folder');
  await clickLabel('資料 の操作'); await menu('絵文字アイコンを選ぶ');
  const search = await until(() => document.querySelector('input[aria-label="絵文字の検索"]'), 'emoji search');
  input(search, 'ひつじ'); await wait(80);
  const sheep = await until(() => [...document.querySelectorAll('.document-emoji-picker__emoji')].find(button => button.textContent === '🐑'), 'Japanese emoji search');
  check(getComputedStyle(sheep.querySelector('span')).fontFamily.includes('Noto Color Emoji'), 'Google Noto Emoji font selected');
  await document.fonts.load('24px "Noto Color Emoji"', '🐑');
  check(document.fonts.check('24px "Noto Color Emoji"', '🐑'), 'Bundled Google font loaded');
  for (const value of ['🐑', '🐵', '📁', '👩🏽‍💻', '🇯🇵']) {
    await document.fonts.load('48px "Noto Color Emoji"', value);
    const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 128;
    const context = canvas.getContext('2d'); context.font = '48px "Noto Color Emoji"';
    context.fillText(value, 8, 70);
    const rgba = context.getImageData(0, 0, 128, 128).data;
    check(rgba.some((value, index) => index % 4 === 3 && value > 0), `Bundled Google font paints ${value}`);
    if (value === '🐵') check(rgba.some((value, index) => index % 4 === 0 && rgba[index + 3] > 0
      && Math.max(value, rgba[index + 1], rgba[index + 2]) - Math.min(value, rgba[index + 1], rgba[index + 2]) > 20), 'Google emoji renders in color');
  }
  sheep.click(); await wait(60);
  const source = byLabel('Character'), target = byLabel('資料').closest('[data-node-id]');
  const sourceRect = source.getBoundingClientRect(), targetRect = target.getBoundingClientRect();
  const start = { clientX: sourceRect.left + sourceRect.width / 2, clientY: sourceRect.top + sourceRect.height / 2 };
  const end = { clientX: targetRect.left + targetRect.width / 2, clientY: targetRect.top + targetRect.height / 2 };
  source.dispatchEvent(new MouseEvent('mousedown', { ...start, button: 0, buttons: 1, bubbles: true }));
  await wait(300);
  document.dispatchEvent(new MouseEvent('mousemove', { ...end, button: 0, buttons: 1, bubbles: true }));
  await wait(100);
  document.dispatchEvent(new MouseEvent('mouseup', { ...end, button: 0, buttons: 0, bubbles: true }));
  await wait(80);
  check(getFlowStoryStore('Fixture').getState().session.navigation.find(node => node.kind === 'content' && node.contentsInfo.access_id === character.access_id).parentId
    === getFlowStoryStore('Fixture').getState().session.navigation.find(node => node.kind === 'folder').id, 'Drag and drop moves a JSON file into a folder');
  await clickLabel('Draft の操作'); await menu('移動…');
  const flow = getFlowStoryStore('Fixture');
  const folder = flow.getState().session.navigation.find(node => node.kind === 'folder');
  const select = await until(() => document.querySelector('select'), 'move destination');
  select.value = folder.id; select.dispatchEvent(new Event('change', { bubbles: true }));
  await wait(20); select.closest('form').requestSubmit(); await wait(40);
  check(flow.getState().session.navigation.find(node => node.kind === 'content' && node.contentsInfo.access_id === text.access_id).parentId === folder.id, 'File moved into folder');
  await flow.getState().flush();
  check(saved.navigation.find(node => node.kind === 'folder').emoji === '🐑', 'Folder and emoji persisted with views');
  await clickLabel('Draft');
  const editor = await until(() => document.querySelector('[data-typenap-editor]')?.typenapEditor, 'inline editor');
  editor.commands.focus('end'); editor.commands.insertContent(' changed'); await wait(50);
  check(useTxtStore.getState().workspaces[text.access_id].content === 'Hello changed', 'Inline edits update shared draft');
  await clickLabel('独立したタブで開く');
  const standalone = await until(() => document.querySelector('[data-typenap-editor]')?.typenapEditor, 'standalone editor');
  check(standalone === editor, 'Independent tab reuses the same editor session');
  standalone.commands.undo(); await wait(30);
  check(useTxtStore.getState().workspaces[text.access_id].content === 'Hello', 'Undo history survives switching hosts');
  standalone.commands.redo(); await wait(30);
  document.querySelector('[data-test-tab="story-tab"]').click(); await wait(70);
  check(document.querySelector('[data-typenap-editor]')?.typenapEditor === editor, 'Returning to Story preserves editor and draft');
  document.querySelector('[data-typenap-editor]').focus();
  document.querySelector('[data-typenap-editor]').dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', keyCode: 83, ctrlKey: true, bubbles: true, cancelable: true }));
  await until(() => textSaves > 0, 'Ctrl+S in Story');
  check(documents.get(text.access_id) === 'Hello changed', 'Ctrl+S saves the inline document');
  await clickLabel('Character');
  const summary = await until(() => document.querySelector('textarea[aria-label="概要"]'), 'JSON editor');
  input(summary, 'Updated summary'); await wait(30);
  check(JSON.parse(useTxtStore.getState().workspaces[character.access_id].content).summary === 'Updated summary', 'Character JSON is editable inline');
  await clickLabel('独立したタブで開く'); await wait(60);
  check(document.querySelector('textarea[aria-label="概要"]').value === 'Updated summary', 'JSON draft is shared with independent tabs');
  document.querySelector('[data-test-tab="story-tab"]').click(); await wait(60);
  await clickLabel('GraphMap');
  await until(() => document.querySelector('.react-flow'), 'GraphMap opens');
  check(true, 'GraphMap still opens from the unified tree');
  await flow.getState().flush();
  await flow.getState().initialize();
  check(flow.getState().session.navigation.find(node => node.id === folder.id)?.emoji === '🐑', 'Navigation survives a disk reload');
  await clickLabel('資料 の操作'); await menu('フォルダを取り除く');
  (await until(() => [...document.querySelectorAll('form')].find(form => form.textContent.includes('一つ上の階層')), 'folder removal')).requestSubmit();
  await until(() => !flow.getState().session.navigation.some(node => node.id === folder.id), 'folder removed');
  check(flow.getState().session.navigation.find(node => node.kind === 'content' && node.contentsInfo.access_id === text.access_id).parentId === null,
    'Removing a folder preserves its files at the parent level');
  await flow.getState().flush();
}
if (!new URLSearchParams(location.search).has('manual')) run().then(() => {
  document.getElementById('result').textContent = `PASS\n${passed.join('\n')}`;
}).catch(error => { document.getElementById('result').textContent = `FAIL\n${error.stack}\n${passed.join('\n')}`; });
