import { createStore } from 'zustand/vanilla'
import { validNavigation } from '../Tab_view/Tab_Story/workspaceTree.js'
import { duplicateName } from '../../store/duplicateName.js'
import { addFlowView, defaultFlowViews, removeFlowView, renameFlowView, reorderFlowViews, validFlowViews } from './flowViewState.js'
import { createFlowHistory } from './flowHistory.js'
import { createTabularData, emptyTabularData, validTabularData } from './Tabular/tabularState.js'

export const createFlowSession = () => ({ views: structuredClone(defaultFlowViews), histories: {}, navigation: [] })

export const materializeFlowSession = session => session.views.reduce((current, view) => ensureView(current, view), session)
const withoutTheme = ({ theme, ...data } = {}) => data
export function serializeFlowSession(session) {
  const current = materializeFlowSession(session)
  return current.views.map(view => {
    const present = current.histories[view.id].present
    const document = view.type === 'graph' ? { schemaVersion: 1,
      nodes: present.nodes.map(({ id, type, position, data }) => ({ id, type, position, data: withoutTheme(data) })),
      edges: present.edges.map(({ selected, data, ...edge }) => ({ ...edge, ...(data ? { data: withoutTheme(data) } : {}) })),
    } : { schemaVersion: 2, data: present }
    return { ...view, document }
  })
}
export function hydrateFlowSession(bundle) {
  if (bundle?.schemaVersion !== 1 || !Number.isSafeInteger(bundle.revision) || bundle.revision < 0 || !validFlowViews(bundle.views)) throw new Error('Invalid flow view catalog')
  const histories = {}
  const views = bundle.views.map(({ document, ...view }) => {
    if (view.type === 'tabular' ? document?.schemaVersion !== 2 || !validTabularData(document.data)
      : document?.schemaVersion !== 1 || !Array.isArray(document.nodes) || !Array.isArray(document.edges)) throw new Error('Invalid view document')
    histories[view.id] = createFlowHistory(view.type === 'graph' ? { nodes: document.nodes, edges: document.edges } : document.data)
    return view
  })
  const navigation = bundle.navigation ?? []
  if (!validNavigation(navigation)) throw new Error('Invalid workspace navigation')
  return { views, histories, navigation }
}

export const graphElements = session => session.views.filter(view => view.type === 'graph')
  .flatMap(view => session.histories[view.id]?.present.nodes ?? [])

function ensureView(session, view) {
  if (session.histories[view.id]) return session
  const history = createFlowHistory(view.type === 'graph' ? { nodes: [], edges: [] }
    : view.id === 'tabular' ? createTabularData(graphElements(session)) : structuredClone(emptyTabularData))
  return { ...session, histories: { ...session.histories, [view.id]: history } }
}

function copyGraph(graph) {
  const copy = structuredClone(graph)
  const ids = new Map(copy.nodes.map(node => [node.id, `graph-${node.type}-${crypto.randomUUID()}`]))
  return {
    nodes: copy.nodes.map(({ id, type, position, data }) => ({ id: ids.get(id), type, position, data })),
    edges: copy.edges.map(edge => ({ ...edge, selected: false, id: `edge-${crypto.randomUUID()}`,
      source: ids.get(edge.source), target: ids.get(edge.target) })),
  }
}

export function flowSessionReducer(session, action) {
  if (action.type === 'navigation') return validNavigation(action.nodes) && action.nodes !== session.navigation
    ? { ...session, navigation: action.nodes } : session
  if (action.type === 'create') {
    const views = addFlowView(session.views, action.view)
    return views === session.views ? session : ensureView({ ...session, views }, views.at(-1))
  }
  if (action.type === 'rename') {
    const views = renameFlowView(session.views, action.id, action.name)
    return views === session.views ? session : { ...session, views }
  }
  if (action.type === 'reorder') {
    const views = reorderFlowViews(session.views, action.id, action.overId)
    return views === session.views ? session : { ...session, views }
  }
  const view = session.views.find(view => view.id === action.id)
  if (!view) return session
  if (action.type === 'remove') {
    const histories = { ...session.histories }
    delete histories[view.id]
    return { ...session, views: removeFlowView(session.views, view.id), histories }
  }
  if (!['open', 'edit', 'duplicate'].includes(action.type)) return session
  const current = ensureView(session, view)
  const history = current.histories[view.id]
  if (action.type === 'open') return current
  if (action.type === 'duplicate') {
    const copy = { ...view, id: `${view.type}-${crypto.randomUUID()}`,
      name: duplicateName(view.name, session.views.filter(entry => entry.type === view.type).map(entry => entry.name), 100) }
    const copiedHistory = createFlowHistory(view.type === 'graph' ? copyGraph(history.present) : structuredClone(history.present))
    return { ...current, views: addFlowView(current.views, copy), histories: { ...current.histories, [copy.id]: copiedHistory } }
  }
  const next = action.update(history)
  return next === history ? current : { ...current, histories: { ...current.histories, [view.id]: next } }
}

// One store per mounted story tab. No persistence middleware or storage fallback.
export const createFlowSessionStore = () => createStore((set) => ({
  session: createFlowSession(),
  dispatch: action => {
    let next
    set(state => {
      next = flowSessionReducer(state.session, action)
      return next === state.session ? state : { session: next }
    })
    return next
  },
}))
