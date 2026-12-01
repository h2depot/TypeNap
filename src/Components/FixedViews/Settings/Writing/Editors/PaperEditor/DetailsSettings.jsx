import PageDirectionSettings from '../../PageDirectionSettings';
import { useTranslation } from 'react-i18next';
import styles from '../../writing_settings.module.css';
import { useAppSettings } from '../../../../../../store/saving/appSettings';
import { SettingsSelect, SettingsToggle } from '../../../shared/SettingsListView';
import { PAPER_FORMATS, getPaperFormat } from './formats';
import TN_ColorPalette from '../../../../../TNDesignSystem/TN_ColorPalette';
import { PAPER_COLORS, getPaperColor } from '../../../../../../Constants/paperColors';

export default function DetailsSettings() {
    const { t } = useTranslation();
    const settings = useAppSettings((state) => state.settings);
    const updateSetting = useAppSettings((state) => state.updateSetting);
    const format = getPaperFormat(settings.paperFormat);
    const showUnderlines = settings.paperUnderlines ?? false;

    return (
        <div className={styles.editorOptions}>
            <PageDirectionSettings settingKey="paperPageDirection" defaultDirection="down" />
            <div className={styles.editorOption}>
                <span className={styles.optionLabel}>{t('settings.specialEditor.paperColor')}</span>
                <TN_ColorPalette aria-label={t('settings.specialEditor.paperColor')}
                    options={PAPER_COLORS.map(option => ({ ...option,
                        label: t(`settings.specialEditor.paperColors.${option.value}`) }))}
                    value={getPaperColor(settings.paperColor).value}
                    onChange={value => updateSetting('paperColor', value)} />
                <span className={styles.optionHint}>{t(`settings.specialEditor.paperColors.${getPaperColor(settings.paperColor).value}`)}</span>
            </div>
            <div className={styles.editorOption}>
                <span className={styles.optionLabel}>{t('settings.specialEditor.paperSize')}</span>
                <SettingsSelect label={t('settings.specialEditor.paperSize')} value={format.id}
                    options={PAPER_FORMATS.map((item) => ({ value: item.id, label: item.name }))}
                    onChange={(value) => updateSetting('paperFormat', value)} />
                <span className={styles.optionHint}>{format.widthMm} × {format.heightMm} mm</span>
            </div>
            <div className={styles.editorToggle}>
                <span className={styles.optionLabel}>{t('settings.specialEditor.lineCount')}</span>
                <SettingsToggle label={t('settings.specialEditor.lineCount')} isOn={settings.paperLineCount ?? false}
                    onToggle={() => updateSetting('paperLineCount', !(settings.paperLineCount ?? false))} />
            </div>
            <div className={styles.editorToggle}>
                <span className={styles.optionLabel}>{t('settings.specialEditor.paperUnderlines')}</span>
                <SettingsToggle label={t('settings.specialEditor.paperUnderlines')} isOn={showUnderlines}
                    onToggle={() => updateSetting('paperUnderlines', !showUnderlines)} />
            </div>
        </div>
    );
}
