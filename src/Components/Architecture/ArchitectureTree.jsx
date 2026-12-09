import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DndContext, DragOverlay, KeyboardSensor, MeasuringStrategy, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import DropDownNode from './DropDownNode';
import TextNode from './TextNode';
import { useTNTheme } from '../TNDesignSystem/theme';
import { TREE_INDENT, flattenTree, moveTreeNode, projectTreePointerDrop, subtreeIds } from './treeOperations.js';
import styles from './ArchitectureTree.module.css';

function TreeNode({ node, depth, number, expanded, onExpandedChange, menuItems, disabled, theme, children }) {
    const { attributes, listeners, setNodeRef: setDragRef, setActivatorNodeRef, isDragging } = useDraggable({
        id: node.id, data: { node, depth }, disabled,
        attributes: { roleDescription: '移動可能なノード' },
    });
    const { setNodeRef: setDropRef } = useDroppable({ id: node.id, disabled: disabled || isDragging });
    const rowRef = useCallback(element => { setDragRef(element); setDropRef(element); }, [setDragRef, setDropRef]);
    const start = (event, listener) => {
        if (event.target.closest('[data-architecture-menu]')) return;
        listener?.(event);
    };
    const common = {
        name: node.name, theme, dragging: isDragging, rowRef,
        menuItems: menuItems?.(node) ?? [],
        rowProps: {
            'data-draggable': !disabled || undefined,
            onMouseDown: event => start(event, listeners?.onMouseDown),
            onTouchStart: event => start(event, listeners?.onTouchStart),
            onKeyDown: event => start(event, listeners?.onKeyDown),
        },
        contentProps: disabled ? {} : { ...attributes, ref: setActivatorNodeRef },
    };
    return Array.isArray(node.children)
        ? <DropDownNode {...common} grade={depth + 1} expanded={!isDragging && expanded[node.id] !== false}
            onExpandedChange={value => onExpandedChange(node.id, value)}>{children}</DropDownNode>
        : <TextNode {...common} number={number} />;
}

function TreeSurface({ id, treeRef, theme, activeId, suppressClickUntil, children }) {
    const { setNodeRef } = useDroppable({ id });
    const setTreeRef = useCallback(element => { treeRef.current = element; setNodeRef(element); }, [setNodeRef, treeRef]);
    return <div ref={setTreeRef} className={styles.tree} data-theme={theme} data-dragging={!!activeId}
        style={{ '--architecture-tree-indent': `${TREE_INDENT}px` }}
        onClickCapture={event => {
            if (Date.now() < suppressClickUntil.current) { event.preventDefault(); event.stopPropagation(); }
        }}>{children}</div>;
}

/** A controlled forest: text nodes are leaves; every group can contain either kind. */
export default function ArchitectureTree({ nodes, onNodesChange, expanded, onExpandedChange, menuItems, disabled = false, theme: themeOverride }) {
    const theme = useTNTheme(themeOverride);
    const [activeId, setActiveId] = useState(null);
    const [projection, setProjection] = useState(null);
    const treeRef = useRef(null);
    const suppressClickUntil = useRef(0);
    const rootId = useId();
    const allRows = useMemo(() => flattenTree(nodes, {}, true), [nodes]);
    const source = allRows.find(row => row.id === activeId);
    const visibleExpanded = useMemo(() => activeId ? { ...expanded, [activeId]: false } : expanded, [expanded, activeId]);
    const numbers = Object.fromEntries(allRows.filter(row => !Array.isArray(row.node.children))
        .map((row, index) => [row.id, String(index + 1).padStart(2, '0')]));
    const sensors = useSensors(
        useSensor(MouseSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
        useSensor(KeyboardSensor),
    );

    const detectDrop = useCallback(({ active, collisionRect, droppableRects, pointerCoordinates }) => {
        const bounds = treeRef.current?.getBoundingClientRect();
        const moving = allRows.find(row => row.id === active.id);
        const initial = active.rect.current.initial;
        if (!bounds || !moving || !initial || disabled) return [];
        const pointer = pointerCoordinates ?? { x: collisionRect.left + collisionRect.width / 2, y: collisionRect.top + collisionRect.height / 2 };
        if (pointer.x < bounds.left - 64 || pointer.x > bounds.right + 32 || pointer.y < bounds.top - 32 || pointer.y > bounds.bottom + 48) return [];
        const location = projectTreePointerDrop(nodes, visibleExpanded, active.id, {
            rects: droppableRects,
            y: pointer.y,
            horizontalOffset: collisionRect.left - initial.left,
            allowInside: !!pointerCoordinates,
        });
        if (!location) return [];
        const nextRect = droppableRects.get(location.beforeId);
        const previousRect = droppableRects.get(location.afterId);
        const top = nextRect ? nextRect.top - 8 : previousRect ? previousRect.bottom + 8 : bounds.top + 8;
        return [{ id: location.beforeId ?? location.afterId ?? rootId, data: { projection: { ...location, top: top - bounds.top } } }];
    }, [allRows, disabled, nodes, visibleExpanded, rootId]);

    const preview = event => setProjection(event.collisions?.[0]?.data?.projection ?? null);
    const clearDrag = useCallback(() => {
        setActiveId(null);
        setProjection(null);
        suppressClickUntil.current = Date.now() + 250;
    }, []);

    useEffect(() => {
        if (activeId && (disabled || !source)) clearDrag();
    }, [activeId, disabled, source, clearDrag]);

    // Open a collapsed destination without changing the moving subtree's saved state.
    useEffect(() => {
        const parentId = projection?.parentId;
        if (!activeId || !parentId || expanded[parentId] !== false || disabled) return;
        const timer = setTimeout(() => onExpandedChange(parentId, true), 700);
        return () => clearTimeout(timer);
    }, [activeId, disabled, projection?.parentId, expanded, onExpandedChange]);

    const renderNodes = (entries, depth = 0) => entries.map(node => <TreeNode key={node.id} node={node} depth={depth}
        number={numbers[node.id]} expanded={expanded} onExpandedChange={onExpandedChange}
        menuItems={menuItems} disabled={disabled} theme={theme}>
        {node.children?.length ? renderNodes(node.children, depth + 1) : null}
    </TreeNode>);
    const describeLocation = location => {
        if (!location) return '移動先の外です';
        const parentName = location.parentId ? allRows.find(row => row.id === location.parentId)?.node.name : '最上位';
        return `${parentName} · ${location.index + 1}番目`;
    };
    const destination = describeLocation(projection);

    return <DndContext sensors={sensors} collisionDetection={detectDrop}
        measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
        accessibility={{
            screenReaderInstructions: { draggable: 'スペースで移動開始。上下キーで順番、左右キーで階層を変更。スペースで確定、Escapeで取り消します。' },
            announcements: {
                onDragStart: ({ active }) => `${active.data.current?.node.name}の移動を開始しました。`,
                onDragMove: event => describeLocation(event.collisions?.[0]?.data?.projection),
                onDragOver: event => describeLocation(event.collisions?.[0]?.data?.projection),
                onDragEnd: ({ over }) => over ? '移動を確定しました。' : '移動を取り消しました。',
                onDragCancel: () => '移動を取り消しました。',
            },
        }}
        onDragStart={({ active }) => { suppressClickUntil.current = Infinity; setActiveId(active.id); }}
        onDragMove={preview} onDragOver={preview}
        onDragCancel={clearDrag}
        onDragEnd={event => {
            const location = event.collisions?.[0]?.data?.projection;
            if (!disabled && event.over && location) {
                onNodesChange(moveTreeNode(nodes, event.active.id, location));
                if (location.parentId) onExpandedChange(location.parentId, true);
            }
            clearDrag();
        }}>
        <TreeSurface id={rootId} treeRef={treeRef} theme={theme} activeId={activeId} suppressClickUntil={suppressClickUntil}>
            {nodes.length ? renderNodes(nodes) : <p className={styles.empty}>ノードを追加して、構成を作れます。</p>}
            {activeId && projection && <div className={styles.insertion} style={{ top: projection.top, left: projection.depth * TREE_INDENT + 16 }}>
                <span>{destination}</span>
            </div>}
        </TreeSurface>
        {typeof document !== 'undefined' && createPortal(<DragOverlay>
            {source && <div className={styles.preview} data-theme={theme}>
                <span aria-hidden="true">{Array.isArray(source.node.children) ? '▶' : numbers[source.id]}</span>
                <span className={styles.previewName}>{source.node.name}</span>
                {source.node.children?.length > 0 && <span className={styles.count}>配下{subtreeIds(source.node).size - 1}件</span>}
            </div>}
        </DragOverlay>, document.body)}
    </DndContext>;
}
