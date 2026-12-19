import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { invoke } from '@tauri-apps/api/core'
import { useFileStore } from '../../../store/fileStore'
import { useStoryStore } from '../../../store/storyStore'
import { useToastStore } from '../../../store/toastStore'
import { useStatsStore } from '../../../store/saving/stats'
import { TN_Dialog, TN_Button, TN_TextField } from '../../TNDesignSystem'
import TemplateStackPicker from '../../Templates/TemplateStackPicker'
import styles from './tab_story.module.css'

export default function StoryContentCreateDialog({ story_name, workspace, isOpen, onClose, contentType = 'txt', onCreated }) {
  const { t } = useTranslation()
  const { getStoryInfo, createTxt } = useFileStore()
  const { updateStoryInfo } = useStoryStore()
  const { stats, isReady: statsReady, updateInitialTemplateStack } = useStatsStore()
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  const templateIds = stats.initial_template_stacks?.[contentType] ?? []
  const typeLabel = { txt: 'Text', character: 'Character', world: 'World', entity: 'Entity' }[contentType]
  const normalizedName = name.trim().toLocaleLowerCase()
  const nameExists = !!normalizedName && (workspace.contentsList ?? []).some(info => info.name.trim().toLocaleLowerCase() === normalizedName)
  const canCreate = !!typeLabel && !!normalizedName && !nameExists && !creating
  const close = () => {
    if (creating) return
    onClose()
    setName('')
  }
  const setTemplateIds = ids => {
    void updateInitialTemplateStack(contentType, ids).catch(error => {
      console.error('Failed to save initial template stack', error)
      useToastStore.getState().addToast(t('notice.statsSaveFailed'), 'error')
    })
  }
  const create = async event => {
    event.preventDefault()
    if (!canCreate) return
    setCreating(true)
    try {
      const input = { story_name, name: name.trim(), content_type: contentType }
      const created = contentType === 'txt' ? await createTxt(input)
        : await invoke('create_document_json', { input, templateIds })
      onClose()
      setName('')
      const storyInfo = await getStoryInfo(story_name)
      updateStoryInfo(story_name, storyInfo)
      onCreated(created)
    } catch (error) {
      console.error('Content creation failed', error)
      useToastStore.getState().addToast(String(error), 'error')
    } finally {
      setCreating(false)
    }
  }

  return <TN_Dialog isOpen={isOpen} onClose={close} title={t('story.files.createTitle')} maxWidth="680px"
    bodyStyle={{ padding: '24px clamp(20px, 4vw, 32px) 32px' }}
    footer={<div className={styles.createDialogActions}>
      <TN_Button variant="secondary" disabled={creating} onClick={close}>{t('common.cancel')}</TN_Button>
      <TN_Button type="submit" form="new-content-form" variant="proceed" disabled={!canCreate}>
        {t(creating ? 'common.loading' : 'common.create')}
      </TN_Button>
    </div>}>
    <form id="new-content-form" onSubmit={create} className={styles.createDialogForm}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <label htmlFor="new-content-name" style={{ fontSize: '14px', fontWeight: 'var(--font-weight-ui)', color: 'var(--tn-text)', opacity: 0.8 }}>
          {t('story.contentTypes.nameLabel', { type: typeLabel })}
        </label>
        <TN_TextField id="new-content-name" value={name} onChange={event => setName(event.target.value)}
          placeholder={t('story.contentTypes.namePlaceholder', { type: typeLabel })} autoFocus />
        {nameExists && <div style={{ color: '#d9534f', fontSize: '13px', fontWeight: 'var(--font-weight-ui)' }}>
          {t('story.files.duplicateName')}
        </div>}
      </div>
      {isOpen && contentType !== 'txt' && <TemplateStackPicker contentType={contentType} selected={templateIds}
        onChange={setTemplateIds} disabled={creating || !statsReady} />}
    </form>
  </TN_Dialog>
}
