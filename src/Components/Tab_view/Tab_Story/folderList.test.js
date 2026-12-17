import test from 'node:test'
import assert from 'node:assert/strict'
import { folderListProjection } from './folderList.js'
import { flattenNavigation, moveNavigation } from './workspaceTree.js'

const nodes = [
  { id: 'chapter', kind: 'folder', name: 'Chapter', parentId: null },
  { id: 'notes', kind: 'folder', name: 'Notes', parentId: 'chapter' },
  { id: 'draft', kind: 'content', parentId: 'notes', contentsInfo: { name: 'Ｄｒａｆｔ', access_id: 'draft', story_name: 'Story', content_type: 'txt' } },
  { id: 'view', kind: 'view', parentId: 'chapter', viewId: 'graph' },
  { id: 'empty', kind: 'folder', name: 'Empty', parentId: null },
]
const project = options => folderListProjection({ nodes, flowViews: [{ id: 'graph', name: 'Outline' }], ...options })

test('nested expansion keeps descendants under their parent while sorting each level', () => {
  assert.deepEqual(project().rows.map(row => row.node.id), ['chapter', 'empty'])
  const result = project({ sortBy: 'title', expanded: { chapter: true, notes: true }, ascending: false })
  assert.deepEqual(result.rows.map(row => [row.node.id, row.depth]), [
    ['empty', 0], ['chapter', 0], ['view', 1], ['notes', 1], ['draft', 2],
  ])
  assert.equal(result.rows.find(row => row.node.id === 'chapter').childCount, 2)
  assert.deepEqual(project({ expanded: { notes: true } }).rows.map(row => row.node.id), ['chapter', 'empty'])
})

test('default order follows Architecture at every level and reflects manual reordering', () => {
  const customOrder = [nodes[4], nodes[0], nodes[3], nodes[1], nodes[2]]
  const expanded = { empty: true, chapter: true, notes: true }
  const assertArchitectureOrder = navigation => {
    const result = project({ nodes: navigation, expanded })
    assert.deepEqual(result.rows.map(row => row.node.id), flattenNavigation(navigation, expanded).map(node => node.id))
  }
  assertArchitectureOrder(customOrder)
  const reordered = moveNavigation(customOrder, 'notes', 'chapter', 'view')
  assertArchitectureOrder(reordered)
  assert.deepEqual(project({ nodes: reordered, parentId: 'chapter', expanded }).rows.map(row => row.node.id), ['notes', 'draft', 'view'])
  assert.deepEqual(project({ nodes: customOrder, query: 'e' }).rows.map(row => row.node.id), ['empty', 'chapter', 'view', 'notes'])
})

test('search finds normalized descendant names and retains only their ancestor path', () => {
  const result = project({ query: ' draft ' })
  assert.deepEqual(result.rows.map(row => row.node.id), ['chapter', 'notes', 'draft'])
  assert.equal(result.matches, 1)
  assert.equal(result.total, 5)
  assert.deepEqual(project({ query: 'outline' }).rows.map(row => row.node.id), ['chapter', 'view'])
  assert.equal(project({ query: 'missing' }).rows.length, 0)
  assert.deepEqual(project({ query: 'draft', expanded: { chapter: false } }).rows.map(row => row.node.id), ['chapter'])
})

test('folder scope excludes outside matches and preserves manual sibling order', () => {
  const result = project({ parentId: 'chapter', sortBy: 'order', expanded: { notes: true } })
  assert.deepEqual(result.rows.map(row => row.node.id), ['notes', 'draft', 'view'])
  assert.equal(result.total, 3)
  assert.equal(project({ parentId: 'notes', query: 'empty' }).matches, 0)
  assert.equal(project({ expanded: { empty: true } }).rows.find(row => row.node.id === 'empty').childCount, 0)
})

test('type filters find nested documents, retain their path, and exclude views and unrelated folders', () => {
  const result = project({ contentType: 'txt' })
  assert.deepEqual(result.rows.map(row => row.node.id), ['chapter', 'notes', 'draft'])
  assert.equal(result.matches, 1)
  assert.equal(result.total, 5)
  assert.equal(project({ contentType: 'world' }).rows.length, 0)
  assert.equal(project({ contentType: 'txt', query: 'outline' }).matches, 0)
  assert.deepEqual(project({ contentType: 'txt', query: 'draft' }).rows.map(row => row.node.id), ['chapter', 'notes', 'draft'])
  assert.equal(project({ contentType: 'txt', parentId: 'empty' }).matches, 0)
  assert.deepEqual(project().rows.map(row => row.node.id), ['chapter', 'empty'])
})
