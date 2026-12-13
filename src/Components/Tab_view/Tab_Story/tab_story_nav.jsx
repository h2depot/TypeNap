import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DndContext, MouseSensor, TouchSensor, KeyboardSensor, closestCenter, pointerWithin, useSensor, useSensors, useDroppable } from '@dnd-kit/core'
import { SortableContext, useSortable, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { motion } from 'framer-motion'
import { RightGraterThan, Plus, EllipsisVertical, PanelClose, PanelOpen, Search, Page, User, Map, Entity, NodeGraph, Tabular, ContentsView, OpenFolder, Folder, Architecture } from '../../../assets/IconList'
import { TN_Menu, TN_Dialog, TN_Button, TN_TextField, TN_BookCard_Preview } from '../../TNDesignSystem'
import NotoEmoji from '../../Emoji/NotoEmoji.jsx'
import { flattenNavigation, moveNavigation, dissolveFolder, resourceKey } from './workspaceTree.js'
import styles from './workspaceTree.module.css'

const EmojiPickerDialog = lazy(() => import('../../Emoji/EmojiPickerDialog.jsx'))
const icons = { txt: Page, character: User, world: Map, entity: Entity, graph: NodeGraph, tabular: Tabular }
export function ResourceIcon({ node, views, size = 18, expanded = false }) {
  if (node.emoji) return <NotoEmoji value={node.emoji} size={size} />
  const Icon = node.kind === 'folder' ? (expanded ? OpenFolder : Folder)
    : icons[node.contentsInfo?.content_type ?? views.find(v => v.id === node.viewId)?.type] ?? Page
  return <Icon size={size} aria-hidden="true" />
}
export const navigationName = (node, views) => node.kind === 'folder' ? node.name
  : node.kind === 'content' ? node.contentsInfo.name : views.find(view => view.id === node.viewId)?.name ?? node.viewId

function TreeRow({ node, views, selected, expanded, onToggle, onOpen, onMenu, disabled }) {
  const { t } = useTranslation()
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, isOver } = useSortable({ id: node.id, disabled })
  const suppressClickUntil = useRef(0)
  if (isDragging) suppressClickUntil.current = Date.now() + 350
  const name = navigationName(node, views)
  return <div ref={setNodeRef} role="treeitem" aria-level={node.depth + 1}
    aria-expanded={node.kind === 'folder' ? expanded : undefined} aria-selected={selected}
    data-node-id={node.id} data-selected={selected} data-over={isOver} data-dragging={isDragging}
    className={styles.row} style={{ paddingLeft: 6 + node.depth * 18, transform: CSS.Transform.toString(transform), transition }}>
    {node.kind === 'folder' ? <button type="button" className={styles.chevron} aria-label={t(expanded ? 'workspaceTree.collapse' : 'workspaceTree.expand', { name })}
      onClick={() => onToggle(node.id)}><RightGraterThan size={13} style={{ transform: expanded ? 'rotate(90deg)' : undefined }} /></button>
      : <span className={styles.chevronSpace} />}
    <motion.button type="button" {...attributes} {...listeners} role="button" aria-label={name}
      className={styles.open} whileHover={{ x: 2 }} whileTap={{ scale: 0.98 }}
      onPointerDownCapture={() => { suppressClickUntil.current = 0 }}
      onKeyDownCapture={event => { if (!isDragging && [' ', 'Enter'].includes(event.key)) suppressClickUntil.current = 0 }}
      onClick={() => { if (Date.now() < suppressClickUntil.current) { suppressClickUntil.current = 0; return } onOpen(node) }}>
      <ResourceIcon node={node} views={views} expanded={expanded} /><span className={styles.name}>{name}</span>
    </motion.button>
    <TN_Menu trigger={<button type="button" className={styles.more} aria-label={t('workspaceTree.actions', { name })}><EllipsisVertical size={16} style={{ transform: 'rotate(90deg)' }} /></button>}
      items={onMenu(node)} />
  </div>
}

function RootDrop({ children, label }) {
  const { setNodeRef, isOver } = useDroppable({ id: '__root__' })
  return <div className={styles.treeRoot}>
    {children}<div ref={setNodeRef} className={styles.rootDrop} data-over={isOver}>{label}</div>
  </div>
}

export default function TabStoryNav({ story_name, workspace, view, nodes, flowViews, onNavigation, onOverview, onContents,
  onOpenResource, onAddContent, onAddView, onViewAction, disabled = false }) {
  const { t } = useTranslation()
  const [collapsed, setCollapsed] = useState(false)
  const [expanded, setExpanded] = useState({})
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState(null)
  const [emojiTarget, setEmojiTarget] = useState(null)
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
  const addFolder = parent => setDialog({ mode: 'create', name: '', parentId: parent, emoji: '' })
  const open = node => { if (node.kind === 'folder') setExpanded(state => ({ ...state, [node.id]: true })); onOpenResource(node) }
  const menu = node => [
    ...(node.kind === 'content' ? [{ label: t('workspaceTree.openInTab'), onClick: () => onOpenResource(node, true) }] : []),
    { label: t('workspaceTree.icon'), onClick: () => setEmojiTarget(node.id) },
    { label: t('workspaceTree.move'), onClick: () => setDialog({ mode: 'move', node, parentId: node.parentId }) },
    ...(node.kind === 'folder' ? [
      { label: t('workspaceTree.addFolder'), onClick: () => addFolder(node.id) },
      { label: t('workspaceTree.addContent'), onClick: () => onAddContent(node.id) },
      { label: t('common.rename'), onClick: () => setDialog({ mode: 'rename', node, name: node.name }) },
      { label: t('workspaceTree.removeFolder'), onClick: () => setDialog({ mode: 'delete', node }), isDanger: true },
    ] : node.kind === 'view' ? [
      { label: t('story.views.rename'), onClick: () => onViewAction('rename', flowViews.find(v => v.id === node.viewId)) },
      { label: t('common.duplicate'), onClick: () => onViewAction('duplicate', flowViews.find(v => v.id === node.viewId)) },
      { label: t('common.delete'), onClick: () => onViewAction('delete', flowViews.find(v => v.id === node.viewId)), isDanger: true },
    ] : []),
  ]
  const submit = event => {
    event.preventDefault()
    if (dialog.mode === 'delete') change(dissolveFolder(nodes, dialog.node.id))
    else if (dialog.mode === 'move') change(moveNavigation(nodes, dialog.node.id, dialog.parentId))
    else if (dialog.name.trim()) {
      if (dialog.mode === 'create') {
        const node = { id: `folder-${crypto.randomUUID()}`, kind: 'folder', parentId: dialog.parentId, name: dialog.name.trim(), emoji: dialog.emoji }
        change([...nodes, node]); setExpanded(state => ({ ...state, [node.parentId]: true })); open(node)
      } else change(nodes.map(node => node.id === dialog.node.id ? { ...node, name: dialog.name.trim() } : node))
    } else return
    setDialog(null)
  }
  const moveTargets = dialog?.mode === 'move' ? flattenNavigation(nodes).filter(node => node.kind === 'folder'
    && moveNavigation(nodes, dialog.node.id, node.id) !== nodes) : []
  return <nav className={styles.nav} data-collapsed={collapsed} aria-label={t('story.overview.navigation')}>
    <div className={styles.header}>
      {!collapsed && <div className={styles.storyPreview}>
        <TN_BookCard_Preview title={story_name} coverColor={workspace.cover} textColor={workspace.coverTextColor}
          tooltip={t('story.overview.title')} compact showTitle onClick={onOverview} />
      </div>}
      <button type="button" className={styles.tool} aria-label={t(collapsed ? 'story.overview.expandNavigation' : 'story.overview.collapseNavigation')}
        aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>{collapsed ? <PanelOpen size={17} /> : <PanelClose size={17} />}</button>
    </div>
    {!collapsed && <div className={styles.storyDetails}>
      <span>{t('story.summary.totalCharacters', { count: workspace.charCnt ?? 0 })}</span>
      <span>{t('story.summary.lastUpdated', { date: workspace.lastUpdate ? new Date(workspace.lastUpdate * 1000).toLocaleString() : '---' })}</span>
    </div>}
    <button type="button" className={styles.allFiles} aria-current={view === 'contents' ? 'page' : undefined} title={t('workspaceTree.allFiles')} onClick={onContents}>
      <ContentsView size={17} />{!collapsed && t('workspaceTree.allFiles')}
    </button>
    {!collapsed && <>
      <label className={styles.search}><Search size={15} /><input aria-label={t('workspaceTree.search')} placeholder={t('workspaceTree.search')} value={query} onChange={event => setQuery(event.target.value)} /></label>
      <div className={styles.section}><span className={styles.sectionTitle}><Architecture size={14} aria-hidden="true" />{t('workspaceTree.title')}</span><TN_Menu trigger={<button type="button" className={styles.tool} disabled={disabled} aria-label={t('workspaceTree.add')}><Plus size={16} /></button>}
        items={[
          { label: t('workspaceTree.addFolder'), onClick: () => addFolder(parentId) },
          { label: t('workspaceTree.addContent'), onClick: () => onAddContent(parentId) },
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
                onOpen={open} onMenu={menu} disabled={disabled || !!query.trim()} />)}
            </SortableContext>
            {!rows.length && <p className={styles.empty}>{t(query ? 'workspaceTree.noResults' : 'workspaceTree.empty')}</p>}
          </RootDrop>
        </div>
        <span className={styles.dragStatus} role="status">{activeId && overId ? t('workspaceTree.dropTarget', { name: overId === '__root__' ? t('workspaceTree.root') : navigationName(nodes.find(n => n.id === overId) ?? {}, flowViews) }) : ''}</span>
      </DndContext>
    </>}
    {dialog && <TN_Dialog isOpen onClose={() => setDialog(null)} title={t(`workspaceTree.${dialog.mode}Title`)}>
      <form onSubmit={submit} className={styles.dialog}>
        {dialog.mode === 'delete' ? <p>{t('workspaceTree.removeHint')}</p> : dialog.mode === 'move'
          ? <label>{t('workspaceTree.destination')}<select value={dialog.parentId ?? ''} onChange={event => setDialog({ ...dialog, parentId: event.target.value || null })}>
            <option value="">{t('workspaceTree.root')}</option>
            {moveTargets.map(node => <option key={node.id} value={node.id}>{'　'.repeat(node.depth)}{node.name}</option>)}
          </select></label>
          : <><label htmlFor="workspace-folder-name">{t('workspaceTree.folderName')}</label>
            <TN_TextField id="workspace-folder-name" autoFocus value={dialog.name} maxLength={100} onChange={event => setDialog({ ...dialog, name: event.target.value })} />
            {dialog.mode === 'create' && <button type="button" className={styles.chooseEmoji} onClick={() => setEmojiTarget('__new__')}><ResourceIcon node={{ kind: 'folder', emoji: dialog.emoji }} views={flowViews} />{t('workspaceTree.icon')}</button>}</>}
        <div className={styles.actions}><TN_Button variant="secondary" onClick={() => setDialog(null)}>{t('common.cancel')}</TN_Button>
          <TN_Button type="submit" variant={dialog.mode === 'delete' ? 'danger' : 'proceed'} disabled={disabled || (['create', 'rename'].includes(dialog.mode) && !dialog.name.trim())}>{t('workspaceTree.confirm')}</TN_Button></div>
      </form>
    </TN_Dialog>}
    {emojiTarget && <Suspense fallback={null}><EmojiPickerDialog value={emojiTarget === '__new__' ? dialog?.emoji : nodes.find(node => node.id === emojiTarget)?.emoji}
      onClose={() => setEmojiTarget(null)} onSelect={emoji => {
        if (emojiTarget === '__new__') setDialog(current => ({ ...current, emoji }))
        else change(nodes.map(node => node.id === emojiTarget ? { ...node, emoji } : node))
        setEmojiTarget(null)
      }} /></Suspense>}
  </nav>
}
