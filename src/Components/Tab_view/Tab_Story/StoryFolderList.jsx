import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EllipsisVertical } from '../../../assets/IconList'
import { TN_ListView, TN_ListItem } from '../../TNDesignSystem'
import TN_DropdownMenu from '../../TNDesignSystem/TN_DropdownMenu.jsx'
import EmptyState from '../../EmptyState'
import { ResourceIconButton } from './storyResources.jsx'
import { folderListProjection } from './folderList.js'
import styles from './StoryFolderList.module.css'

function ColumnHeader() {
  const { t } = useTranslation()
  return <div className={styles.columns} role="presentation" aria-hidden="true">
    <span>{t('workspaceTree.columnName')}</span>
    <span className={styles.type}>{t('workspaceTree.columnType')}</span>
    <span className={styles.count}>{t('workspaceTree.columnItems')}</span>
  </div>
}

export default function StoryFolderList({ folder, nodes, flowViews, query, contentType = 'all', sortBy, ascending, onOpenResource, actions, disabled, onClearSearch, flowPreparation }) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState({})
  const [filterExpansion, setFilterExpansion] = useState({ key: '', folders: {} })
  const filtering = !!query.trim() || contentType !== 'all'
  const filterKey = JSON.stringify([query, contentType])
  const activeExpansion = filtering ? (filterExpansion.key === filterKey ? filterExpansion.folders : {}) : expanded
  const { rows, matches, total } = useMemo(() => folderListProjection({
    nodes, flowViews, parentId: folder?.id ?? null, query, contentType, sortBy, ascending, expanded: activeExpansion,
  }), [nodes, flowViews, folder?.id, query, contentType, sortBy, ascending, activeExpansion])
  const toggle = (id, isExpanded) => {
    if (filtering) setFilterExpansion({ key: filterKey, folders: { ...activeExpansion, [id]: !isExpanded } })
    else setExpanded(state => ({ ...state, [id]: !isExpanded }))
  }
  const description = node => node.kind === 'folder' ? t('workspaceTree.folder')
    : node.kind === 'view' ? ({ graph: 'GraphMap', tabular: 'Tabular' }[flowViews.find(view => view.id === node.viewId)?.type])
      : ({ txt: 'Text', character: 'Character', world: 'World', entity: 'Entity' }[node.contentsInfo.content_type])

  return <>
    {filtering && <div className={styles.results} role="status">{t('story.files.resultCount', { count: matches, total })}</div>}
    {rows.length > 0 ? <TN_ListView variant="plain" className={styles.list} maxWidth="100%" role="list" aria-label={folder?.name ?? t('workspaceTree.title')}>
      <ColumnHeader />
      {rows.map(({ node, name, depth, expanded: isExpanded, childCount }) => <TN_ListItem key={node.id}
        {...(node.kind === 'view' && flowPreparation)}
        className={styles.row} role="listitem" data-resource-id={node.id} data-depth={depth}
        data-expanded={node.kind === 'folder' ? isExpanded : undefined}
        style={{ '--folder-indent': `${Math.min(depth, 6) * 20}px` }}
        icon={<>
          {node.kind === 'folder' ? <button type="button" className={styles.disclosure}
            aria-expanded={isExpanded} aria-label={t(isExpanded ? 'workspaceTree.collapse' : 'workspaceTree.expand', { name })}
            onClick={event => { event.stopPropagation(); toggle(node.id, isExpanded) }}>
            <svg viewBox="0 0 12 12" width="14" height="14" aria-hidden="true"><path d="M2 3h8l-4 7Z" fill="currentColor" /></svg>
          </button> : <span className={styles.disclosureSpace} />}
          <ResourceIconButton node={node} views={flowViews} onEditIcon={actions.editIcon} disabled={disabled} expanded={isExpanded} />
        </>}
        title={<>
          <button type="button" className={styles.open} onClick={event => { event.stopPropagation(); onOpenResource(node) }}>{name}</button>
          {node.kind === 'folder' && isExpanded && childCount === 0 && <span className={styles.empty}>{t('workspaceTree.emptyInline')}</span>}
        </>}
        onClick={() => onOpenResource(node)}
        control={<>
          <span className={styles.type}>{description(node)}</span>
          <span className={styles.count}>{node.kind === 'folder' ? t('workspaceTree.itemCount', { count: childCount }) : '—'}</span>
          <TN_DropdownMenu size="small" items={actions.menu(node)} trigger={<button type="button" className={styles.more}
            disabled={disabled} aria-label={t('workspaceTree.actions', { name })}><EllipsisVertical size={18} /></button>} />
        </>} />)}
    </TN_ListView> : <EmptyState message={t(filtering ? 'story.files.noResults' : folder ? 'workspaceTree.emptyFolder' : 'workspaceTree.empty')}
      actionLabel={t('story.files.clearFilters')} onAction={filtering ? onClearSearch : undefined} />}
  </>
}
