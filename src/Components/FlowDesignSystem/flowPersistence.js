import { invoke } from '@tauri-apps/api/core'
import { createFlowSessionStore, createFlowSession, materializeFlowSession, serializeFlowSession, hydrateFlowSession } from './flowSession.js'
import { withImageReferenceWrite } from '../../store/imageReferenceWrites.js'

const stores = new Set()
const storyStores = new Map()
const mutations = new Map()
const detail = error => typeof error === 'string' ? error : error?.message ?? JSON.stringify(error)
const signatureOf = session => JSON.stringify([serializeFlowSession(session), session.navigation])
export function createPersistentFlowStore(storyName, { transport = invoke, delay = 250 } = {}) {
  const store = createFlowSessionStore()
  const dispatchMemory = store.getState().dispatch
  let generation = 0, savedGeneration = 0, serialized = '', timer, loading, running
  const clearTimer = () => { clearTimeout(timer); timer = undefined }
  const initialize = ({ discard = false } = {}) => {
    if (loading) return loading
    if ((store.getState().dirty && !discard) || running) return Promise.reject(new Error('Unsaved views must be saved before reloading'))
    clearTimer()
    store.setState({ status: 'loading', loadError: null })
    loading = transport('load_flow_views', { storyName: store.getState().storyName }).then(bundle => {
      const session = bundle === null ? materializeFlowSession(createFlowSession()) : hydrateFlowSession(bundle)
      serialized = signatureOf(session)
      generation = savedGeneration = 0
      store.setState({ session, revision: bundle?.revision ?? 0, status: 'ready', dirty: false, saveError: null })
    }).catch(error => {
      store.setState({ status: 'error', loadError: detail(error) })
      throw error
    }).finally(() => { loading = null })
    return loading
  }
  const flush = () => {
    clearTimer()
    if (running) return running
    running = (async () => {
      if (loading) await loading
      if (!store.getState().dirty) return
      store.setState({ saving: true, saveError: null })
      while (store.getState().dirty) {
        await withImageReferenceWrite(async () => {
          const state = store.getState(), snapshotGeneration = generation
          const result = await transport('save_flow_views', { storyName: state.storyName, expectedRevision: state.revision, views: serializeFlowSession(state.session), navigation: state.session.navigation })
          if (!Number.isSafeInteger(result?.revision) || result.revision <= state.revision) throw new Error('Invalid saved view revision')
          savedGeneration = snapshotGeneration
          store.setState({ revision: result.revision, dirty: generation !== savedGeneration, saveWarning: result.warning ?? null })
        })
      }
    })().catch(error => {
      store.setState({ saveError: detail(error) })
      throw error
    }).finally(() => { clearTimer(); running = null; store.setState({ saving: false }) })
    return running
  }
  store.setState({ storyName, status: 'loading', revision: 0, dirty: false, saving: false, blocked: false,
    loadError: null, saveError: null, saveWarning: null, initialize, flush,
    dispatch: action => {
      const state = store.getState()
      if (state.status !== 'ready' || state.blocked) return state.session
      const next = dispatchMemory(action)
      const signature = signatureOf(next)
      if (signature !== serialized) {
        serialized = signature; generation++
        store.setState({ dirty: true, saveError: null })
        clearTimer(); timer = setTimeout(() => { void flush().catch(() => {}) }, delay)
      }
      return next
    },
  })
  return store
}

export function attachFlowStore(store) {
  stores.add(store); store.mounts = (store.mounts ?? 0) + 1
  return () => {
    store.mounts--
    queueMicrotask(() => {
      if (!store.mounts) void store.getState().flush().then(() => { if (!store.mounts) {
        stores.delete(store)
        if (storyStores.get(store.getState().storyName) === store) storyStores.delete(store.getState().storyName)
      } }).catch(() => {})
    })
  }
}
export function getFlowStoryStore(story) {
  if (!storyStores.has(story)) storyStores.set(story, createPersistentFlowStore(story))
  return storyStores.get(story)
}
export const flushFlowStory = story => Promise.all([...stores].filter(store => store.getState().storyName === story).map(store => store.getState().flush()))
export const flushAllFlowViews = () => Promise.all([...stores].map(store => store.getState().flush()))
export const pendingFlowViews = () => [...stores].filter(store => store.getState().dirty || store.getState().saving).map(store => store.getState().storyName)

// Stop new edits before flushing, so rename/delete/copy cannot race a late save.
export function withFlowStoryMutation(story, task, options = {}) {
  const pending = (mutations.get(story) ?? Promise.resolve()).catch(() => {}).then(() => mutateStory(story, task, options))
  mutations.set(story, pending)
  pending.finally(() => { if (mutations.get(story) === pending) mutations.delete(story) }).catch(() => {})
  return pending
}
async function mutateStory(story, task, { renameTo, remove = false }) {
  const active = [...stores].filter(store => store.getState().storyName === story)
  active.forEach(store => store.setState({ blocked: true }))
  try {
    await Promise.all(active.map(store => store.getState().flush()))
    const result = await task()
    if (renameTo) active.forEach(store => {
      if (storyStores.get(story) === store) { storyStores.delete(story); storyStores.set(renameTo, store) }
      store.setState({ storyName: renameTo })
    })
    if (remove) active.forEach(store => { stores.delete(store); if (storyStores.get(story) === store) storyStores.delete(story) })
    return result
  } finally { active.forEach(store => store.setState({ blocked: false })) }
}
