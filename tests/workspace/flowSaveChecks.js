// In-memory IPC controls let real GraphMap/Tabular edits exercise the save UI.
import { useToastStore } from '../../src/store/toastStore.js'
import { useAppSettings } from '../../src/store/saving/appSettings'
import { useTabStore } from '../../src/store/tabStore'

export async function checkFlowSaveUI({ check, until, wait, clickLabel, menu, flow, control }) {
  const indicator = toolbar => document.querySelector(`${toolbar} .flow-save-status`)
  const stateIs = (toolbar, status) => indicator(toolbar)?.dataset.saveState === status
  const noSaveBanner = () => ![...document.querySelectorAll('[role="status"]')]
    .some(element => /構成を保存中|構成は保存済み/.test(element.textContent))
  const addMemo = async () => {
    document.querySelector('.graph-toolbar__add button').click(); await wait(40); await menu('メモ')
  }
  const addColumn = () => [...document.querySelectorAll('.tabular__toolbar button')].find(button => button.textContent === '列を追加').click()
  const toolbarAction = (toolbar, label) => document.querySelector(`${toolbar} button[aria-label="${label}"]`).click()
  const waitSaved = toolbar => until(() => stateIs(toolbar, 'saved'), 'settled autosave')
  const position = element => { const rect = element.getBoundingClientRect(); return { top: rect.top, width: rect.width, height: rect.height } }
  const samePosition = (element, baseline) => Object.entries(baseline).every(([key, value]) => Math.abs(position(element)[key] - value) < 0.5)

  const graph = '.graph-toolbar'
  await until(() => indicator(graph), 'GraphMap resident save status')
  await flow.getState().flush(); await waitSaved(graph)
  const graphStatus = indicator(graph)
  const graphPosition = position(graphStatus)
  const graphTop = document.querySelector('.graph-map').getBoundingClientRect().top
  check(!!graphStatus.querySelector('.original-icon-save-check'), 'GraphMap keeps the supplied saved icon in its toolbar')
  const historyButton = document.querySelector('.graph-toolbar__history button')
  check(Math.abs(graphStatus.getBoundingClientRect().top + graphStatus.getBoundingClientRect().height / 2
    - historyButton.getBoundingClientRect().top - historyButton.getBoundingClientRect().height / 2) < 0.5,
  'GraphMap save status aligns with its toolbar buttons')
  control.hold = true
  await addMemo()
  await until(() => stateIs(graph, 'waiting'), 'GraphMap waiting status')
  check(!!indicator(graph).querySelector('.original-icon-unsaved'), 'Pending changes use the supplied Unsaved icon')
  await until(() => stateIs(graph, 'saving') && control.release, 'GraphMap saving status')
  check(!!indicator(graph).querySelector('.original-icon-unsaved'), 'The Unsaved icon remains until the write succeeds')
  check(indicator(graph) === graphStatus && samePosition(graphStatus, graphPosition) && noSaveBanner(),
    'GraphMap status stays mounted and the toolbar does not jump while saving')
  check(document.querySelector('.graph-map').getBoundingClientRect().top === graphTop, 'Saving does not push GraphMap down')
  control.hold = false; control.release(); control.release = null
  await waitSaved(graph)
  control.failure = 'Fixture save failure'
  const graphToasts = new Set(useToastStore.getState().toasts.map(toast => toast.id))
  toolbarAction(graph, '元に戻す')
  await until(() => stateIs(graph, 'saveFailed'), 'GraphMap failed save')
  check(!!indicator(graph).querySelector('.original-icon-save-problem') && flow.getState().dirty,
    'A failed save uses SaveProblem and preserves the draft')
  const graphErrors = useToastStore.getState().toasts.filter(toast => !graphToasts.has(toast.id))
  check(graphErrors.length === 1 && graphErrors[0].type === 'error' && graphErrors[0].message.includes('Fixture'),
    'GraphMap save failure produces one error Toast identifying the story')
  await until(() => document.querySelector('[data-test-toasts]').textContent.includes(graphErrors[0].message), 'visible save failure Toast')
  control.failure = null
  indicator(graph).querySelector('button').click(); await wait(40); await menu('保存を再試行')
  await waitSaved(graph)
  check(!flow.getState().dirty && !!indicator(graph).querySelector('.original-icon-save-check'),
    'Retry from SaveProblem persists the draft and restores SaveCheck')
  control.warning = 'Fixture save warning'
  toolbarAction(graph, 'やり直す')
  await until(() => stateIs(graph, 'warning'), 'save warning')
  check(!!indicator(graph).querySelector('.original-icon-save-check'), 'A saved warning does not use the Unsaved icon')
  check(indicator(graph).querySelector('button').title.includes(control.warning), 'Save warnings remain available from the icon')
  control.warning = null
  toolbarAction(graph, '元に戻す'); await waitSaved(graph)

  await clickLabel('Tabular')
  const table = '.tabular__toolbar'
  await until(() => indicator(table)?.getClientRects().length, 'Tabular resident save status')
  await flow.getState().flush(); await waitSaved(table)
  const tableStatus = indicator(table), tablePosition = position(tableStatus)
  const tableTop = document.querySelector('.tabular__viewport').getBoundingClientRect().top
  check(!!tableStatus.querySelector('.original-icon-save-check'), 'Tabular keeps the supplied saved icon in its toolbar')
  control.hold = true
  addColumn()
  await until(() => stateIs(table, 'saving') && control.release, 'Tabular saving status')
  check(samePosition(tableStatus, tablePosition) && document.querySelector('.tabular__viewport').getBoundingClientRect().top === tableTop && noSaveBanner(),
    'Tabular status and table stay in place while saving')
  control.hold = false; control.release(); control.release = null
  await waitSaved(table)
  control.failure = 'Fixture table failure'
  const tableToasts = new Set(useToastStore.getState().toasts.map(toast => toast.id))
  addColumn()
  await until(() => stateIs(table, 'saveFailed'), 'Tabular failed save')
  check(!!indicator(table).querySelector('.original-icon-save-problem') && flow.getState().dirty,
    'Tabular uses SaveProblem for a failed write and keeps the draft')
  const problemIds = [...document.querySelectorAll('.original-icon-save-problem [id]')].map(element => element.id)
  check(problemIds.length > 0 && new Set(problemIds).size === problemIds.length,
    'SaveProblem masks and clips have unique IDs across views')
  const tableErrors = useToastStore.getState().toasts.filter(toast => !tableToasts.has(toast.id))
  check(tableErrors.length === 1 && tableErrors[0].type === 'error', 'Tabular save failure produces one error Toast')
  await until(() => document.querySelector('[data-test-toasts]').textContent.includes(tableErrors[0].message), 'visible table save failure Toast')
  indicator(table).querySelector('button').click(); await wait(40); await menu('読み込みを再試行')
  const confirmation = await until(() => document.querySelector('[role="dialog"][aria-label="読み込みを再試行"]'), 'reload draft confirmation')
  check(flow.getState().dirty, 'Reload still asks before discarding an unsaved draft')
  ;[...confirmation.querySelectorAll('button')].find(button => button.textContent === 'キャンセル').click()
  await wait(250)
  control.failure = null
  indicator(table).querySelector('button').click(); await wait(40); await menu('保存を再試行')
  await waitSaved(table)
  const ids = [...document.querySelectorAll('.flow-save-status svg [id]')].map(element => element.id)
  check(ids.length > 0 && new Set(ids).size === ids.length, 'Saved icon masks and clips have unique IDs across views')
  await clickLabel('GraphMap')
  await until(() => indicator(graph), 'return to GraphMap')
  await useAppSettings.getState().updateSetting('autoSave', false)
  const manualRevision = flow.getState().revision
  await addMemo(); await wait(900)
  check(flow.getState().dirty && flow.getState().revision === manualRevision,
    'GraphMap manual mode does not write after editing')
  indicator(graph).querySelector('button').click()
  await waitSaved(graph)
  check(flow.getState().revision > manualRevision, 'GraphMap save icon writes in one click in manual mode')
  await clickLabel('Tabular')
  await until(() => indicator(table)?.getClientRects().length, 'manual Tabular')
  const tableRevision = flow.getState().revision
  addColumn(); await wait(900)
  check(flow.getState().dirty && flow.getState().revision === tableRevision,
    'Tabular manual mode does not write after editing')
  document.activeElement?.blur()
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', keyCode: 83, ctrlKey: true, bubbles: true, cancelable: true }))
  await waitSaved(table)
  check(flow.getState().revision > tableRevision, 'Ctrl+S saves Tabular in manual mode')
  addColumn(); await wait(40)
  const tabs = useTabStore.getState()
  check(await tabs.closeTab(tabs.tabsList.findIndex(tab => tab.id === 'story-tab')) === false && flow.getState().dirty,
    'Closing a manually edited flow cannot silently save or discard its draft')
  await useAppSettings.getState().updateSetting('autoSave', true)
  await waitSaved(table)
  check(!flow.getState().dirty, 'Enabling autosave persists an existing manual flow draft')
  await clickLabel('GraphMap')
}
