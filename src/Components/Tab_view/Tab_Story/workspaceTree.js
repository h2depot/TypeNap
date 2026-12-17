// Navigation owns placement only. Document UUIDs and view IDs own the data.
export const navigationName = (node, views) => node.kind === 'folder' ? node.name
  : node.kind === 'content' ? node.contentsInfo.name : views.find(view => view.id === node.viewId)?.name ?? node.viewId

export const resourceKey = node => node.kind === 'content' ? `content:${node.contentsInfo.access_id}`
  : node.kind === 'view' ? `view:${node.viewId}` : null

export function validNavigation(nodes) {
  if (!Array.isArray(nodes) || nodes.length > 10000) return false
  const byId = new Map(), resources = new Set()
  for (const node of nodes) {
    if (!node || typeof node.id !== 'string' || !node.id || node.id.length > 150 || byId.has(node.id)
      || !(node.parentId === null || typeof node.parentId === 'string')
      || (node.emoji !== undefined && (typeof node.emoji !== 'string' || node.emoji.length > 32))) return false
    if (node.kind === 'folder') {
      if (typeof node.name !== 'string' || !node.name.trim() || node.name.length > 100) return false
    } else if (node.kind === 'content') {
      const info = node.contentsInfo
      if (!info || typeof info.access_id !== 'string' || !info.access_id || typeof info.name !== 'string'
        || typeof info.story_name !== 'string' || !['txt', 'character', 'world', 'entity'].includes(info.content_type)) return false
    } else if (node.kind !== 'view' || typeof node.viewId !== 'string' || !node.viewId) return false
    const key = resourceKey(node)
    if (key && resources.has(key)) return false
    if (key) resources.add(key)
    byId.set(node.id, node)
  }
  for (const node of nodes) {
    const seen = new Set([node.id])
    let parent = node.parentId
    while (parent !== null) {
      const entry = byId.get(parent)
      if (!entry || entry.kind !== 'folder' || seen.has(parent) || seen.size > 64) return false
      seen.add(parent); parent = entry.parentId
    }
  }
  return true
}

export function reconcileNavigation(nodes, contents, views) {
  const resources = new Map([
    ...contents.map(info => [`content:${info.access_id}`, { kind: 'content', contentsInfo: info }]),
    ...views.map(view => [`view:${view.id}`, { kind: 'view', viewId: view.id }]),
  ])
  const next = nodes.filter(node => node.kind === 'folder' || resources.has(resourceKey(node)))
    .map(node => node.kind === 'folder' ? node : { ...node, ...resources.get(resourceKey(node)) })
  const present = new Set(next.map(resourceKey))
  for (const [key, value] of resources) if (!present.has(key)) next.push({ id: key, parentId: null, ...value })
  return JSON.stringify(next) === JSON.stringify(nodes) ? nodes : next
}

export function flattenNavigation(nodes, expanded = {}, parentId = null, depth = 0) {
  return nodes.filter(node => node.parentId === parentId).flatMap(node => [
    { ...node, depth }, ...(node.kind === 'folder' && expanded[node.id] !== false
      ? flattenNavigation(nodes, expanded, node.id, depth + 1) : []),
  ])
}

export function moveNavigation(nodes, id, parentId, beforeId = null) {
  const source = nodes.find(node => node.id === id)
  if (!source || id === beforeId) return nodes
  const next = nodes.filter(node => node.id !== id)
  const index = beforeId === null ? next.length : next.findIndex(node => node.id === beforeId && node.parentId === parentId)
  if (index < 0) return nodes
  next.splice(index, 0, { ...source, parentId })
  return validNavigation(next) ? next : nodes
}

// Removing a folder keeps its contents, at its original position in the parent.
export function dissolveFolder(nodes, id) {
  const folder = nodes.find(node => node.id === id && node.kind === 'folder')
  if (!folder) return nodes
  const children = nodes.filter(node => node.parentId === id).map(node => ({ ...node, parentId: folder.parentId }))
  return nodes.flatMap(node => node.id === id ? children : node.parentId === id ? [] : [node])
}
