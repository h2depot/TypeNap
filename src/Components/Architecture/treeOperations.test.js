import test from 'node:test';
import assert from 'node:assert/strict';
import { flattenTree, moveTreeNode, projectTreeDrop, projectTreePointerDrop } from './treeOperations.js';

const tree = [
    { id: 'a', name: 'A', children: [{ id: 'a1' }, { id: 'a2' }] },
    { id: 'b', name: 'B', children: [{ id: 'b1' }] },
    { id: 'empty', children: [] },
];
const ids = nodes => nodes.map(node => node.id);

const story = [{ id: 'part', children: [
    { id: 'chapter-1', children: [{ id: 'text-1' }, { id: 'text-2' }] },
    { id: 'chapter-2', children: [{ id: 'text-3' }] },
] }];

test('outdents to chapter level from a gap inside an expanded chapter', () => {
    const projected = projectTreeDrop(story, {}, 'text-3', 3, -40);
    assert.deepEqual([projected.parentId, projected.depth, projected.index], ['part', 1, 1]);
    assert.equal(projected.beforeId, 'chapter-2');
});

test('outdents to the top level without splitting the expanded part', () => {
    const projected = projectTreeDrop(story, {}, 'text-3', 3, -80);
    assert.deepEqual([projected.parentId, projected.depth, projected.index], [null, 0, 1]);
    assert.equal(projected.beforeId, null);
});

function headerRects(nodes, expanded = {}) {
    let top = 0;
    return new Map(flattenTree(nodes, expanded).map(row => {
        const rect = { top, height: Array.isArray(row.node.children) ? 58 : 52 };
        top += rect.height + 16;
        return [row.id, rect];
    }));
}

test('dropping on the first chapter or part header enters that exact group', () => {
    const rects = headerRects(story);
    for (const parentId of ['chapter-1', 'part']) {
        const rect = rects.get(parentId);
        const projected = projectTreePointerDrop(story, {}, 'text-3', {
            rects, y: rect.top + rect.height / 2, horizontalOffset: 0,
        });
        assert.equal(projected.parentId, parentId);
        assert.equal(projected.index, 0);
        const moved = flattenTree(moveTreeNode(story, 'text-3', projected), {}, true);
        assert.equal(moved.find(row => row.id === 'text-3').parentId, parentId);
    }
});

test('leftward movement over a chapter still outdents instead of entering the header', () => {
    const rects = headerRects(story);
    const rect = rects.get('chapter-1');
    const projected = projectTreePointerDrop(story, {}, 'text-3', {
        rects, y: rect.top + rect.height / 2, horizontalOffset: -40,
    });
    assert.deepEqual([projected.parentId, projected.depth, projected.beforeId], ['part', 1, 'chapter-2']);
});

test('the top of a chapter retains insertion before the chapter', () => {
    const rects = headerRects(story);
    const rect = rects.get('chapter-1');
    const projected = projectTreePointerDrop(story, {}, 'text-3', {
        rects, y: rect.top + rect.height * 0.1, horizontalOffset: 0,
    });
    assert.deepEqual([projected.parentId, projected.index, projected.beforeId], ['part', 0, 'chapter-1']);
});

test('header hits accept closed and empty groups without losing their existing children', () => {
    const expanded = { b: false };
    const rects = headerRects(tree, expanded);
    for (const [parentId, index] of [['b', 1], ['empty', 0]]) {
        const rect = rects.get(parentId);
        const projected = projectTreePointerDrop(tree, expanded, 'a1', {
            rects, y: rect.top + rect.height / 2, horizontalOffset: 0,
        });
        assert.deepEqual([projected.parentId, projected.index], [parentId, index]);
    }
});

test('header detection excludes a moving group and all of its descendants', () => {
    const rects = headerRects(story);
    for (const id of ['chapter-1', 'text-1', 'text-2']) {
        const rect = rects.get(id);
        const projected = projectTreePointerDrop(story, {}, 'chapter-1', {
            rects, y: rect.top + rect.height / 2, horizontalOffset: 40,
        });
        assert.ok(!['chapter-1', 'text-1', 'text-2'].includes(projected.parentId));
    }
});

test('reorders siblings using indices after source removal without mutating the input', () => {
    const moved = moveTreeNode(tree, 'a1', { parentId: 'a', index: 1 });
    assert.deepEqual(ids(moved[0].children), ['a2', 'a1']);
    assert.deepEqual(ids(tree[0].children), ['a1', 'a2']);
});

test('moves a whole group into another group and back to the root', () => {
    const nested = moveTreeNode(tree, 'a', { parentId: 'b', index: 1 });
    assert.deepEqual(ids(nested), ['b', 'empty']);
    assert.deepEqual(ids(nested[0].children), ['b1', 'a']);
    assert.deepEqual(ids(nested[0].children[1].children), ['a1', 'a2']);
    assert.deepEqual(ids(moveTreeNode(nested, 'a', { parentId: null, index: 0 })), ['a', 'b', 'empty']);
});

test('rejects self parenting, descendant parenting and children under a text node', () => {
    for (const parentId of ['a', 'a1', 'missing']) {
        assert.equal(moveTreeNode(tree, 'a', { parentId, index: 0 }), tree);
    }
    assert.equal(moveTreeNode(tree, 'a2', { parentId: 'b1', index: 0 }), tree);
});

test('can move text to the root and place nodes into an empty group', () => {
    const moved = moveTreeNode(tree, 'a1', { parentId: null, index: 1 });
    assert.deepEqual(ids(moved), ['a', 'a1', 'b', 'empty']);
    assert.deepEqual(ids(moveTreeNode(tree, 'a1', { parentId: 'empty', index: 0 })[2].children), ['a1']);
});

test('projection uses horizontal travel to choose nesting at the end of a tree', () => {
    const shallow = projectTreeDrop(tree, {}, 'a1', 99, -40);
    assert.deepEqual([shallow.parentId, shallow.index, shallow.depth], [null, 3, 0]);
    const nested = projectTreeDrop(tree, {}, 'a1', 99, 40);
    assert.deepEqual([nested.parentId, nested.index, nested.depth], ['empty', 0, 1]);
});

test('projection cannot split the next group from its children or parent under text', () => {
    const projected = projectTreeDrop(tree, {}, 'a1', 3, 400);
    assert.equal(projected.parentId, 'b');
    assert.equal(projected.depth, 1);
    const afterText = projectTreeDrop(tree, {}, 'a1', 2, 400);
    assert.equal(afterText.parentId, 'a');
    assert.equal(afterText.depth, 1);
});

test('collapsed groups accept a node after their existing hidden children', () => {
    const projected = projectTreeDrop(tree, { b: false }, 'a1', 3, 0);
    assert.deepEqual([projected.parentId, projected.index], ['b', 1]);
    const moved = moveTreeNode(tree, 'a1', projected);
    assert.deepEqual(ids(moved[1].children), ['b1', 'a1']);
});

test('projection excludes the entire moving subtree and supports a sole root', () => {
    const projected = projectTreeDrop(tree, {}, 'a', 1, 40);
    assert.equal(projected.parentId, 'b');
    const only = projectTreeDrop([tree[0]], {}, 'a', 10, 400);
    assert.deepEqual([only.parentId, only.index, only.depth], [null, 0, 0]);
    assert.deepEqual(ids(flattenTree([tree[0]], { a: false })), ['a']);
});

test('every projected gap and depth preserves all nodes and produces the promised parent and index', () => {
    const nested = [{ id: 'root', children: [
        { id: 'group', children: [{ id: 'nested', children: [{ id: 'leaf' }] }, { id: 'sibling' }] },
        { id: 'other', children: [{ id: 'other-leaf' }] },
    ] }, { id: 'root-leaf' }];
    const original = flattenTree(nested, {}, true);
    const originalIds = ids(original).sort();
    for (const expanded of [{}, { group: false }, { nested: false, other: false }]) {
        const visible = flattenTree(nested, expanded);
        for (const source of visible) {
            for (let slot = 0; slot <= visible.length; slot++) {
                for (const horizontal of [-400, -40, 0, 40, 400]) {
                    const projected = projectTreeDrop(nested, expanded, source.id, slot, horizontal);
                    assert.ok(projected);
                    const moved = flattenTree(moveTreeNode(nested, source.id, projected), {}, true);
                    assert.deepEqual(ids(moved).sort(), originalIds);
                    const result = moved.find(row => row.id === source.id);
                    assert.equal(result.parentId, projected.parentId);
                    assert.equal(result.depth, projected.depth);
                    assert.equal(result.index, projected.index);
                    assert.equal(result.node, source.node);
                }
            }
        }
    }
    assert.deepEqual(flattenTree(nested, {}, true), original);
});
