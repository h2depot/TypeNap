import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Save, SaveCheck, SaveProblem, Unsaved } from '../../assets/IconList'
import { TN_Button, TN_Dialog, TN_DropdownMenu, TN_IconButton } from '../TNDesignSystem'
import './FlowSaveStatus.css'

export default function FlowSaveStatus({ state, theme, active = true }) {
  const { t } = useTranslation()
  const [confirmReload, setConfirmReload] = useState(false)
  useEffect(() => { if (!active) setConfirmReload(false) }, [active])
  if (!state) return null
  const status = state.loadError || state.status === 'error' ? 'loadFailed'
    : state.status !== 'ready' ? 'loading'
      : state.saving || state.blocked ? 'saving'
        : state.saveError ? 'saveFailed' : state.dirty ? 'waiting' : state.saveWarning ? 'warning' : 'saved'
  const detail = state.loadError || state.saveError || state.saveWarning
  const label = t(!state.autoSave && ['waiting', 'saved', 'saving', 'saveFailed', 'loading'].includes(status)
    ? { waiting: 'editor.unsaved', saved: 'editor.saved', saving: 'jsonBox.saving', saveFailed: 'story.views.persistence.saveFailed', loading: 'common.loading' }[status]
    : `story.views.autosave.${status}`)
  const manualSave = !state.autoSave && state.status === 'ready' && !state.saveError
  const Icon = status === 'saveFailed' || status === 'loadFailed' ? SaveProblem
    : state.dirty ? Unsaved : status === 'saved' || status === 'warning' ? SaveCheck : Save
  const title = detail ? `${label}\n${detail}` : label
  const reload = () => {
    if (state.dirty) setConfirmReload(true)
    else void state.initialize().catch(() => {})
  }
  const saveButton = <TN_IconButton theme={theme} variant="ghost" subtle size="small" borderRadius="10px"
    style={{ width: 36, height: 36 }} aria-label={manualSave ? t('editor.save') : label}
    title={manualSave ? `${title}\n${t('editor.save')} (Ctrl+S)` : title}
    disabled={manualSave && (state.saving || state.blocked)}
    onClick={manualSave ? () => { void state.flush().catch(() => {}) } : undefined}
    icon={<Icon size={22} className="flow-save-status__icon" aria-hidden="true" />} />
  return <div className="flow-save-status" data-save-state={status}>
    <span className="flow-save-status__announcement" role="status" aria-live="polite">{label}</span>
    {manualSave ? saveButton : <TN_DropdownMenu key={active ? 'active' : 'inactive'} size="small" theme={theme}
      trigger={saveButton}
      items={[
        { label, disabled: true },
        ...(detail ? [{ label: <span className="flow-save-status__detail">{detail}</span>, disabled: true }] : []),
        ...(state.saveError ? [{ label: t('story.views.persistence.retrySave'), disabled: state.saving,
          onClick: () => { void state.flush().catch(() => {}) } }] : []),
        ...(state.loadError || state.saveError ? [{ label: t('story.views.persistence.retryLoad'), disabled: state.saving,
          onClick: reload }] : []),
      ]} />}
    {confirmReload && active && <TN_Dialog isOpen title={t('story.views.persistence.retryLoad')} onClose={() => setConfirmReload(false)}>
      <p>{t('story.views.discardDraft')}</p>
      <TN_Button variant="secondary" onClick={() => setConfirmReload(false)}>{t('common.cancel')}</TN_Button>
      <TN_Button variant="danger" onClick={() => { setConfirmReload(false); void state.initialize({ discard: true }).catch(() => {}) }}>
        {t('story.views.persistence.retryLoad')}
      </TN_Button>
    </TN_Dialog>}
  </div>
}
