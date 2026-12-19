export const defaultFlowViews = [
  { id: 'graph', type: 'graph', name: 'GraphMap' },
  { id: 'tabular', type: 'tabular', name: 'Tabular' },
]

const normalizedName = name => name.trim().normalize('NFKC').toLocaleLowerCase()
export function flowViewNameError(views, name, type, exceptId) {
  if (!name.trim()) return 'required'
  if (name.trim().length > 100) return 'tooLong'
  if (views.some(view => view.id !== exceptId && view.type === type && normalizedName(view.name) === normalizedName(name))) return 'duplicate'
  return null
}

export function validFlowViews(views) {
  return Array.isArray(views) && new Set(views.map(view => view?.id)).size === views.length
    && views.every(view => view && ['graph', 'tabular'].includes(view.type)
      && typeof view.id === 'string' && (view.id === view.type || view.id.startsWith(`${view.type}-`))
      && typeof view.name === 'string' && !flowViewNameError(views, view.name, view.type, view.id))
}

export function addFlowView(views, { id, type, name }) {
  const next = [...views, { id, type, name: name.trim() }]
  return validFlowViews(next) ? next : views
}

export function renameFlowView(views, id, name) {
  if (!views.some(view => view.id === id)) return views
  const next = views.map(view => view.id === id ? { ...view, name: name.trim() } : view)
  return validFlowViews(next) ? next : views
}

export function removeFlowView(views, id) {
  return views.filter(view => view.id !== id)
}

export function reorderFlowViews(views, activeId, overId) {
  const from = views.findIndex(view => view.id === activeId)
  const to = views.findIndex(view => view.id === overId)
  if (from < 0 || to < 0 || from === to) return views
  const next = [...views]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}
