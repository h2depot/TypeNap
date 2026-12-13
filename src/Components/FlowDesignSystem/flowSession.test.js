import test, { after } from 'node:test'
import assert from 'node:assert/strict'

// Observe both browser storage entry points, including module initialization.
const original = Object.fromEntries(['window', 'localStorage'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
let storageCalls = 0
const denied = () => { storageCalls++; throw new Error('Session must not access storage') }
Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: denied })
Object.defineProperty(globalThis, 'window', { configurable: true, value: Object.defineProperty({}, 'localStorage', { get: denied }) })
after(() => {
  assert.equal(storageCalls, 0)
  for (const key of Object.keys(original)) {
    if (original[key]) Object.defineProperty(globalThis, key, original[key])
    else delete globalThis[key]
  }
})
const { createFlowSessionStore, graphElements } = await import('./flowSession.js')
const { validTabularData, tabularReducer } = await import('./Tabular/tabularState.js')
const { graphHistoryReducer } = await import('./GraphMap/graphHistory.js')
const store = () => {
  const instance = createFlowSessionStore()
  return { dispatch: instance.getState().dispatch, session: () => instance.getState().session }
}
const node = (id, type = 'memo') => ({ id, type, position: { x: 10, y: 20 }, data: { name: id, content: '<p>Draft</p>' } })
const edit = (dispatch, id, action) => dispatch({ type: 'edit', id,
  update: current => (id.startsWith('graph') ? graphHistoryReducer : tabularReducer)(current, action) })
const addNodes = (dispatch, nodes) => edit(dispatch, 'graph', { type: 'nodes', changes: nodes.map(item => ({ type: 'add', item })) })

test('catalog actions operate without storage and remove only the selected view', () => {
  const { dispatch, session } = store()
  dispatch({ type: 'create', view: { id: 'tabular-new', type: 'tabular', name: 'New' } })
  assert.equal(session().histories['tabular-new'].present.rows.length, 0)
  dispatch({ type: 'rename', id: 'tabular-new', name: 'Revised' })
  const before = session()
  dispatch({ type: 'rename', id: 'tabular-new', name: 'Ｔａｂｕｌａｒ' })
  assert.equal(session(), before, 'normalized duplicate names must be rejected')
  dispatch({ type: 'reorder', id: 'tabular-new', overId: 'graph' })
  assert.equal(session().views[0].name, 'Revised')
  dispatch({ type: 'remove', id: 'tabular-new' })
  assert.deepEqual(session().views.map(view => view.id), ['graph', 'tabular'])
  assert.equal(session().histories['tabular-new'], undefined)
  const removed = session()
  edit(dispatch, 'tabular-new', { type: 'addColumn', id: 'late' })
  assert.equal(session(), removed, 'late callbacks must not recreate a deleted view')
})

test('graph duplication uses current edits, remaps connections and preserves content references', () => {
  const { dispatch, session } = store()
  const linked = node('person', 'character')
  linked.data.contentsInfo = { access_id: 'original-content', content_type: 'character', story_name: 'A', name: 'Person' }
  addNodes(dispatch, [node('memo'), linked])
  edit(dispatch, 'graph', { type: 'connect', connection: { source: 'memo', target: 'person' } })
  edit(dispatch, 'graph', { type: 'nodes', changes: [{ type: 'replace', id: 'memo', item: {
    ...node('memo'), data: { name: 'Live name', content: '<p>Unsaved edit</p>' },
  } }] })
  const source = session().histories.graph.present
  dispatch({ type: 'duplicate', id: 'graph' })
  const copyId = session().views.at(-1).id
  const history = session().histories[copyId]
  assert.equal(history.past.length, 0)
  assert.equal(history.present.nodes[0].data.content, '<p>Unsaved edit</p>')
  assert.notEqual(history.present.nodes[0].id, source.nodes[0].id)
  assert.notEqual(history.present.edges[0].id, source.edges[0].id)
  assert.equal(history.present.edges[0].source, history.present.nodes[0].id)
  assert.equal(history.present.edges[0].target, history.present.nodes[1].id)
  assert.equal(history.present.nodes[1].data.contentsInfo.access_id, 'original-content')
  history.present.nodes[1].data.contentsInfo.name = 'Copy only'
  assert.equal(source.nodes[1].data.contentsInfo.name, 'Person')
  dispatch({ type: 'duplicate', id: 'graph' })
  assert.equal(new Set(session().views.map(view => view.id)).size, 4)
  assert.notEqual(session().views.at(-1).name, session().views.at(-2).name)
})

test('unopened views can be duplicated and table defaults use current graph elements', () => {
  const { dispatch, session } = store()
  dispatch({ type: 'duplicate', id: 'graph' })
  assert.deepEqual(session().histories[session().views.at(-1).id].present, { nodes: [], edges: [] })
  addNodes(dispatch, [node('person', 'character')])
  assert.equal(session().histories.tabular, undefined)
  dispatch({ type: 'duplicate', id: 'tabular' })
  const copy = session().histories[session().views.at(-1).id].present
  assert.ok(validTabularData(copy))
  assert.equal(copy.rows.at(-1).element.id, 'person')
  assert.deepEqual(copy, session().histories.tabular.present)
  assert.notEqual(copy.rows, session().histories.tabular.present.rows)
})

test('graph edits and undo/redo survive view switches and do not affect another view', () => {
  const { dispatch, session } = store()
  addNodes(dispatch, [node('a')])
  edit(dispatch, 'graph', { type: 'endEdit' })
  edit(dispatch, 'graph', { type: 'nodes', changes: [{ type: 'position', id: 'a', position: { x: 99, y: 88 }, dragging: false }] })
  dispatch({ type: 'open', id: 'tabular' })
  dispatch({ type: 'open', id: 'graph' })
  edit(dispatch, 'graph', { type: 'undo' })
  assert.deepEqual(session().histories.graph.present.nodes[0].position, { x: 10, y: 20 })
  edit(dispatch, 'graph', { type: 'redo' })
  assert.deepEqual(session().histories.graph.present.nodes[0].position, { x: 99, y: 88 })
  dispatch({ type: 'create', view: { id: 'graph-other', type: 'graph', name: 'Other' } })
  assert.equal(session().histories['graph-other'].present.nodes.length, 0)
  assert.equal(graphElements(session()).length, 1)
})

test('consecutive table edits, undo/redo, dimensions and duplication use the latest state', () => {
  const { dispatch, session } = store()
  dispatch({ type: 'create', view: { id: 'tabular-live', type: 'tabular', name: 'Live' } })
  const table = action => edit(dispatch, 'tabular-live', action)
  table({ type: 'addRow', row: { id: 'row', kind: 'note', name: 'Note', summary: '' } })
  table({ type: 'updateCell', rowId: 'row', columnId: 'column-start', patch: { text: 'Line 1\nLine 2' }, group: 'cell' })
  table({ type: 'endEdit' })
  table({ type: 'resizeColumn', id: 'column-start', size: 400 })
  table({ type: 'undo' })
  assert.equal(session().histories['tabular-live'].present.columns[0].width, undefined)
  table({ type: 'redo' })
  dispatch({ type: 'duplicate', id: 'tabular-live' })
  const copyId = session().views.at(-1).id
  const copy = session().histories[copyId].present
  assert.equal(copy.cells.row['column-start'].text, 'Line 1\nLine 2')
  assert.equal(copy.columns[0].width, 400)
  assert.ok(validTabularData(copy))
  table({ type: 'removeRow', id: 'row' })
  assert.equal(copy.rows.length, 1)
  assert.equal(session().histories['tabular-live'].present.rows.length, 0)
})

test('story sessions are isolated and a new tab session starts fresh', () => {
  const first = store()
  const second = store()
  addNodes(first.dispatch, [node('only-first')])
  first.dispatch({ type: 'rename', id: 'graph', name: 'First story' })
  second.dispatch({ type: 'open', id: 'graph' })
  assert.equal(second.session().views[0].name, 'GraphMap')
  assert.equal(second.session().histories.graph.present.nodes.length, 0)
  assert.equal(first.session().histories.graph.present.nodes.length, 1)
  assert.equal(store().session().histories.graph, undefined)
  assert.equal(storageCalls, 0)
})
