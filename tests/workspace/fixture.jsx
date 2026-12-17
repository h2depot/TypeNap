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
import { useToastStore } from '../../src/store/toastStore';
import { TN_ToastContainer } from '../../src/Components/TNDesignSystem/TN_Toast';
import { getFlowStoryStore } from '../../src/Components/FlowDesignSystem/flowPersistence';
import '../../src/App.css';
import '@fontsource/noto-color-emoji/emoji-400.css';
import { checkMenuSizes } from './menuSizingChecks';
import { checkFlowSaveUI } from './flowSaveChecks';
import DocumentSessionController from '../../src/store/documentSessionController';
import WritingSettings from '../../src/Components/FixedViews/Settings/Writing/writing_settings';
import { withImageReferenceWrite } from '../../src/store/imageReferenceWrites';

// Repeatable manual checks for splitter limits and pointer movement under page scaling.
const fixtureParameters = new URLSearchParams(location.search);
if (fixtureParameters.has('manual')) {
  const zoom = Number(fixtureParameters.get('zoom'));
  if ([1, 2, 3].includes(zoom)) {
    const style = document.createElement('style');
    style.textContent = `.content-zoom__surface { --content-zoom: ${zoom} !important; }`;
    document.head.appendChild(style);
  }
  const width = Number(fixtureParameters.get('width'));
  if (width >= 600 && width <= 2400) document.getElementById('root').style.width = `${width}px`;
}

const text = { story_name: 'Fixture', name: 'Draft', access_id: '11111111-1111-4111-8111-111111111111', content_type: 'txt' };
const character = { story_name: 'Fixture', name: 'Character', access_id: '22222222-2222-4222-8222-222222222222', content_type: 'character' };
const story = { story_name: 'Fixture', contents: [text, character], char_cnt: 5, created_at: 1, last_update: 1 };
const documents = new Map([[text.access_id, 'Hello'], [character.access_id, { name: 'Character', summary: 'Original summary', imagePaths: [], templateStack: [] }]]);
let saved = null, textSaves = 0;
const savedSettings = new Map();
const creations = [];
const flowSaveControl = { failure: null, warning: null, hold: false, release: null };
let documentFailure = null, synopsisFailure = null;
mockIPC((command, args) => {
  if (command === 'plugin:store|load') return 1;
  if (command === 'plugin:store|set') { savedSettings.set(args.key, args.value); return; }
  if (command === 'plugin:store|save') return;
  if (command === 'create_document_txt' || command === 'create_document_json') {
    const info = { ...args.input, access_id: crypto.randomUUID() };
    creations.push({ command, ...args });
    story.contents.push(info);
    documents.set(info.access_id, info.content_type === 'txt' ? '' : { name: info.name, summary: '', imagePaths: [], templateStack: [] });
    return info;
  }
  if (command === 'load_flow_views') return structuredClone(saved);
  if (command === 'save_flow_views') {
    const commit = () => {
      if (flowSaveControl.failure) throw new Error(flowSaveControl.failure);
      if ((saved?.revision ?? 0) !== args.expectedRevision) throw new Error('Stale revision');
      saved = { schemaVersion: 1, revision: args.expectedRevision + 1, views: structuredClone(args.views), navigation: structuredClone(args.navigation) };
      return { revision: saved.revision, warning: flowSaveControl.warning };
    };
    if (flowSaveControl.hold) return new Promise((resolve, reject) => {
      flowSaveControl.release = () => { try { resolve(commit()); } catch (error) { reject(error); } };
    });
    return commit();
  }
  if (command === 'load_txt' || command === 'load_json') return structuredClone(documents.get(args.contentsInfo.access_id));
  if (command === 'save_document_content' || command === 'save_json_content') {
    if (documentFailure && !['backup', 'metadata'].includes(documentFailure.kind)) throw documentFailure;
    documents.set(args.contentsInfo.access_id, structuredClone(args.content)); textSaves++;
    if (documentFailure) throw documentFailure;
    return;
  }
  if (command === 'update_story_synopsis') {
    if (synopsisFailure) throw synopsisFailure;
    story.synopsis = args.content;
    return structuredClone(story);
  }
  if (command === 'get_story_info') return story;
  if (command.startsWith('plugin:event|')) return 1;
  if (command === 'list_templates') return [];
  throw new Error(`Unexpected IPC: ${command}`);
});
useAppSettings.setState(state => ({ settings: { ...state.settings, SavingTab: 'Off', autoSave: false, specialEditor: 'none' }, isReady: true }));
useStatsStore.setState({ isReady: true, addRecentFile: async () => {}, recordCharacterChange: async () => {} });
useFileStore.setState({ storyList: [story], isReady: true, getStoryInfo: async () => story, fetchStoryList: async () => {}, fetchWholeTxtList: async () => {} });
useStoryStore.getState().initWorkspace('Fixture', [], 5, story);
useTabStore.setState({ tabsList: [{ id: 'story-tab', type: 'story', title: 'Fixture', props: { story_name: 'Fixture' } }], selectedIndex: 0, appMode: 'workspace', isReady: true });

function Fixture() {
  const tabs = useTabStore(state => state.tabsList);
  const toasts = useToastStore(state => state.toasts);
  const removeToast = useToastStore(state => state.removeToast);
  const [showSettings, setShowSettings] = React.useState(false);
  return <TNThemeContext.Provider value="dark"><div style={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
    <div>{tabs.map((tab, index) => <button key={tab.id} data-test-tab={tab.id} onClick={() => useTabStore.getState().setSelectedIndex(index)}>{tab.title}</button>)}</div>
    <button data-test-settings onClick={() => setShowSettings(open => !open)}>Settings</button>
    {showSettings && <div data-test-writing-settings><WritingSettings /></div>}
    <WorkspaceContent isActive /><KeyboardShortcutEvent /><DocumentSessionController />
    <div data-test-toasts><TN_ToastContainer toasts={toasts} onClose={removeToast} /></div>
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
async function clickLabel(label) {
  (await until(() => byLabel(label), label)).click(); await wait(40);
}
async function menu(label) {
  // AnimatePresence may retain or reuse exiting panels. Prefer the last matching action.
  const item = await until(() => [...document.querySelectorAll('[data-tn-popup-panel]')]
    .flatMap(panel => [...panel.children, ...panel.querySelectorAll('[role="menuitem"]')])
    .findLast(item => item.textContent === label), label);
  item.click(); await wait(40);
}
function input(element, value) {
  const prototype = element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
}
function checkNavigationMenuAlignment(name) {
  const button = byLabel(`${name} の操作`);
  const row = button.closest('[data-node-id]');
  const icon = button.querySelector('svg');
  const centerY = element => {
    const rect = element.getBoundingClientRect();
    return rect.top + rect.height / 2;
  };
  const buttonOffset = centerY(button) - centerY(row);
  const bounds = icon.getBBox();
  const artworkCenter = new DOMPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
    .matrixTransform(icon.getScreenCTM());
  const artworkOffset = artworkCenter.y - centerY(row);
  check(Math.abs(buttonOffset) < 0.5 && Math.abs(artworkOffset) < 0.5,
    `${name} menu button and dots are centered in the row (button: ${buttonOffset}px, dots: ${artworkOffset}px)`);
}
async function run() {
  await until(() => byLabel('Draft'), 'initial resources');
  checkNavigationMenuAlignment('Draft');
  const nav = document.querySelector('nav')
  const rootPane = () => document.querySelector('[data-story-folder="root"]')
  await until(rootPane, 'Architecture is the initial story view')
  check(!!rootPane() && byLabel('アーキテクチャ').getAttribute('aria-current') === 'page',
    'Stories open directly in Architecture')
  check(!nav.textContent.includes('すべてのファイル') && !document.querySelector('button[title="すべてのファイル"]'),
    'The redundant All files entry is removed')
  const splitter = document.querySelector('[role="separator"][aria-controls]')
  const checkSplitterPosition = () => {
    const handle = splitter.getBoundingClientRect()
    check(Math.abs(handle.left + handle.width / 2 - nav.getBoundingClientRect().right) < 0.5,
      'Navigation resize handle is centered on its right edge')
  }
  check(getComputedStyle(splitter, '::before').backgroundColor === 'rgba(0, 0, 0, 0)',
    'Navigation resize indicator is transparent at rest')
  checkSplitterPosition()
  const navKey = async key => {
    splitter.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    await wait(30)
  }
  check(nav.offsetWidth === 246, 'Navigation starts at its original width')
  await navKey('End')
  check(nav.offsetWidth === 420, 'Navigation expansion is capped at 420px')
  await navKey('Enter')
  check(nav.offsetWidth === 48 && !byLabel('Draft'), 'Collapsed navigation uses a 48px icon rail')
  checkSplitterPosition()
  check(!!byLabel('作品概要'), 'Overview remains accessible from the icon rail')
  await clickLabel('アーキテクチャ')
  await until(rootPane, 'root contents from the icon rail')
  check(byLabel('アーキテクチャ').getAttribute('aria-current') === 'page', 'Architecture opens the root contents from the collapsed navigation')
  await navKey('Enter')
  check(nav.offsetWidth === 420 && !!byLabel('Draft'), 'Expanding restores the previous width and tree')
  splitter.click()
  await wait(30)
  check(!document.querySelector('[role="dialog"]') && nav.offsetWidth === 420,
    'Clicking the navigation splitter does not open a dialog or change its width')
  await navKey(' ')
  check(!document.querySelector('[role="dialog"]') && nav.offsetWidth === 420,
    'Space does not open the removed navigation width dialog')
  await navKey('Home')
  await navKey('ArrowRight')
  check(nav.offsetWidth === 200, 'Keyboard reopening respects the expanded minimum')
  await navKey('ArrowLeft')
  check(nav.offsetWidth === 48, 'Keyboard shrinking snaps to the icon rail')
  await navKey('Enter')
  await clickLabel('アーキテクチャ');
  await until(() => rootPane()?.querySelectorAll('[data-resource-id]').length === 4, 'initial root contents');
  check(!!rootPane().querySelector('[data-tn-list-view]'), 'Architecture uses the same folder list for root contents');
  check(!rootPane().querySelector('header textarea') && !rootPane().querySelector('header button'), 'The root title and icon are not editable folder metadata');
  check(byLabel('アーキテクチャ').getAttribute('aria-current') === 'page', 'The expanded Architecture heading marks the active root view');
  await clickLabel('ここに追加'); await menu('フォルダを作成');
  input(await until(() => document.querySelector('#workspace-folder-name'), 'folder form'), '資料');
  await wait(25); document.querySelector('#workspace-folder-name').closest('form').requestSubmit();
  await until(() => byLabel('資料'), 'created folder');
  checkNavigationMenuAlignment('資料');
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
  await clickLabel('アーキテクチャ');
  await until(rootPane, 'root contents after moving files');
  const rootIds = [...rootPane().querySelectorAll('[data-resource-id]')].map(row => row.dataset.resourceId);
  const expectedRootIds = flow.getState().session.navigation.filter(node => node.parentId === null).map(node => node.id);
  check(JSON.stringify(rootIds) === JSON.stringify(expectedRootIds) && !rootIds.includes(`content:${text.access_id}`),
    'Root contents follow Architecture order, include folders and views, and exclude nested files');
  const rootSearch = rootPane().querySelector('input');
  input(rootSearch, '資料'); await wait(30);
  check(rootPane().querySelectorAll('[data-resource-id]').length === 1, 'Root contents share the folder search controls');
  input(rootSearch, ''); await wait(30);
  check(!!rootPane().querySelector(`button[aria-label="資料 の操作"]`), 'Root entries share the folder action menus');
  const rootFolder = rootPane().querySelector(`[data-resource-id="${folder.id}"]`);
  rootFolder.querySelector('button[aria-expanded="false"]:not([aria-haspopup])').click(); await wait(30);
  check(!!rootPane().querySelector(`[data-resource-id="content:${text.access_id}"]`) && !!rootPane(),
    'Disclosure expands folder files in place without navigating');
  rootFolder.querySelector('button[aria-expanded="true"]:not([aria-haspopup])').click(); await wait(30);
  check(!rootPane().querySelector(`[data-resource-id="content:${text.access_id}"]`), 'Collapsing hides nested files');
  rootPane().querySelector('[role="radio"][aria-label="人物"]').click(); await wait(30);
  check(!!rootPane().querySelector(`[data-resource-id="content:${character.access_id}"]`)
    && !!rootPane().querySelector(`[data-resource-id="${folder.id}"]`)
    && !rootPane().querySelector(`[data-resource-id="content:${text.access_id}"]`)
    && !rootPane().querySelector('[data-resource-id="view:graph"]'),
    'Architecture type filters reveal matching descendants with their parent path');
  rootPane().querySelector('[role="radio"][aria-label="世界観"]').click(); await wait(30);
  check(!rootPane().querySelector('[data-resource-id]') && rootPane().textContent.includes('条件に一致する'),
    'An unmatched type shows the filter empty state');
  ;[...rootPane().querySelectorAll('button')].find(button => button.textContent === '条件をクリア').click(); await wait(30);
  check(rootPane().querySelector('[role="radio"][aria-label="すべてのコンテンツ"]').getAttribute('aria-checked') === 'true'
    && !rootPane().querySelector(`[data-resource-id="content:${text.access_id}"]`),
    'Clearing filters restores normal hierarchy and browsing expansion');
  ;[...rootPane().querySelector(`[data-resource-id="${folder.id}"]`).querySelectorAll('button')].find(button => button.textContent === '資料').click();
  await until(() => document.querySelector(`[data-story-folder="${folder.id}"]`), 'folder opened from root');
  check(!rootPane(), 'Opening a folder from Architecture navigates into its contents');
  await clickLabel('Draft');
  const editor = await until(() => document.querySelector('[data-typenap-editor]')?.typenapEditor, 'inline editor');
  editor.commands.focus('end'); editor.commands.insertContent(' changed'); await wait(50);
  check(useTxtStore.getState().workspaces[text.access_id].content === 'Hello changed', 'Inline edits update shared draft');
  check(!byLabel('独立したタブで開く'), 'Inline text omits the separate-tab toolbar');
  await clickLabel('Draft の操作'); await menu('独立したタブで開く');
  check(useTabStore.getState().tabsList[useTabStore.getState().selectedIndex]?.type === 'work'
    && useTabStore.getState().tabsList[useTabStore.getState().selectedIndex]?.props.access_id === text.access_id,
  'Opening text in a separate tab selects its actual Work tab');
  const standalone = await until(() => document.querySelector('[data-typenap-editor]')?.typenapEditor, 'standalone editor');
  check(standalone === editor, 'Independent tab reuses the same editor session');
  standalone.commands.undo(); await wait(30);
  check(useTxtStore.getState().workspaces[text.access_id].content === 'Hello', 'Undo history survives switching hosts');
  standalone.commands.redo(); await wait(30);
  document.querySelector('[data-test-tab="story-tab"]').click(); await wait(70);
  check(document.querySelector('[data-typenap-editor]')?.typenapEditor === editor, 'Returning to Story preserves editor and draft');
  document.querySelector('[data-typenap-editor]').focus();
  documentFailure = { kind: 'preparation', message: 'Fixture invalid save path' };
  document.querySelector('[data-typenap-editor]').dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', keyCode: 83, ctrlKey: true, bubbles: true, cancelable: true }));
  await until(() => document.querySelector('[data-document-editor-host] .original-icon-save-problem'), 'text SaveProblem');
  check(useTxtStore.getState().workspaces[text.access_id].isEdited && documents.get(text.access_id) === 'Hello',
    'Invalid save paths show SaveProblem without losing the text draft');
  documentFailure = null;
  document.querySelector('[data-document-editor-host] .original-icon-save-problem').closest('button').click();
  await until(() => textSaves > 0, 'Ctrl+S in Story');
  check(documents.get(text.access_id) === 'Hello changed', 'Ctrl+S saves the inline document');
  await until(() => !document.querySelector('[data-document-editor-host] .original-icon-save-problem'), 'text retry restores Save');
  documentFailure = { kind: 'backup' };
  useTxtStore.getState().updateContent(text.access_id, 'Hello changed');
  await useTxtStore.getState().saveContent(text.access_id, { silent: true });
  await wait(30);
  check(!useTxtStore.getState().workspaces[text.access_id].isEdited
    && !document.querySelector('[data-document-editor-host] .original-icon-save-problem'),
    'A backup warning after a successful document write does not display SaveProblem');
  documentFailure = null;
  await clickLabel('Character');
  const summary = await until(() => document.querySelector('textarea[aria-label="概要"]'), 'JSON editor');
  input(summary, 'Updated summary'); await wait(30);
  check(JSON.parse(useTxtStore.getState().workspaces[character.access_id].content).summary === 'Updated summary', 'Character JSON is editable inline');
  check(!byLabel('独立したタブで開く'), 'Inline JSON omits the separate-tab toolbar');
  await clickLabel('Character の操作'); await menu('独立したタブで開く'); await wait(60);
  check(useTabStore.getState().tabsList[useTabStore.getState().selectedIndex]?.type === 'work'
    && useTabStore.getState().tabsList[useTabStore.getState().selectedIndex]?.props.access_id === character.access_id,
  'Opening JSON in a separate tab selects its actual Work tab');
  check(document.querySelector('textarea[aria-label="概要"]').value === 'Updated summary', 'JSON draft is shared with independent tabs');
  document.querySelector('[data-test-tab="story-tab"]').click(); await wait(60);
  await wait(900);
  check(documents.get(character.access_id).summary === 'Original summary', 'Manual mode keeps JSON changes unsaved');
  documentFailure = { kind: 'atomicWrite', stage: 'replaceDestination' };
  document.querySelector('[data-test-settings]').click();
  const autoToggle = await until(() => document.querySelector('[data-test-writing-settings] [aria-label="自動保存"]'), 'save mode Toggle');
  autoToggle.click();
  await until(() => savedSettings.get('autoSave') === true, 'persisted automatic mode');
  check(useAppSettings.getState().settings.autoSave && flow.getState().autoSave, 'Settings Toggle enables the same save mode for documents and flow views');
  document.querySelector('[data-test-settings]').click();
  await until(() => document.querySelector('[data-document-editor-host] .original-icon-save-problem'), 'JSON autosave SaveProblem');
  check(useTxtStore.getState().workspaces[character.access_id].isEdited && documents.get(character.access_id).summary === 'Original summary',
    'Failed JSON autosave displays SaveProblem and preserves the draft');
  documentFailure = null;
  document.querySelector('[data-document-editor-host] .original-icon-save-problem').closest('button').click();
  await until(() => !document.querySelector('[data-document-editor-host] .original-icon-save-problem'), 'JSON retry restores Save');
  const autosaveToasts = new Set(useToastStore.getState().toasts.map(toast => toast.id));
  await until(() => documents.get(character.access_id).summary === 'Updated summary', 'JSON autosave after enabling');
  await clickLabel('Draft');
  editor.commands.focus('end'); editor.commands.insertContent(' automatically');
  await until(() => documents.get(text.access_id) === 'Hello changed automatically', 'text autosave');
  check(!useToastStore.getState().toasts.some(toast => !autosaveToasts.has(toast.id) && toast.type === 'success'), 'Document autosave stays quiet on success');
  await clickLabel('Character');
  input(await until(() => document.querySelector('textarea[aria-label="概要"]'), 'JSON autosave editor'), 'Automatic summary');
  await until(() => documents.get(character.access_id).summary === 'Automatic summary', 'JSON edit autosave');
  await clickLabel('Draft');
  let releaseQueuedWrite;
  const queuedWrite = withImageReferenceWrite(() => new Promise(resolve => { releaseQueuedWrite = resolve; }));
  editor.commands.focus('end'); editor.commands.insertContent(' manual');
  await until(() => releaseQueuedWrite && useTxtStore.getState().workspaces[text.access_id].isSaving, 'queued document autosave');
  document.querySelector('[data-test-settings]').click();
  (await until(() => document.querySelector('[data-test-writing-settings] [aria-label="自動保存"]'), 'manual mode Toggle')).click();
  await until(() => useAppSettings.getState().settings.autoSave === false, 'mode changes during a queued write');
  releaseQueuedWrite(); await queuedWrite;
  await until(() => savedSettings.get('autoSave') === false, 'persisted manual mode');
  document.querySelector('[data-test-settings]').click();
  await wait(900);
  check(documents.get(text.access_id) === 'Hello changed automatically', 'Settings Toggle cancels a queued text autosave before writing');
  document.querySelector('[data-document-editor-host] button[title="保存 (Ctrl+S)"]').click();
  await until(() => documents.get(text.access_id) === 'Hello changed automatically manual', 'manual text save button');
  await clickLabel('Character');
  const manualSummary = await until(() => document.querySelector('textarea[aria-label="概要"]'), 'manual JSON editor');
  input(manualSummary, 'Manual summary'); await wait(900);
  check(documents.get(character.access_id).summary === 'Automatic summary', 'Disabling autosave also keeps later JSON edits unsaved');
  manualSummary.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', keyCode: 83, ctrlKey: true, bubbles: true, cancelable: true }));
  await until(() => documents.get(character.access_id).summary === 'Manual summary', 'manual JSON Ctrl+S');
  await clickLabel('Fixture: 作品概要');
  await until(() => document.querySelector('[role="textbox"][contenteditable="true"]'), 'synopsis editor');
  useStoryStore.getState().updateSynopsis('Fixture', 'Synopsis draft');
  synopsisFailure = 'Fixture synopsis path failure';
  await useStoryStore.getState().saveSynopsis('Fixture').catch(() => {});
  await until(() => document.querySelector('button[data-error="true"] .original-icon-save-problem'), 'synopsis SaveProblem');
  check(useStoryStore.getState().workspaces.Fixture.synopsisIsEdited, 'Synopsis failure preserves its draft');
  synopsisFailure = null;
  document.querySelector('button[data-error="true"]').click();
  await until(() => story.synopsis === 'Synopsis draft' && !document.querySelector('button[data-error="true"]'), 'synopsis retry restores Save');
  await useAppSettings.getState().updateSetting('autoSave', true);
  await clickLabel('GraphMap');
  await until(() => document.querySelector('.react-flow'), 'GraphMap opens');
  check(true, 'GraphMap still opens from the unified tree');
  await checkFlowSaveUI({ check, until, wait, clickLabel, menu, flow, control: flowSaveControl });
  await flow.getState().flush();
  await flow.getState().initialize();
  check(flow.getState().session.navigation.find(node => node.id === folder.id)?.emoji === '🐑', 'Navigation survives a disk reload');
  const nestedId = 'folder-ui-child';
  flow.getState().dispatch({ type: 'navigation', nodes: [
    ...flow.getState().session.navigation.map(node => node.kind === 'view' ? { ...node, parentId: folder.id } : node),
    { id: nestedId, kind: 'folder', parentId: folder.id, name: 'Subfolder', emoji: '' },
    { id: 'folder-ui-grandchild', kind: 'folder', parentId: nestedId, name: 'Grandchild', emoji: '' },
  ] });
  await clickLabel('資料');
  const folderPane = () => document.querySelector(`[data-story-folder="${folder.id}"]`);
  const folderRow = id => folderPane()?.querySelector(`[data-resource-id="${id}"]`);
  await until(() => folderPane()?.querySelectorAll('[data-tn-list-item]').length === 5, 'folder list');
  check(!!folderPane().querySelector('[data-tn-list-view]'), 'Folder contents retain the shared ListView component');
  check(JSON.stringify([...folderPane().querySelectorAll('[data-resource-id]')].map(row => row.dataset.resourceId))
    === JSON.stringify(flow.getState().session.navigation.filter(node => node.parentId === folder.id).map(node => node.id)),
    'Folder contents default to Architecture order rather than alphabetical order');
  check(!folderRow('folder-ui-grandchild'), 'Nested folders start collapsed');
  const folderSearchField = folderPane().querySelector('input');
  input(folderSearchField, 'Grandchild'); await wait(30);
  check(!!folderRow(nestedId) && !!folderRow('folder-ui-grandchild') && folderPane().querySelectorAll('[data-resource-id]').length === 2,
    'Descendant search reveals matches with their ancestor path');
  check(folderPane().querySelector('[role="status"]').textContent.includes('1'), 'Search counts matches rather than ancestor rows');
  input(folderSearchField, ''); await wait(30);
  folderRow(nestedId).querySelector('button[aria-expanded="false"]:not([aria-haspopup])').click(); await wait(30);
  const nestedType = folderRow(nestedId).querySelector('[data-tn-list-control] > span');
  const childType = folderRow('folder-ui-grandchild').querySelector('[data-tn-list-control] > span');
  check(Math.abs(nestedType.getBoundingClientRect().left - childType.getBoundingClientRect().left) < 1,
    'Metadata columns stay aligned across expanded hierarchy levels');
  folderRow('folder-ui-grandchild').querySelector('button[aria-expanded="false"]:not([aria-haspopup])').click(); await wait(30);
  check(folderRow('folder-ui-grandchild').textContent.includes('このフォルダは空です。'), 'Expanded empty folders show an inline empty state');
  folderRow(nestedId).querySelector('button[aria-expanded="true"]:not([aria-haspopup])').click(); await wait(30);
  check(!folderRow('folder-ui-grandchild'), 'Parent collapse hides its expanded descendants');
  folderRow(nestedId).querySelector('button[aria-expanded="false"]:not([aria-haspopup])').click(); await wait(30);
  check(folderRow('folder-ui-grandchild').querySelector('button[aria-expanded="true"]:not([aria-haspopup])'),
    'Reopening a parent preserves descendant expansion');
  const beforeNestedOpen = flow.getState().session.navigation;
  flow.getState().dispatch({ type: 'navigation', nodes: beforeNestedOpen.map(node => node.contentsInfo?.access_id === text.access_id
    ? { ...node, parentId: 'folder-ui-grandchild' } : node) });
  await until(() => folderRow(`content:${text.access_id}`)?.dataset.depth === '2', 'nested file row');
  folderRow(`content:${text.access_id}`).querySelector('[data-tn-list-title] button').click();
  await until(() => document.querySelector('[data-typenap-editor]'), 'file opened from an expanded descendant');
  check(!folderPane(), 'Nested file names open the editor directly');
  flow.getState().dispatch({ type: 'navigation', nodes: beforeNestedOpen });
  await clickLabel('資料');
  await until(folderPane, 'folder after nested file open');
  const responsiveList = folderPane().querySelector('[data-tn-list-view]');
  const metadataCells = folderRow(nestedId).querySelectorAll('[data-tn-list-control] > span');
  for (const [width, typeVisible, countVisible] of [[800, true, true], [600, true, false], [320, false, false]]) {
    responsiveList.style.width = `${width}px`; await wait(30);
    const disclosureIcon = folderRow(nestedId).querySelector('button:not([aria-haspopup])[aria-expanded] svg');
    const triangle = disclosureIcon.querySelector('path').getBBox();
    check(disclosureIcon.clientWidth === 14 && disclosureIcon.clientHeight === 14
      && getComputedStyle(disclosureIcon).flexShrink === '0' && triangle.height >= triangle.width * 0.8,
    `Folder disclosure retains a full triangle and fixed dimensions at ${width}px`);
    check((getComputedStyle(metadataCells[0]).display !== 'none') === typeVisible
      && (getComputedStyle(metadataCells[1]).display !== 'none') === countVisible,
    `Folder columns adapt to a ${width}px list without wrapping metadata`);
    check(responsiveList.scrollWidth <= responsiveList.clientWidth,
      `Folder rows avoid horizontal overflow at ${width}px`);
  }
  responsiveList.style.width = '100%'; await wait(30);
  check(folderPane().parentElement.firstElementChild === folderPane(), 'Folder view omits the duplicate title bar');
  const folderTitle = folderPane().querySelector('textarea[aria-label="フォルダ名"]');
  folderTitle.focus(); input(folderTitle, '資料の編集'); await wait(25);
  folderTitle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
  check(document.activeElement === folderTitle && !!byLabel('資料'), 'IME confirmation keeps the folder title in edit mode');
  folderTitle.blur();
  await until(() => byLabel('資料の編集'), 'inline folder rename');
  await flow.getState().flush();
  check(saved.navigation.find(node => node.id === folder.id).name === '資料の編集', 'Inline folder rename updates and persists the navigation');
  folderTitle.focus(); input(folderTitle, 'Discarded'); await wait(25);
  folderTitle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await wait(25);
  check(folderTitle.value === '資料の編集', 'Escape cancels a folder title edit');
  folderTitle.focus(); input(folderTitle, '   '); await wait(25); folderTitle.blur(); await wait(25);
  check(folderTitle.value === '資料の編集', 'Empty edits preserve the existing folder name');
  folderTitle.focus(); input(folderTitle, '資料'); await wait(25);
  folderTitle.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await until(() => byLabel('資料'), 'Enter confirms inline folder rename');
  const folderSearch = folderPane().querySelector('input');
  input(folderSearch, 'Draft'); await wait(30);
  check(folderPane().querySelectorAll('[data-tn-list-item]').length === 1, 'Folder search filters its children');
  input(folderSearch, ''); await wait(30);
  folderPane().querySelector('button[aria-label="Draftのアイコンを変更"]').click();
  await until(() => document.querySelector('.document-emoji-picker__emoji'), 'file icon picker');
  [...document.querySelectorAll('.document-emoji-picker__emoji')].find(button => button.textContent === '🐑').click();
  await until(() => folderRow(`content:${text.access_id}`)?.textContent.includes('🐑'), 'changed file icon');
  check(byLabel('Draft').textContent.includes('🐑'), 'Changing a file icon updates the navigation too');
  check(!!folderPane(), 'Changing an icon does not open the file');
  const openFileMenu = async () => {
    const trigger = folderRow(`content:${text.access_id}`).querySelector('button[aria-haspopup="menu"]');
    if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click();
    await wait(40);
  };
  await openFileMenu();
  const fileMenu = await until(() => [...document.querySelectorAll('[data-tn-popup-panel]')]
    .findLast(panel => panel.textContent.includes('バックアップを復元')), 'file actions');
  check(['名前を変更', '複製', '削除'].every(label => fileMenu.textContent.includes(label)), 'Folder file menus include the All files actions');
  await menu('名前を変更');
  const fileRename = await until(() => document.querySelector('[role="dialog"][aria-label="ファイル名を変更"]'), 'file rename from folder');
  check(fileRename.querySelector('input').value === 'Draft', 'Folder file rename targets the selected file');
  fileRename.querySelector('button[aria-label="閉じる"]').click(); await wait(250);
  await openFileMenu();
  await menu('削除する');
  const fileDelete = await until(() => document.querySelector('[role="dialog"][aria-label="削除確認"]'), 'file delete confirmation from folder');
  check(fileDelete.textContent.includes('Draft'), 'Folder file delete asks for confirmation for the selected file');
  fileDelete.querySelector('button[aria-label="閉じる"]').click(); await wait(250);
  folderPane().querySelector('button[aria-label="資料のアイコンを変更"]').click();
  await until(() => document.querySelector('.document-emoji-picker__reset'), 'folder icon picker');
  await clickLabel('閉じる'); await wait(250);
  folderRow(nestedId).querySelector('button[aria-haspopup="menu"]').click(); await wait(40);
  await menu('名前を変更');
  const nestedName = await until(() => document.querySelector('#workspace-folder-name'), 'child folder rename');
  input(nestedName, 'Renamed subfolder'); await wait(25); nestedName.closest('form').requestSubmit();
  await until(() => folderRow(nestedId)?.textContent.includes('Renamed subfolder'), 'renamed child folder');
  check(!!byLabel('Renamed subfolder'), 'Folder row menu renames the child in the navigation');
  folderRow('view:graph').querySelector('button[aria-haspopup="menu"]').click(); await wait(40);
  await menu('名前を編集');
  await until(() => document.querySelector('#flow-view-name'), 'view rename from folder');
  check(document.querySelector('#flow-view-name').value === 'GraphMap', 'Folder view menu targets the selected graph');
  await clickLabel('閉じる'); await wait(250);
  folderRow(nestedId).querySelector('button[aria-haspopup="menu"]').click(); await wait(40);
  await menu('移動…');
  const childMove = await until(() => document.querySelector('select'), 'child folder move');
  childMove.value = ''; childMove.dispatchEvent(new Event('change', { bubbles: true }));
  await wait(25); childMove.closest('form').requestSubmit();
  await until(() => !folderRow(nestedId), 'moved child disappears from folder');
  check(flow.getState().session.navigation.find(node => node.id === nestedId).parentId === null, 'Folder row menu moves children to the selected destination');
  await flow.getState().flush();
  check(saved.navigation.find(node => node.contentsInfo?.access_id === text.access_id).emoji === '🐑', 'File icon changes persist with the navigation');
  for (const [type, label, typeLabel] of [['txt', '本文', 'Text'], ['character', '人物', 'Character'], ['world', '世界観', 'World'], ['entity', 'エンティティ', 'Entity']]) {
    await clickLabel('資料');
    const creationTrigger = ['txt', 'world'].includes(type) ? 'ここに追加' : '資料 の操作';
    await clickLabel(creationTrigger);
    const parentPanel = await until(() => [...document.querySelectorAll('[data-tn-popup-panel]')].findLast(panel => panel.querySelector('[role="menuitem"][aria-haspopup="menu"]')), 'creation menu');
    const createItem = [...parentPanel.querySelectorAll('[role="menuitem"]')].find(item => item.textContent === 'ファイルを作成');
    check(!!createItem?.querySelector('svg'), 'New file displays a submenu arrow');
    createItem.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const submenu = await until(() => document.getElementById(createItem.getAttribute('aria-controls'))?.querySelector('[data-tn-popup-panel]'), 'hover submenu');
    check(submenu.querySelectorAll('[role="menuitem"]').length === 4, 'Hover offers text and three JSON editors');
    const choice = [...submenu.querySelectorAll('[role="menuitem"]')].find(item => item.querySelector('span')?.textContent === label);
    if (type === 'world') {
      choice.focus();
      choice.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    } else choice.click();
    const name = await until(() => document.querySelector('#new-content-name'), 'creation details');
    check(byLabel(creationTrigger).getAttribute('aria-expanded') === 'false', 'Creation closes its parent menu');
    check(!!folderPane(), 'Creation details keep the originating Architecture folder visible');
    check(document.querySelector('label[for="new-content-name"]').textContent === `${typeLabel}名`, `${type} selection reaches the details dialog`);
    check(!name.closest('form').querySelector('[role="radiogroup"]'), 'Details omit the four-way type selector');
    check(!!name.closest('form').querySelector('[aria-label="テンプレートを選択"]') === (type !== 'txt'), 'Only JSON creation includes template settings');
    input(name, `Created ${type}`); await wait(25);
    name.closest('form').requestSubmit();
    await until(() => byLabel(`Created ${type}`), 'created resource');
    const created = flow.getState().session.navigation.find(node => node.contentsInfo?.name === `Created ${type}`);
    check(created?.contentsInfo.content_type === type && created.parentId === folder.id, `${type} is created in the chosen folder`);
    check(creations.at(-1).command === (type === 'txt' ? 'create_document_txt' : 'create_document_json'), `${type} uses the correct creation command`);
    await wait(250);
  }
  await clickLabel('資料');
  window.dispatchEvent(new Event('open-add-episode-dialog'));
  await until(() => document.querySelector('label[for="new-content-name"]')?.textContent === 'Text名', 'shortcut text creation');
  check(document.querySelector('label[for="new-content-name"]').textContent === 'Text名', 'Creation shortcut defaults back to text after JSON creation');
  check(!!folderPane(), 'The creation shortcut keeps the current folder visible');
  await clickLabel('閉じる'); await wait(250);
  await clickLabel('資料 の操作'); await menu('フォルダを取り除く');
  (await until(() => [...document.querySelectorAll('form')].find(form => form.textContent.includes('一つ上の階層')), 'folder removal')).requestSubmit();
  await until(() => !flow.getState().session.navigation.some(node => node.id === folder.id), 'folder removed');
  check(flow.getState().session.navigation.find(node => node.kind === 'content' && node.contentsInfo.access_id === text.access_id).parentId === null,
    'Removing a folder preserves its files at the parent level');
  await until(rootPane, 'Architecture fallback after removing the open folder');
  check(!!rootPane(), 'Removing the open folder returns to Architecture root');
  await flow.getState().flush();
}
if (!fixtureParameters.has('manual')) run().then(() => checkMenuSizes(check, until, wait)).then(() => {
  document.getElementById('result').textContent = `PASS\n${passed.join('\n')}`;
}).catch(error => { document.getElementById('result').textContent = `FAIL\n${error.stack}\n${passed.join('\n')}`; });
