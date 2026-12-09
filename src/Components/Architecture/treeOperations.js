// Shared by the tree projection and its insertion marker.
export const TREE_INDENT = 40;

export function flattenTree(nodes, expanded = {}, includeCollapsed = false, depth = 0, parentId = null) {
    return nodes.flatMap((node, index) => [
        { id: node.id, node, depth, parentId, index },
        ...(Array.isArray(node.children) && (includeCollapsed || expanded[node.id] !== false)
            ? flattenTree(node.children, expanded, includeCollapsed, depth + 1, node.id) : []),
    ]);
}

export function subtreeIds(node) {
    return new Set([node.id, ...(node.children ?? []).flatMap(child => [...subtreeIds(child)])]);
}

export function updateTree(nodes, id, update) {
    return nodes.flatMap(node => {
        const next = node.id === id ? update(node)
            : Array.isArray(node.children) ? { ...node, children: updateTree(node.children, id, update) } : node;
        return next ? [next] : [];
    });
}

/** index refers to the destination siblings after removing the moving subtree. */
export function moveTreeNode(nodes, id, { parentId, index }) {
    const rows = flattenTree(nodes, {}, true);
    const source = rows.find(row => row.id === id)?.node;
    const parent = rows.find(row => row.id === parentId)?.node;
    if (!source || !Number.isInteger(index) || index < 0
        || (parentId !== null && (!Array.isArray(parent?.children) || subtreeIds(source).has(parentId)))) return nodes;
    const remaining = updateTree(nodes, id, () => null);
    const insert = siblings => [...siblings.slice(0, index), source, ...siblings.slice(index)];
    return parentId === null ? insert(remaining)
        : updateTree(remaining, parentId, node => ({ ...node, children: insert(node.children) }));
}

/** Project a visible gap onto a valid parent, keeping each subtree contiguous. */
export function projectTreeDrop(nodes, expanded, activeId, overIndex, horizontalOffset) {
    const allRows = flattenTree(nodes, {}, true);
    const source = allRows.find(row => row.id === activeId);
    if (!source) return null;
    const excluded = subtreeIds(source.node);
    const rows = flattenTree(nodes, expanded).filter(row => !excluded.has(row.id));
    let slot = Math.max(0, Math.min(rows.length, overIndex));
    const previous = rows[slot - 1];
    const maximum = previous ? previous.depth + (Array.isArray(previous.node.children) ? 1 : 0) : 0;
    const desired = source.depth + Math.round(horizontalOffset / TREE_INDENT);
    const depth = Math.max(0, Math.min(maximum, desired));
    // Outdenting within an expanded subtree means inserting after that subtree,
    // rather than forcing the user back down to the next child's depth.
    while (slot < rows.length && rows[slot].depth > depth) slot++;
    const parent = depth === 0 ? null
        : rows.slice(0, slot).findLast(row => row.depth === depth - 1 && Array.isArray(row.node.children));
    if (depth > 0 && !parent) return null;
    const parentId = parent?.id ?? null;
    const index = parent && expanded[parentId] === false ? parent.node.children.length
        : rows.slice(0, slot).filter(row => row.parentId === parentId).length;
    return { parentId, index, depth, beforeId: rows[slot]?.id ?? null, afterId: rows[slot - 1]?.id ?? null };
}

/** Resolve header hits as well as gaps; leftward travel keeps outdenting priority. */
export function projectTreePointerDrop(nodes, expanded, activeId, { rects, y, horizontalOffset, allowInside = true }) {
    const source = flattenTree(nodes, {}, true).find(row => row.id === activeId);
    if (!source) return null;
    const excluded = subtreeIds(source.node);
    const rows = flattenTree(nodes, expanded).filter(row => !excluded.has(row.id));
    if (allowInside && horizontalOffset > -TREE_INDENT / 2) {
        const targetIndex = rows.findIndex(row => {
            const rect = rects.get(row.id);
            return Array.isArray(row.node.children) && rect
                && y >= rect.top + rect.height * 0.25 && y <= rect.top + rect.height * 0.75;
        });
        if (targetIndex >= 0) {
            const target = rows[targetIndex];
            return projectTreeDrop(nodes, expanded, activeId, targetIndex + 1, (target.depth + 1 - source.depth) * TREE_INDENT);
        }
    }
    const slot = rows.findIndex(row => {
        const rect = rects.get(row.id);
        return rect && y < rect.top + rect.height / 2;
    });
    return projectTreeDrop(nodes, expanded, activeId, slot < 0 ? rows.length : slot, horizontalOffset);
}
