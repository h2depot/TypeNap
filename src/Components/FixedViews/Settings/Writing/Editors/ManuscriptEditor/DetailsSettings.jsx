import PageDirectionSettings from '../../PageDirectionSettings';
import { useTranslation } from 'react-i18next';
import { useAppSettings } from '../../../../../../store/saving/appSettings';
import styles from '../../writing_settings.module.css';
import { SettingsSelect, SettingsToggle } from '../../../shared/SettingsListView';

// Preview text and selection stay local to Preview.jsx and are never persisted.
export default function DetailsSettings() {
    const { t } = useTranslation();
    const settings = useAppSettings((state) => state.settings);
    const updateSetting = useAppSettings((state) => state.updateSetting);
    const pageSize = [200, 400, 600].includes(settings.manuscriptPageSize) ? settings.manuscriptPageSize : 400;
    const showFishTail = settings.manuscriptFishTail ?? true;

    return (
        <div className={styles.editorOptions}>
            <PageDirectionSettings settingKey="manuscriptPageDirection" defaultDirection="left" />
            <div className={styles.editorOption}>
                <span className={styles.optionLabel}>{t('settings.specialEditor.pageSize')}</span>
                <SettingsSelect label={t('settings.specialEditor.pageSize')} value={pageSize}
                    options={[200, 400, 600].map((count) => ({ value: count, label: t('settings.specialEditor.pageCharacters', { count }) }))}
                    onChange={(value) => updateSetting('manuscriptPageSize', Number(value))} />
                <span className={styles.optionHint}>{t('settings.specialEditor.columnCharacters')}</span>
            </div>
            <div className={styles.editorToggle}>
                <span className={styles.optionLabel}>{t('settings.specialEditor.fishTail')}</span>
                <SettingsToggle label={t('settings.specialEditor.fishTail')} isOn={showFishTail}
                    onToggle={() => updateSetting('manuscriptFishTail', !showFishTail)} />
            </div>
            <div className={styles.editorOption}>
                <span className={styles.optionLabel}>{t('settings.specialEditor.titlePosition')}</span>
                <SettingsSelect label={t('settings.specialEditor.titlePosition')}
                    value={settings.manuscriptTitlePosition === 'inside' ? 'inside' : 'outside'}
                    options={[
                        { value: 'outside', label: t('settings.specialEditor.titleOutside') },
                        { value: 'inside', label: t('settings.specialEditor.titleInside') },
                    ]}
                    onChange={(value) => updateSetting('manuscriptTitlePosition', value)} />
            </div>
        </div>
    );
}
