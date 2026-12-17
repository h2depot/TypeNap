import React from 'react';
import { createRoot } from 'react-dom/client';
import { TNThemeContext } from '../../src/Components/TNDesignSystem/theme';
import TN_Button from '../../src/Components/TNDesignSystem/TN_Button';
import TN_IconButton from '../../src/Components/TNDesignSystem/TN_IconButton';
import TN_Checkbox from '../../src/Components/TNDesignSystem/TN_Checkbox';
import TN_RadioButton from '../../src/Components/TNDesignSystem/TN_RadioButton';
import TN_Slider from '../../src/Components/TNDesignSystem/TN_Slider';
import TN_NodeTip from '../../src/Components/TNDesignSystem/TN_NodeTip';
import { TN_ListItem } from '../../src/Components/TNDesignSystem/TN_ListView';
import TN_DropdownMenuPanel from '../../src/Components/TNDesignSystem/TN_DropdownMenuPanel';
import TN_TextField from '../../src/Components/TNDesignSystem/TN_TextField';
import TN_URLField from '../../src/Components/TNDesignSystem/TN_URLField';
import TN_ColorPalette from '../../src/Components/TNDesignSystem/TN_ColorPalette';
import ResizableStoryNavigation from '../../src/Components/Tab_view/Tab_Story/ResizableStoryNavigation';
import DropDownNode from '../../src/Components/Architecture/DropDownNode';
import MemoResize from '../../src/Components/FlowDesignSystem/MemoResize';
import TabularResizeHandle from '../../src/Components/FlowDesignSystem/Tabular/TabularResizeHandle';
import DocumentNode from '../../src/Components/FlowDesignSystem/GraphMap/Nodes/DocumentNode';
import folderStyles from '../../src/Components/Tab_view/Tab_Story/StoryFolderView.module.css';
import '../../src/Components/FlowDesignSystem/Tabular/Tabular.css';
import '../../src/App.css';

const noop = () => {};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const passed = [];
const check = (condition, message) => { if (!condition) throw new Error(message); passed.push(message); };
let fieldFocusCount = 0;
const cases = [
  ['Button', <TN_Button key="Button">Button</TN_Button>, 'button'],
  ['IconButton', <TN_IconButton key="IconButton" icon={<span>Icon</span>} />, 'button'],
  ['Checkbox', <TN_Checkbox key="Checkbox" label="Checkbox label" onChange={noop} />, '[role="checkbox"]'],
  ['Radio', <TN_RadioButton key="Radio" label="Radio label" onChange={noop} />, '[role="radio"]'],
  ['Slider', <TN_Slider key="Slider" value={50} onChange={noop} />, '[role="slider"]'],
  ['NodeTip', <TN_NodeTip key="NodeTip" name="Tip"><span>Tip anchor</span></TN_NodeTip>, '.TN-node-tip-anchor'],
  ['ListItem', <TN_ListItem key="ListItem" title="Row" tabIndex={0} onClick={noop} />, '[data-tn-list-item]'],
  ['Menu item', <TN_DropdownMenuPanel key="Menu item" theme="dark" owner="focus-check" items={[{ label: 'Action' }]} onSelect={noop} />, '[role="menuitem"]'],
  ['Folder name', <textarea key="Folder name" className={folderStyles.name} defaultValue="Folder" />, 'textarea'],
  ['TextField', <TN_TextField key="TextField" value="Value" onChange={noop} onFocus={() => fieldFocusCount++} />, 'input'],
  ['URLField', <TN_URLField key="URLField" value="https://example.com" onChange={noop} onFocus={() => fieldFocusCount++} />, 'input'],
  ['Architecture', <DropDownNode key="Architecture" name="Group" />, 'button'],
  ['Document', <DocumentNode key="Document" name="Document">Text</DocumentNode>, '.document-node__toggle'],
  ['Memo resize', <div key="Memo resize" style={{ position: 'relative', height: 120, '--memo-on': '#d4cfbf' }}><MemoResize handleProps={() => ({})} /></div>, '.memo-resize--right'],
  ['Tabular resize', <div key="Tabular resize" className="tabular" style={{ position: 'relative', height: 120 }}><TabularResizeHandle kind="column" value={100} label="Resize" onChange={noop} onStart={noop} onEnd={noop} /></div>, '.tabular__resize-handle'],
];
const root = createRoot(document.getElementById('root'));

async function run() {
  for (const theme of ['light', 'dark']) {
    document.documentElement.dataset.theme = theme;
    root.render(<TNThemeContext.Provider value={theme}>
      <input data-focus-seed aria-label="Focus seed" />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
        {cases.map(([name, node]) => <section key={name} data-focus-case={name} style={{ position: 'relative', minHeight: 60 }}>{node}</section>)}
      </div>
      <div style={{ display: 'flex', height: 200, width: 800 }}><ResizableStoryNavigation storyName="Focus fixture">{() => 'Navigation'}</ResizableStoryNavigation></div>
      <TN_ColorPalette value="selected" onChange={noop} options={[{ value: 'selected', label: 'Selected color', color: '#85916d' }]} />
    </TNThemeContext.Provider>);
    await wait(500);
    const seed = document.querySelector('[data-focus-seed]');
    for (const [name, , selector] of cases) {
      const host = document.querySelector(`[data-focus-case="${name}"]`);
      const target = host.querySelector(selector);
      seed.focus(); target.focus({ preventScroll: true });
      await wait(50);
      check(document.activeElement === target && getComputedStyle(target).outlineStyle === 'none',
        `${theme}: ${name} focus adds no outline`);
    }
    for (const name of ['TextField', 'URLField']) {
      const host = document.querySelector(`[data-focus-case="${name}"]`);
      const input = host.querySelector('input');
      const frame = input.parentElement.parentElement;
      seed.focus(); await wait(400);
      const shadow = getComputedStyle(frame).boxShadow;
      input.focus(); await wait(400);
      const focusedShadow = getComputedStyle(frame).boxShadow;
      const accentOpacity = getComputedStyle(frame.children[1]).opacity;
      check(focusedShadow === shadow && accentOpacity === '0',
        `${theme}: ${name} focus adds no glow or accent border (${shadow} -> ${focusedShadow}; accent opacity ${accentOpacity})`);
    }
    const handle = document.querySelector('[role="separator"][aria-controls]');
    seed.focus(); handle.focus();
    check(getComputedStyle(handle).outlineStyle === 'none', `${theme}: navigation has no outer focus frame`);
    handle.dataset.resizing = 'true';
    check(getComputedStyle(handle, '::before').width === '3px' && getComputedStyle(handle).outlineStyle === 'none',
      `${theme}: resizing displays one indicator without an outer frame`);
    handle.dataset.resizing = 'false';
    const selectedColor = document.querySelector('button[aria-label="Selected color"]');
    check(getComputedStyle(selectedColor.firstElementChild).outlineStyle === 'solid',
      `${theme}: selected palette marker remains visible`);

    const button = document.querySelector('[data-focus-case="Button"] button');
    const accentLayer = button.children[1];
    button.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    await wait(500);
    const hoverOpacity = parseFloat(getComputedStyle(accentLayer).opacity);
    check(hoverOpacity > 0.9, `${theme}: explicit button hover remains active (opacity ${hoverOpacity})`);
    button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', pointerId: 1, isPrimary: true, button: 0, buttons: 1 }));
    await wait(150);
    check(new DOMMatrix(getComputedStyle(button).transform).a < 1, `${theme}: explicit button tap remains active`);
    window.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'mouse', pointerId: 1, isPrimary: true, button: 0 }));
    button.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
  }
  check(fieldFocusCount >= 4, 'Input focus callbacks still run');
}
const finish = report => {
  document.getElementById('result').textContent = report;
  return fetch('./focus-result', { method: 'POST' });
};
run().then(() => finish(`PASS\n${passed.join('\n')}`))
  .catch(error => finish(`FAIL\n${error.stack}\n${passed.join('\n')}`));
