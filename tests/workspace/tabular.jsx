import React from 'react'
import { createRoot } from 'react-dom/client'
import Tabular from '../../src/Components/FlowDesignSystem/Tabular/Tabular.jsx'
import { createTabularHistory, tabularReducer, validTabularData } from '../../src/Components/FlowDesignSystem/Tabular/tabularState.js'
import { documentToText } from '../../src/Components/Tab_view/Tab_Work/Shared/plainTextEditor.js'
import '../../src/App.css'
import '../../src/Components/FlowDesignSystem/main.css'

const initial = {
  columns: [{ id: 'scene', title: '場面' }, { id: 'next', title: '次の場面' }],
  rows: Array.from({ length: 30 }, (_, index) => ({ id: `row-${index}`, kind: 'note', name: `行${index}`, summary: '' })),
  cells: { 'row-0': { scene: { text: '元の本文\n\n  余白\n' } } },
}
let history = createTabularHistory(initial)
let dispatch
function Fixture() {
  const [state, setState] = React.useState(history)
  dispatch = action => {
    history = tabularReducer(history, action)
    setState(history)
    return history
  }
  return <><button id="outside">外側</button><Tabular history={state} onAction={dispatch} theme="dark" /></>
}
createRoot(document.getElementById('root')).render(<React.StrictMode><Fixture /></React.StrictMode>)

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const checks = []
function check(condition, message) {
  if (!condition) throw new Error(message)
  checks.push(message)
}
async function until(predicate, message) {
  for (let i = 0; i < 100; i++) {
    const result = predicate()
    if (result) return result
    await wait(10)
  }
  throw new Error(`Timed out: ${message}`)
}
const input = () => document.querySelector('.tabular__cell-input')
const cell = () => document.querySelector('.tabular__cell')
const savedText = () => history.present.cells['row-0']?.scene?.text ?? ''
const key = (key, options = {}) => input().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }))
async function open(target = cell()) {
  target.querySelector('.tabular__cell-content').click()
  await until(() => input()?.editor?.isFocused, 'cell focus')
  return input().editor
}
async function finish() {
  key('Enter', { ctrlKey: true })
  await until(() => !input(), 'finished editing')
  await wait(30)
}
function paste(text) {
  const clipboardData = new DataTransfer()
  clipboardData.setData('text/plain', text)
  clipboardData.setData('text/html', '<h1>書式つき</h1>')
  input().dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
}

async function run() {
  await until(() => document.querySelectorAll('.tabular__cell').length === 60, 'table mounted')
  check(!input() && !document.querySelector('[contenteditable="true"]'), '60 display cells mount no TipTap editors')
  const original = savedText()
  let editor = await open()
  check(document.querySelectorAll('[contenteditable="true"]').length === 1 && !cell().querySelector('textarea'), 'Only the editing cell mounts TipTap')
  check(documentToText(editor.state.doc) === original, 'Opening preserves blank lines, spaces and the trailing newline')
  const height = cell().getBoundingClientRect().height
  editor.commands.insertContent('追記')
  await wait(20)
  check(savedText() === `${original}追記`, 'Typing updates the existing plain text cell data')
  key('z', { ctrlKey: true })
  await wait(20)
  check(savedText() === original, 'Ctrl+Z undoes text inside the editing cell')
  key('z', { ctrlKey: true, shiftKey: true })
  await wait(20)
  check(savedText() === `${original}追記`, 'Ctrl+Shift+Z redoes text inside the editing cell')
  key('Enter')
  await wait(20)
  check(savedText() === `${original}追記\n`, 'Enter inserts a line break without finishing')
  // Exercise clipboard behavior after React has updated the editor options.
  paste('一行目\n\n  二行目\n')
  await wait(20)
  const edited = `${original}追記\n一行目\n\n  二行目\n`
  check(savedText() === edited && !input().querySelector('h1'), 'Paste stays plain text and preserves multiline whitespace after rerenders')
  editor.commands.selectAll()
  const copied = editor.view.someProp('clipboardTextSerializer')(editor.state.selection.content(), editor.view)
  check(copied === edited, 'Copy preserves single newlines, blank lines and whitespace')
  editor.commands.setTextSelection(editor.state.doc.content.size - 1)
  check(cell().getBoundingClientRect().height === height && input().scrollHeight > input().clientHeight, 'Long content scrolls inside the fixed cell height')
  check(validTabularData(history.present), 'Edited cells retain the existing save schema')
  await finish()
  check(editor.isDestroyed && document.activeElement === cell().querySelector('button'), 'Finishing destroys TipTap and returns focus to the cell')
  check(cell().querySelector('span').textContent === edited, 'Display mode shows the saved plain text')
  dispatch({ type: 'undo' }); await wait(20)
  check(savedText() === original, 'Table Undo reverses the complete cell edit')
  dispatch({ type: 'redo' }); await wait(20)
  check(savedText() === edited, 'Table Redo restores the complete cell edit')

  editor = await open()
  editor.commands.insertContent('取り消す')
  await wait(20)
  key('Escape', { isComposing: true })
  key('Enter', { ctrlKey: true, isComposing: true })
  check(!!input() && savedText().endsWith('取り消す'), 'IME key events do not cancel or finish the cell')
  key('Escape')
  await until(() => !input(), 'cancelled editing')
  check(savedText() === edited, 'Escape restores the value from the start of editing')

  editor = await open()
  editor.commands.insertContent('外部Undo')
  await wait(20)
  dispatch({ type: 'undo' }); await wait(30)
  check(documentToText(editor.state.doc) === savedText(), 'An external table Undo synchronizes an open editor')
  check(!editor.commands.undo(), 'External table changes reset local undo history')
  document.getElementById('outside').focus()
  await until(() => !input(), 'blur finished editing')
  check(document.activeElement.id === 'outside', 'Leaving the cell finishes without stealing focus')

  const empty = document.querySelectorAll('.tabular__cell')[1]
  editor = await open(empty)
  check(input().querySelector('[data-placeholder="入力…"]') && documentToText(editor.state.doc) === '', 'An empty cell shows a placeholder without saving it')
  const previous = editor
  cell().querySelector('button').focus()
  cell().querySelector('button').click()
  await until(() => input()?.editor !== previous && input()?.editor?.isFocused, 'switching cells')
  await until(() => previous.isDestroyed, 'previous editor cleanup')
  check(document.querySelectorAll('[contenteditable="true"]').length === 1 && previous.isDestroyed, 'Switching cells disposes the previous editor')
  input().editor.commands.insertContent('チェック')
  await wait(20)
  document.querySelector('.tabular__cell-tools button').focus()
  check(!!input(), 'Moving focus to the completion button keeps editing active')
  document.querySelector('.tabular__cell-tools button').click()
  await until(() => !input(), 'completion button')
  check(savedText().endsWith('チェック'), 'The completion button retains the edit')
  await open()
  document.querySelector('.tabular__cell-tools button').focus()
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await until(() => !input(), 'cancel from completion button')
  check(savedText().endsWith('チェック'), 'Escape also cancels when the completion button has focus')
  document.getElementById('result').textContent = `PASS\n${checks.join('\n')}`
}
run().catch(error => {
  document.getElementById('result').textContent = `FAIL\n${checks.join('\n')}\n${error.stack}\nEditor: ${JSON.stringify({ focused: input()?.editor?.isFocused, destroyed: input()?.editor?.isDestroyed, initialized: input()?.editor?.isInitialized, connected: input()?.isConnected, visible: input()?.getBoundingClientRect().toJSON() })}\nActive: ${document.activeElement?.tagName}.${document.activeElement?.className}`
}).finally(() => fetch('./tabular-result', { method: 'POST' }))
