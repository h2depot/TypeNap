import { Page, User, Map, Entity, NodeGraph, Tabular, OpenFolder, Folder } from '../../../assets/IconList'
import NotoEmoji from '../../Emoji/NotoEmoji.jsx'
import { useTranslation } from 'react-i18next'
import styles from './workspaceTree.module.css'
import { navigationName } from './workspaceTree.js'
export { navigationName } from './workspaceTree.js'

export const resourceIcons = { txt: Page, character: User, world: Map, entity: Entity, graph: NodeGraph, tabular: Tabular }
export function ResourceIcon({ node, views, size = 18, expanded = false }) {
  if (node.emoji) return <NotoEmoji value={node.emoji} size={size} />
  const Icon = node.kind === 'folder' ? (expanded ? OpenFolder : Folder)
    : resourceIcons[node.contentsInfo?.content_type ?? views.find(v => v.id === node.viewId)?.type] ?? Page
  return <Icon size={size} aria-hidden="true" />
}
export function ResourceIconButton({ node, views, onEditIcon, disabled = false, size = 20, expanded = false }) {
  const { t } = useTranslation()
  const label = t('workspaceTree.changeIcon', { name: navigationName(node, views) })
  return <button type="button" className={styles.resourceIconButton} aria-label={label} title={label} disabled={disabled}
    onClick={event => { event.stopPropagation(); onEditIcon(node) }}>
    <ResourceIcon node={node} views={views} size={size} expanded={expanded} />
  </button>
}

