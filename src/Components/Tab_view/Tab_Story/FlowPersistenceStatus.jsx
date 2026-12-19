import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { TN_Dialog, TN_Button } from '../../TNDesignSystem'
import styles from './tab_story.module.css'

export default function FlowPersistenceStatus({ state, isActive = true }) {
  const { t } = useTranslation()
  const [confirmReload, setConfirmReload] = useState(false)
  const failed = state.loadError || state.saveError || state.saveWarning
  const label = state.status === 'loading' ? 'loading' : state.loadError ? 'loadFailed'
    : state.blocked || state.saving ? 'saving' : state.saveError ? 'saveFailed' : state.dirty ? 'unsaved' : 'saved'
  return <div className={styles.flowPersistenceStatus} role={failed ? 'alert' : 'status'}>
    <span>{t(`story.views.persistence.${label}`)}</span>
    {failed && <span className={styles.flowPersistenceDetail}>{failed}</span>}
    {state.loadError && <button type="button" onClick={() => { if (state.dirty) setConfirmReload(true); else void state.initialize().catch(() => {}) }}>{t('story.views.persistence.retryLoad')}</button>}
    {state.saveError && <button type="button" disabled={state.saving} onClick={() => { void state.flush().catch(() => {}) }}>{t('story.views.persistence.retrySave')}</button>}
    {state.saveError && <button type="button" disabled={state.saving} onClick={() => setConfirmReload(true)}>{t('story.views.persistence.retryLoad')}</button>}
    {confirmReload && isActive && <TN_Dialog isOpen title={t('story.views.persistence.retryLoad')} onClose={() => setConfirmReload(false)}>
      <p>{t('story.views.discardDraft')}</p>
      <TN_Button variant="secondary" onClick={() => setConfirmReload(false)}>{t('common.cancel')}</TN_Button>
      <TN_Button variant="danger" onClick={() => { setConfirmReload(false); void state.initialize({ discard: true }).catch(() => {}) }}>{t('story.views.persistence.retryLoad')}</TN_Button>
    </TN_Dialog>}
  </div>
}
