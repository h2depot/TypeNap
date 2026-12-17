import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TN_Dialog, TN_Button, TN_TextField } from '../../TNDesignSystem'
import { flattenNavigation, moveNavigation, dissolveFolder } from './workspaceTree.js'
import { ResourceIcon, resourceIcons } from './storyResources.jsx'
import styles from './workspaceTree.module.css'

const EmojiPickerDialog = lazy(() => import('../../Emoji/EmojiPickerDialog.jsx'))

// Share navigation actions and dialogs between the tree and folder contents.
export default function useStoryNavigationActions({ nodes, flowViews, onNavigation, onOpenResource, onAddContent, onViewAction, contentMenu, disabled }) {
  const { t } = useTranslation()
  const [dialog, setDialog] = useState(null)
  const [emojiTarget, setEmojiTarget] = useState(null)
  const change = next => { if (!disabled) onNavigation(next) }
  const renameFolder = (folder, value) => {
    const name = value.trim()
    if (disabled || !name || name.length > 100 || folder.name === name) return
    change(nodes.map(node => node.id === folder.id && node.kind === 'folder' ? { ...node, name } : node))
  }
  const addFolder = parent => setDialog({ mode: 'create', name: '', parentId: parent, emoji: '' })
  const addContentItem = parent => ({
    label: t('workspaceTree.addContent'),
    submenu: {
      items: ['txt', 'character', 'world', 'entity'].map(type => {
        const Icon = resourceIcons[type]
        return { id: type, label: t(`story.files.filter.${type}`), icon: <Icon size={16} aria-hidden="true" />,
          badge: type === 'txt' ? undefined : 'JSON Editor', onClick: () => onAddContent(parent, type) }
      }),
    },
  })
  const menu = node => [
    ...(node.kind === 'content' ? [{ label: t('workspaceTree.openInTab'), onClick: () => onOpenResource(node, true) }] : []),
    { label: t('workspaceTree.icon'), onClick: () => setEmojiTarget(node.id) },
    { label: t('workspaceTree.move'), onClick: () => setDialog({ mode: 'move', node, parentId: node.parentId }) },
    ...(node.kind === 'folder' ? [
      { label: t('workspaceTree.addFolder'), onClick: () => addFolder(node.id) },
      addContentItem(node.id),
      { label: t('common.rename'), onClick: () => setDialog({ mode: 'rename', node, name: node.name }) },
      { label: t('workspaceTree.removeFolder'), onClick: () => setDialog({ mode: 'delete', node }), isDanger: true },
    ] : node.kind === 'view' ? [
      { label: t('story.views.rename'), onClick: () => onViewAction('rename', flowViews.find(v => v.id === node.viewId)) },
      { label: t('common.duplicate'), onClick: () => onViewAction('duplicate', flowViews.find(v => v.id === node.viewId)) },
      { label: t('common.delete'), onClick: () => onViewAction('delete', flowViews.find(v => v.id === node.viewId)), isDanger: true },
    ] : node.kind === 'content' ? contentMenu(node.contentsInfo) : []),
  ]
  const submit = event => {
    event.preventDefault()
    if (dialog.mode === 'delete') change(dissolveFolder(nodes, dialog.node.id))
    else if (dialog.mode === 'move') change(moveNavigation(nodes, dialog.node.id, dialog.parentId))
    else if (dialog.name.trim()) {
      if (dialog.mode === 'create') {
        const node = { id: `folder-${crypto.randomUUID()}`, kind: 'folder', parentId: dialog.parentId, name: dialog.name.trim(), emoji: dialog.emoji }
        change([...nodes, node]); onOpenResource(node)
      } else renameFolder(dialog.node, dialog.name)
    } else return
    setDialog(null)
  }
  const moveTargets = dialog?.mode === 'move' ? flattenNavigation(nodes).filter(node => node.kind === 'folder'
    && moveNavigation(nodes, dialog.node.id, node.id) !== nodes) : []
  return { addFolder, addContentItem, menu, renameFolder, editIcon: node => setEmojiTarget(node.id), dialogs: <>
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
  </> }
}
