import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Architecture, Plus, PageSearch, ArrowUpWideNarrow, ArrowDownWideNarrow } from '../../../assets/IconList'
import { TN_TextField, TN_Dropdown, TN_IconButton } from '../../TNDesignSystem'
import TN_DropdownMenu from '../../TNDesignSystem/TN_DropdownMenu.jsx'
import ContentTypeFilter from '../../ContentTypeFilter'
import { ResourceIconButton } from './storyResources.jsx'
import StoryFolderList from './StoryFolderList.jsx'
import styles from './tab_story.module.css'
import folderStyles from './StoryFolderView.module.css'

export default function StoryFolderView({ folder, nodes, flowViews, onOpenResource, onAddView, actions, flowPreparation, disabled = false }) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [contentType, setContentType] = useState('all')
  const [sortBy, setSortBy] = useState('order')
  const [ascending, setAscending] = useState(true)
  const [editedName, setEditedName] = useState(null)
  const nameRef = useRef(null)
  const cancelRename = useRef(false)
  const displayedName = editedName ?? folder?.name ?? t('workspaceTree.title')
  useLayoutEffect(() => {
    const field = nameRef.current
    if (!field) return
    const resize = () => { field.style.height = 'auto'; field.style.height = `${field.scrollHeight}px` }
    resize()
    let width = field.clientWidth
    const observer = new ResizeObserver(() => {
      if (width === field.clientWidth) return
      width = field.clientWidth
      resize()
    })
    observer.observe(field)
    return () => observer.disconnect()
  }, [displayedName])

  return <section className={`${styles.mainContent} ${folderStyles.root}`} aria-label={folder?.name ?? t('workspaceTree.title')} data-story-folder={folder?.id ?? 'root'}>
    <header className={folderStyles.header}>
      {folder ? <><ResourceIconButton node={folder} views={flowViews} onEditIcon={actions.editIcon} disabled={disabled} size={28} expanded />
      <textarea ref={nameRef} className={folderStyles.name} rows={1} maxLength={100}
        aria-label={t('workspaceTree.folderName')} value={displayedName} disabled={disabled}
        onFocus={() => { cancelRename.current = false }}
        onChange={event => setEditedName(event.target.value.replace(/[\r\n]+/g, ' '))}
        onBlur={event => {
          if (!cancelRename.current) actions.renameFolder(folder, event.currentTarget.value)
          setEditedName(null)
        }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return
          if (event.key !== 'Enter' && event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          cancelRename.current = event.key === 'Escape'
          event.currentTarget.blur()
        }} /></> : <>
        <span className={folderStyles.rootIcon}><Architecture size={28} aria-hidden="true" /></span>
        <h1 className={folderStyles.name}>{displayedName}</h1>
      </>}
    </header>
    <div className={styles.contentsControls}>
      <div className={styles.contentsSearchField}>
        <TN_TextField value={query} onChange={event => setQuery(event.target.value)}
          placeholder={t('story.files.searchPlaceholder')} aria-label={t('story.files.searchPlaceholder')}
          icon={<PageSearch size={18} />} borderRadius="10px" />
      </div>
      <ContentTypeFilter value={contentType} onChange={setContentType} />
      <div className={styles.contentsSortControls}>
        <TN_Dropdown options={[
          { value: 'order', label: t('workspaceTree.architectureOrder') },
          { value: 'title', label: t('story.files.sort.title') },
        ]}
          value={sortBy} onChange={setSortBy} placeholder={t('library.sort.placeholder')} />
        <TN_IconButton icon={ascending ? <ArrowUpWideNarrow size={20} /> : <ArrowDownWideNarrow size={20} />}
          onClick={() => setAscending(value => !value)} variant="secondary"
          aria-label={t(ascending ? 'library.sort.ascending' : 'library.sort.descending')} />
        <TN_DropdownMenu size="small" trigger={<button type="button" className={folderStyles.add}
          disabled={disabled} aria-label={t('workspaceTree.addHere')} title={t('workspaceTree.addHere')}><Plus size={20} /></button>}
          items={[
            { label: t('workspaceTree.addFolder'), onClick: () => actions.addFolder(folder?.id ?? null) },
            actions.addContentItem(folder?.id ?? null),
            { label: t('story.views.addGraph'), onClick: () => onAddView('graph', folder?.id ?? null) },
            { label: t('story.views.addTabular'), onClick: () => onAddView('tabular', folder?.id ?? null) },
          ]} />
      </div>
    </div>
    <div className={styles.listScrollArea}>
      <StoryFolderList folder={folder} nodes={nodes} flowViews={flowViews} query={query} contentType={contentType} sortBy={sortBy} ascending={ascending}
        onOpenResource={onOpenResource} actions={actions} flowPreparation={flowPreparation}
        disabled={disabled} onClearSearch={() => { setQuery(''); setContentType('all') }} />
    </div>
  </section>
}
