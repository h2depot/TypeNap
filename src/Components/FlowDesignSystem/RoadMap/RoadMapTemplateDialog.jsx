import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EyeOff_TN } from '../../../assets/IconList'
import { BACKGROUND_PALETTE_COLORS, backgroundContentColor } from '../../../Constants/colors.js'
import TN_Dialog from '../../TNDesignSystem/TN_Dialog.jsx'
import TN_Button from '../../TNDesignSystem/TN_Button.jsx'
import TN_ColorPalette from '../../TNDesignSystem/TN_ColorPalette.jsx'

export default function RoadMapTemplateDialog({ theme, value, onClose, onConfirm }) {
  const { t } = useTranslation()
  const [selectedColor, setSelectedColor] = useState(value)
  const colorsId = useId()
  const specialId = useId()

  return <TN_Dialog isOpen theme={theme} title="背景を変更" maxWidth="860px" onClose={onClose}>
    <form className="roadmap-template-dialog" onSubmit={event => {
      event.preventDefault()
      onConfirm(selectedColor)
    }} onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() }
    }}>
      <p id={colorsId}>{t('background.chooseColor')}</p>
      <TN_ColorPalette aria-labelledby={colorsId}
        options={['', ...BACKGROUND_PALETTE_COLORS].map(color => ({ value: color,
          color: color ? backgroundContentColor(color) : 'var(--flow-base)',
          label: color || t('settings.backgroundDialog.noColor'),
          icon: !color ? <EyeOff_TN size={18} /> : undefined }))}
        value={selectedColor} autoFocusValue={value} onChange={setSelectedColor} />
      <section className="roadmap-template-dialog__special" aria-labelledby={specialId}>
        <h3 id={specialId}>特殊ロードマップを選択</h3>
        <div className="roadmap-template-dialog__special-space" />
      </section>
      <div className="roadmap-text-dialog__actions">
        <TN_Button type="button" theme={theme} variant="secondary" onClick={onClose}>{t('common.cancel')}</TN_Button>
        <TN_Button type="submit" theme={theme} variant="proceed" disabled={selectedColor === value}>適用</TN_Button>
      </div>
    </form>
  </TN_Dialog>
}
