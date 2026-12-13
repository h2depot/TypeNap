import test from 'node:test'
import assert from 'node:assert/strict'
import { validNavigation, reconcileNavigation, moveNavigation, dissolveFolder, flattenNavigation } from './workspaceTree.js'
const folder = (id, parentId = null) => ({ id, parentId, kind: 'folder', name: id, emoji: '📁' })
const info = { access_id: 'document', story_name: 'Story', name: 'Draft', content_type: 'txt' }

test('moving folders rejects cycles and supports reparenting and sibling ordering', () => {
  const nodes = [folder('a'), folder('b', 'a'), folder('c')]
  assert.equal(moveNavigation(nodes, 'a', 'b'), nodes)
  assert.equal(moveNavigation(nodes, 'b', 'missing'), nodes)
  const moved = moveNavigation(nodes, 'b', null, 'a')
  assert.deepEqual(flattenNavigation(moved).map(n => n.id), ['b', 'a', 'c'])
  assert.equal(validNavigation(moved), true)
})
test('catalog reconciliation preserves placement and icons while refreshing identity metadata', () => {
  let nodes = reconcileNavigation([folder('a')], [info], [{ id: 'graph' }])
  nodes = moveNavigation(nodes, 'content:document', 'a')
  const updated = reconcileNavigation(nodes, [{ ...info, name: 'Renamed', story_name: 'Renamed story' }], [{ id: 'graph' }])
  assert.equal(updated.find(n => n.kind === 'content').parentId, 'a')
  assert.equal(updated.find(n => n.kind === 'content').contentsInfo.name, 'Renamed')
  assert.equal(reconcileNavigation(updated, [{ ...info, name: 'Renamed', story_name: 'Renamed story' }], [{ id: 'graph' }]), updated)
  assert.equal(reconcileNavigation(updated, [], []).length, 1)
})
test('removing a folder preserves nested files and rejects duplicate references', () => {
  const nodes = [folder('a'), folder('b', 'a'), { id: 'd', parentId: 'b', kind: 'content', contentsInfo: info }]
  const next = dissolveFolder(nodes, 'a')
  assert.equal(next.find(n => n.id === 'b').parentId, null)
  assert.equal(next.find(n => n.id === 'd').parentId, 'b')
  assert.equal(validNavigation([...next, { ...next[1], id: 'duplicate' }]), false)
})
