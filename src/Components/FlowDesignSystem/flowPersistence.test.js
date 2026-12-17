import test from 'node:test'
import assert from 'node:assert/strict'
import { createPersistentFlowStore, attachFlowStore, flushFlowStory, withFlowStoryMutation, discardFlowStory, pendingFlowViews } from './flowPersistence.js'
import { serializeFlowSession } from './flowSession.js'
import { tabularReducer } from './Tabular/tabularState.js'
import { useToastStore } from '../../store/toastStore.js'
import i18next from 'i18next'
import { readFileSync } from 'node:fs'
import { withImageReferenceWrite } from '../../store/imageReferenceWrites.js'

await i18next.init({ lng: 'ja', resources: { ja: { translation: JSON.parse(readFileSync(new URL('../../Constants/Language/ja.json', import.meta.url), 'utf8')) } } })

const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
const tick = () => new Promise(resolve => setTimeout(resolve, 0))
const backend = () => {
  let saved = null
  const writes = []
  return { writes, read: () => saved, transport: async (command, args) => {
    if (command === 'load_flow_views') return structuredClone(saved)
    if ((saved?.revision ?? 0) !== args.expectedRevision) throw new Error('stale revision')
    saved = { schemaVersion: 1, revision: args.expectedRevision + 1, views: structuredClone(args.views), navigation: structuredClone(args.navigation ?? []) }
    writes.push(structuredClone(args)); return { revision: saved.revision }
  } }
}
const tableEdit = (store, text) => store.getState().dispatch({ type: 'edit', id: 'tabular', update: current => tabularReducer(current,
  { type: 'updateCell', rowId: 'plot', columnId: 'beginning', patch: { text } }) })

test('navigation shares the atomic view revision and survives view duplication, deletion and reopening', async () => {
  const disk = backend(), store = createPersistentFlowStore('A', { delay: 60000, transport: disk.transport })
  await store.getState().initialize()
  const nodes = [{ id: 'folder', kind: 'folder', name: 'Notes', emoji: '🐑', parentId: null }]
  store.getState().dispatch({ type: 'navigation', nodes })
  store.getState().dispatch({ type: 'duplicate', id: 'graph' })
  store.getState().dispatch({ type: 'remove', id: 'tabular' })
  await store.getState().flush()
  assert.deepEqual(disk.read().navigation, nodes)
  const reopened = createPersistentFlowStore('A', { delay: 60000, transport: disk.transport })
  await reopened.getState().initialize()
  assert.deepEqual(reopened.getState().session.navigation, nodes)
  const before = reopened.getState().session
  reopened.getState().dispatch({ type: 'navigation', nodes: [{ ...nodes[0], parentId: 'folder' }] })
  assert.equal(reopened.getState().session, before)
})

test('loading cannot overwrite disk and empty catalogs survive reopening', async () => {
  const disk = backend(), gate = deferred()
  const store = createPersistentFlowStore('A', { delay: 60000, transport: (command,args) => command === 'load_flow_views' ? gate.promise : disk.transport(command,args) })
  const load = store.getState().initialize()
  store.getState().dispatch({ type: 'remove', id: 'graph' })
  assert.equal(disk.writes.length, 0)
  gate.resolve(null); await load
  assert.equal(store.getState().dirty, false)
  store.getState().dispatch({ type: 'remove', id: 'graph' })
  store.getState().dispatch({ type: 'remove', id: 'tabular' })
  await store.getState().flush()
  const reopened = createPersistentFlowStore('A', { transport: disk.transport })
  await reopened.getState().initialize()
  assert.deepEqual(reopened.getState().session.views, [])
})

test('edits arriving during a save are written afterwards with the new revision', async () => {
  const disk = backend(), gate = deferred()
  let first = true
  const store = createPersistentFlowStore('A', { delay: 60000, transport: async (command,args) => {
    if (command === 'save_flow_views' && first) { first = false; await gate.promise }
    return disk.transport(command,args)
  } })
  await store.getState().initialize(); tableEdit(store, 'First draft')
  const save = store.getState().flush(); await tick()
  tableEdit(store, 'Latest draft'); gate.resolve(); await save
  assert.deepEqual(disk.writes.map(write => write.expectedRevision), [0, 1])
  assert.equal(disk.read().views[1].document.data.cells.plot.beginning.text, 'Latest draft')
  assert.equal(store.getState().dirty, false)
})

test('failed saves keep drafts, block reload without consent, and retry successfully', async () => {
  const disk = backend(); let fail = true
  const store = createPersistentFlowStore('A', { delay: 60000, transport: (command,args) => {
    if (command === 'save_flow_views' && fail) return Promise.reject(new Error('disk locked'))
    return disk.transport(command,args)
  } })
  await store.getState().initialize(); tableEdit(store, 'Keep me')
  const existingToasts = new Set(useToastStore.getState().toasts.map(toast => toast.id))
  const firstSave = store.getState().flush()
  const concurrentSave = store.getState().flush()
  assert.equal(firstSave, concurrentSave)
  await assert.rejects(firstSave, /disk locked/)
  const errors = useToastStore.getState().toasts.filter(toast => !existingToasts.has(toast.id))
  assert.equal(errors.length, 1)
  assert.equal(errors[0].type, 'error')
  assert.match(errors[0].message, /A.*保存.*編集内容は保持/)
  assert.equal(store.getState().dirty, true)
  await assert.rejects(store.getState().initialize(), /Unsaved/)
  assert.equal(serializeFlowSession(store.getState().session)[1].document.data.cells.plot.beginning.text, 'Keep me')
  fail = false; await store.getState().flush(); assert.equal(store.getState().dirty, false)
  assert.equal(useToastStore.getState().toasts.filter(toast => !existingToasts.has(toast.id)).length, 1)
})

test('manual mode cancels queued autosaves and enabling it saves the current draft', async () => {
  const disk = backend(), store = createPersistentFlowStore('Manual', { delay: 5, autoSave: false, transport: disk.transport })
  await store.getState().initialize(); tableEdit(store, 'Manual draft')
  await new Promise(resolve => setTimeout(resolve, 30)); assert.equal(disk.writes.length, 0)
  await store.getState().flush(); assert.equal(disk.writes.length, 1)
  tableEdit(store, 'Queued draft'); store.getState().setAutoSave(true); store.getState().setAutoSave(false)
  await new Promise(resolve => setTimeout(resolve, 30)); assert.equal(disk.writes.length, 1)
  store.getState().setAutoSave(true)
  await new Promise(resolve => setTimeout(resolve, 30)); assert.equal(disk.writes.length, 2)
  assert.equal(store.getState().dirty, false)
})

test('switching to manual mode during autosave finishes its snapshot and keeps later edits unsaved', async () => {
  const disk = backend(), gate = deferred(), started = deferred()
  const store = createPersistentFlowStore('Switch', { delay: 5, transport: async (command, args) => {
    if (command === 'save_flow_views') { started.resolve(); await gate.promise }
    return disk.transport(command, args)
  } })
  await store.getState().initialize(); tableEdit(store, 'Snapshot'); await started.promise
  store.getState().setAutoSave(false); tableEdit(store, 'New manual draft'); gate.resolve()
  await store.getState().waitForSave()
  assert.equal(disk.writes.length, 1); assert.equal(store.getState().dirty, true)
  await store.getState().flush()
  assert.equal(disk.writes.length, 2); assert.equal(store.getState().dirty, false)
})

test('detaching and renaming manual flows never saves implicitly; explicit discard does not write', async () => {
  const disk = backend(), store = createPersistentFlowStore('Detach', { autoSave: false, transport: disk.transport })
  const detach = attachFlowStore(store)
  await store.getState().initialize(); tableEdit(store, 'Keep draft'); detach(); await tick()
  assert.equal(disk.writes.length, 0); assert.ok(pendingFlowViews().includes('Detach'))
  await withFlowStoryMutation('Detach', async () => {}, { renameTo: 'Renamed manual' })
  assert.equal(disk.writes.length, 0); assert.equal(store.getState().dirty, true)
  await discardFlowStory('Renamed manual')
  assert.equal(disk.writes.length, 0); assert.ok(!pendingFlowViews().includes('Renamed manual'))
})

test('an explicit save during an automatic write also saves newer manual edits', async () => {
  const disk = backend(), gate = deferred(), started = deferred()
  const store = createPersistentFlowStore('Explicit', { delay: 5, transport: async (command, args) => {
    if (command === 'save_flow_views') { started.resolve(); await gate.promise }
    return disk.transport(command, args)
  } })
  await store.getState().initialize(); tableEdit(store, 'Snapshot'); await started.promise
  store.getState().setAutoSave(false); tableEdit(store, 'Requested manual save')
  const saving = store.getState().flush(); gate.resolve(); await saving
  assert.equal(disk.writes.length, 2); assert.equal(store.getState().dirty, false)
  assert.equal(disk.read().views[1].document.data.cells.plot.beginning.text, 'Requested manual save')
})

test('disabling autosave also cancels a flow write still waiting in the shared write queue', async () => {
  const disk = backend(), gate = deferred()
  const store = createPersistentFlowStore('Queued', { delay: 5, transport: disk.transport })
  await store.getState().initialize()
  const blocker = withImageReferenceWrite(() => gate.promise)
  tableEdit(store, 'Queued draft'); await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(store.getState().saving, true)
  store.getState().setAutoSave(false); gate.resolve(); await blocker; await store.getState().waitForSave()
  assert.equal(disk.writes.length, 0); assert.equal(store.getState().dirty, true)
  await store.getState().flush(); assert.equal(disk.writes.length, 1)
})

test('corrupt or unreadable records fail closed without creating defaults on disk', async () => {
  let writes = 0
  const store = createPersistentFlowStore('A', { transport: async command => {
    if (command === 'load_flow_views') return { schemaVersion: 99, revision: 1, views: [] }
    writes++
  } })
  await assert.rejects(store.getState().initialize(), /Invalid/)
  store.getState().dispatch({ type: 'remove', id: 'graph' })
  await store.getState().flush()
  assert.equal(store.getState().status, 'error'); assert.equal(writes, 0)
})

test('rename and delete wait for pending saves and freeze edits during mutations', async () => {
  const disk = backend(), gate = deferred(), mutation = deferred()
  const calls = []
  const store = createPersistentFlowStore('Before', { delay: 60000, transport: async (command,args) => {
    if (command === 'save_flow_views') { calls.push(args.storyName); await gate.promise }
    return disk.transport(command,args)
  } })
  const detach = attachFlowStore(store)
  await store.getState().initialize(); tableEdit(store, 'Latest')
  const rename = withFlowStoryMutation('Before', async () => { calls.push('rename'); await mutation.promise }, { renameTo: 'After' })
  await tick(); assert.equal(store.getState().blocked, true)
  const before = store.getState().session; tableEdit(store, 'Ignored while blocked'); assert.equal(store.getState().session, before)
  assert.deepEqual(calls, ['Before']); gate.resolve(); await tick()
  assert.deepEqual(calls, ['Before', 'rename']); mutation.resolve(); await rename
  tableEdit(store, 'New name'); await flushFlowStory('After')
  assert.equal(calls.at(-1), 'After')
  let removed = false
  await withFlowStoryMutation('After', async () => { removed = true }, { remove: true })
  assert.equal(removed, true); detach(); await tick()
})

test('consented reload recovers from revision conflict without overwriting the other version', async () => {
  const disk = backend(), first = createPersistentFlowStore('A', { delay: 60000, transport: disk.transport }), second = createPersistentFlowStore('A', { delay: 60000, transport: disk.transport })
  await Promise.all([first.getState().initialize(), second.getState().initialize()])
  tableEdit(first, 'Other version'); await first.getState().flush()
  tableEdit(second, 'My draft'); await assert.rejects(second.getState().flush(), /stale/)
  assert.equal(second.getState().dirty, true)
  await second.getState().initialize({ discard: true })
  assert.equal(serializeFlowSession(second.getState().session)[1].document.data.cells.plot.beginning.text, 'Other version')
  assert.equal(disk.writes.length, 1)
})
