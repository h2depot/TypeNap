import { useTranslation } from 'react-i18next';
import { useAppSettings } from '../../../../../store/saving/appSettings';
import { SettingsSelect } from '../../shared/SettingsListView';
import TN_ColorPalette from '../../../../TNDesignSystem/TN_ColorPalette';
import { PAPER_COLORS, getPaperColor } from '../../../../../Constants/paperColors';
import { PAPER_FORMATS, getPaperFormat } from '../Editors/PaperEditor/formats';
import PageDirectionSettings from '../PageDirectionSettings';
import styles from '../writing_settings.module.css';

export default function DetailsSettings() {
    const { t } = useTranslation();
    const settings = useAppSettings(state => state.settings);
    const updateSetting = useAppSettings(state => state.updateSetting);
    const format = getPaperFormat(settings.structurePaperFormat);
    const color = getPaperColor(settings.structurePaperColor);

    return <div className={styles.editorOptions}>
            <PageDirectionSettings settingKey="structurePaperPageDirection" defaultDirection="down" />
            <div className={styles.editorOption}>
                <span className={styles.optionLabel}>{t('settings.specialEditor.paperColor')}</span>
                <TN_ColorPalette aria-label={t('settings.specialEditor.paperColor')}
                    options={PAPER_COLORS.map(option => ({ ...option, label: t(`settings.specialEditor.paperColors.${option.value}`) }))}
                    value={color.value} onChange={value => updateSetting('structurePaperColor', value)} />
                <span className={styles.optionHint}>{t(`settings.specialEditor.paperColors.${color.value}`)}</span>
            </div>
            <div className={styles.editorOption}>
                <span className={styles.optionLabel}>{t('settings.specialEditor.paperSize')}</span>
                <SettingsSelect label={t('settings.specialEditor.paperSize')} value={format.id}
                    options={PAPER_FORMATS.map(item => ({ value: item.id, label: item.name }))}
                    onChange={value => updateSetting('structurePaperFormat', value)} />
                <span className={styles.optionHint}>{format.widthMm} × {format.heightMm} mm</span>
            </div>
    </div>;
}
