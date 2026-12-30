import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DndContext, MouseSensor, TouchSensor, KeyboardSensor, closestCenter, pointerWithin, useSensor, useSensors, useDroppable } from '@dnd-kit/core'
import { SortableContext, useSortable, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { motion } from 'framer-motion'
import { RightGraterThan, Plus, EllipsisVertical, Search, Page, Architecture } from '../../../assets/IconList'
import { TN_Menu, TN_BookCard_Preview } from '../../TNDesignSystem'
import { flattenNavigation, moveNavigation, resourceKey } from './workspaceTree.js'
import styles from './workspaceTree.module.css'
import ResizableStoryNavigation from './ResizableStoryNavigation.jsx'
import TN_DropdownMenu from '../../TNDesignSystem/TN_DropdownMenu.jsx'

import { ResourceIcon, navigationName } from './storyResources.jsx'

function TreeRow({ node, views, selected, expanded, onToggle, onOpen, onMenu, disabled, flowPreparation }) {
  const { t } = useTranslation()
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, isOver } = useSortable({ id: node.id, disabled })
  const suppressClickUntil = useRef(0)
  if (isDragging) suppressClickUntil.current = Date.now() + 350
  const name = navigationName(node, views)
  const ActionMenu = node.kind === 'folder' ? TN_DropdownMenu : TN_Menu
  return <div ref={setNodeRef} role="treeitem" aria-level={node.depth + 1}
    aria-expanded={node.kind === 'folder' ? expanded : undefined} aria-selected={selected}
    data-node-id={node.id} data-selected={selected} data-over={isOver} data-dragging={isDragging}
    className={styles.row} style={{ paddingLeft: 6 + node.depth * 18, transform: CSS.Transform.toString(transform), transition }}>
    {node.kind === 'folder' ? <button type="button" className={styles.chevron} aria-label={t(expanded ? 'workspaceTree.collapse' : 'workspaceTree.expand', { name })}
      onClick={() => onToggle(node.id)}><RightGraterThan size={13} style={{ transform: expanded ? 'rotate(90deg)' : undefined }} /></button>
      : <span className={styles.chevronSpace} />}
    <motion.button type="button" {...attributes} {...listeners} role="button" aria-label={name}
      {...(node.kind === 'view' && flowPreparation)}
      className={styles.open}
      onPointerDownCapture={() => { suppressClickUntil.current = 0 }}
      onKeyDownCapture={event => { if (!isDragging && [' ', 'Enter'].includes(event.key)) suppressClickUntil.current = 0 }}
      onClick={() => { if (Date.now() < suppressClickUntil.current) { suppressClickUntil.current = 0; return } onOpen(node) }}>
      <ResourceIcon node={node} views={views} expanded={expanded} /><span className={styles.name} title={name}>{name}</span>
    </motion.button>
    <ActionMenu size="small" trigger={<button type="button" className={styles.more} aria-label={t('workspaceTree.actions', { name })}><EllipsisVertical size={16} /></button>}
      items={onMenu(node)} />
  </div>
}

function RootDrop({ children, label }) {
  const { setNodeRef, isOver } = useDroppable({ id: '__root__' })
  return <div className={styles.treeRoot}>
    {children}<div ref={setNodeRef} className={styles.rootDrop} data-over={isOver}>{label}</div>
  </div>
}

export default function TabStoryNav({ story_name, workspace, view, nodes, flowViews, onNavigation, onOverview, onRoot,
  onOpenResource, onAddView, actions, flowPreparation, disabled = false }) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState({})
  const [query, setQuery] = useState('')
  const [activeId, setActiveId] = useState(null)
  const [overId, setOverId] = useState(null)
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 280, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))
  const normalize = value => value.normalize('NFKC').toLocaleLowerCase()
  const rows = useMemo(() => query.trim() ? flattenNavigation(nodes).filter(node => normalize(navigationName(node, flowViews)).includes(normalize(query.trim())))
    : flattenNavigation(nodes, activeId ? { ...expanded, [activeId]: false } : expanded), [nodes, expanded, query, flowViews, activeId])
  const selectedNode = nodes.find(node => resourceKey(node) === view || `folder:${node.id}` === view)
  const parentId = selectedNode?.kind === 'folder' ? selectedNode.id : selectedNode?.parentId ?? null
  const change = next => { if (!disabled) onNavigation(next) }
  const { addFolder, addContentItem, menu } = actions
  const open = node => { if (node.kind === 'folder') setExpanded(state => ({ ...state, [node.id]: true })); onOpenResource(node) }
  useEffect(() => {
    if (selectedNode?.parentId) setExpanded(state => ({ ...state, [selectedNode.parentId]: true }))
  }, [selectedNode?.id, selectedNode?.parentId])
  return <ResizableStoryNavigation key={story_name} storyName={story_name}>{collapsed => <>
    <div className={styles.header}>
      {!collapsed && <div className={styles.storyPreview}>
        <TN_BookCard_Preview title={story_name} coverColor={workspace.cover} textColor={workspace.coverTextColor}
          tooltip={t('story.overview.title')} compact showTitle onClick={onOverview} />
      </div>}
      {collapsed && <button type="button" className={styles.tool} aria-label={t('story.overview.title')}
        title={t('story.overview.title')} onClick={onOverview}><Page size={17} /></button>}
    </div>
    {!collapsed && <div className={styles.storyDetails}>
      <span>{t('story.summary.totalCharacters', { count: workspace.charCnt ?? 0 })}</span>
      <span>{t('story.summary.lastUpdated', { date: workspace.lastUpdate ? new Date(workspace.lastUpdate * 1000).toLocaleString() : '---' })}</span>
    </div>}
    {collapsed && <button type="button" className={styles.rootShortcut} aria-label={t('workspaceTree.title')}
      aria-current={view === 'root' ? 'page' : undefined} title={t('workspaceTree.title')} onClick={onRoot}>
      <Architecture size={17} aria-hidden="true" />
    </button>}
    {!collapsed && <>
      <label className={styles.search}><Search size={15} /><input aria-label={t('workspaceTree.search')} placeholder={t('workspaceTree.search')} value={query} onChange={event => setQuery(event.target.value)} /></label>
      <div className={styles.section}><button type="button" className={styles.sectionTitle} aria-label={t('workspaceTree.title')}
        aria-current={view === 'root' ? 'page' : undefined} title={t('workspaceTree.root')} onClick={onRoot}>
        <Architecture size={14} aria-hidden="true" />{t('workspaceTree.title')}
      </button><TN_DropdownMenu size="small" trigger={<button type="button" className={styles.tool} disabled={disabled} aria-label={t('workspaceTree.add')}><Plus size={16} /></button>}
        items={[
          { label: t('workspaceTree.addFolder'), onClick: () => addFolder(parentId) },
          addContentItem(parentId),
          { label: t('story.views.addGraph'), onClick: () => onAddView('graph', parentId) },
          { label: t('story.views.addTabular'), onClick: () => onAddView('tabular', parentId) },
        ]} /></div>
      <DndContext sensors={sensors} collisionDetection={args => args.pointerCoordinates ? pointerWithin(args) : closestCenter(args)}
        onDragStart={({ active }) => { setActiveId(active.id); setOverId(null) }}
        onDragOver={({ over }) => setOverId(over?.id ?? null)}
        onDragCancel={() => { setActiveId(null); setOverId(null) }}
        onDragEnd={({ active, over, delta, activatorEvent }) => {
          setActiveId(null); setOverId(null)
          if (!over || active.id === over.id) return
          const target = nodes.find(node => node.id === over.id)
          const y = (activatorEvent.clientY ?? active.rect.current.initial?.top ?? 0) + delta.y
          const inside = target?.kind === 'folder' && delta.x >= -18 && y >= over.rect.top + over.rect.height * .25 && y <= over.rect.top + over.rect.height * .75
          const parent = over.id === '__root__' ? null : inside ? target.id : target?.parentId ?? null
          const siblings = nodes.filter(node => node.parentId === parent && node.id !== active.id)
          const after = y > over.rect.top + over.rect.height / 2
          const before = !target || inside ? null : after ? siblings[siblings.findIndex(node => node.id === target.id) + 1]?.id ?? null : target.id
          const next = moveNavigation(nodes, active.id, parent, before)
          change(next); if (parent) setExpanded(state => ({ ...state, [parent]: true }))
        }}>
        <div className={styles.tree} role="tree" aria-label={t('workspaceTree.title')} data-dragging={!!activeId}>
          <RootDrop label={t('workspaceTree.rootDrop')}>
            <SortableContext items={rows.map(node => node.id)} strategy={verticalListSortingStrategy}>
              {rows.map(node => <TreeRow key={node.id} node={node} views={flowViews} selected={selectedNode?.id === node.id}
                expanded={expanded[node.id] !== false} onToggle={id => setExpanded(state => ({ ...state, [id]: state[id] === false }))}
                onOpen={open} onMenu={menu} flowPreparation={activeId ? undefined : flowPreparation}
                disabled={disabled || !!query.trim()} />)}
            </SortableContext>
            {!rows.length && <p className={styles.empty}>{t(query ? 'workspaceTree.noResults' : 'workspaceTree.empty')}</p>}
          </RootDrop>
        </div>
        <span className={styles.dragStatus} role="status">{activeId && overId ? t('workspaceTree.dropTarget', { name: overId === '__root__' ? t('workspaceTree.root') : navigationName(nodes.find(n => n.id === overId) ?? {}, flowViews) }) : ''}</span>
      </DndContext>
    </>}
  </>}</ResizableStoryNavigation>
}
