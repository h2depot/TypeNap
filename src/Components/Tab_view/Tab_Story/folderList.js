import { navigationName } from './workspaceTree.js'

const normalize = value => value.normalize('NFKC').toLocaleLowerCase()

// Sort siblings independently; search keeps the path to each matching resource.
export function folderListProjection({ nodes, flowViews, parentId = null, query = '', contentType = 'all', sortBy = 'order', ascending = true, expanded = {} }) {
  const needle = normalize(query.trim())
  const filtering = !!needle || contentType !== 'all'
  const children = new Map()
  for (const node of nodes) {
    if (!children.has(node.parentId)) children.set(node.parentId, [])
    children.get(node.parentId).push({ node, name: navigationName(node, flowViews) })
  }
  for (const entries of children.values()) {
    if (sortBy === 'title') entries.sort((a, b) => a.name.localeCompare(b.name))
    if (!ascending) entries.reverse()
  }
  let total = 0, matches = 0
  const visit = (id, depth) => (children.get(id) ?? []).flatMap(entry => {
    const { node, name } = entry
    total++
    const matched = (!needle || normalize(name).includes(needle))
      && (contentType === 'all' || (node.kind === 'content' && node.contentsInfo.content_type === contentType))
    if (matched) matches++
    const descendants = node.kind === 'folder' ? visit(node.id, depth + 1) : []
    if (filtering && !matched && !descendants.length) return []
    const isExpanded = node.kind === 'folder' && (expanded[node.id] ?? (filtering && descendants.length > 0))
    return [{ ...entry, depth, expanded: isExpanded, childCount: children.get(node.id)?.length ?? 0 },
      ...(isExpanded ? descendants : [])]
  })
  const rows = visit(parentId, 0)
  return { rows, total, matches }
}
