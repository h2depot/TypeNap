import { useTranslation } from 'react-i18next';
import { useAppSettings } from '../../../../../../store/saving/appSettings';
import styles from '../../writing_settings.module.css';
import { SettingsToggle } from '../../../shared/SettingsListView';

// Preview text and selection stay local to Preview.jsx and are never persisted.
export default function DetailsSettings() {
    const { t } = useTranslation();
    const showLineCount = useAppSettings((state) => state.settings.defaultEditorLineCount) ?? false;
    const updateSetting = useAppSettings((state) => state.updateSetting);

    return (
        <div className={styles.editorOptions}>
            <div className={styles.editorToggle}>
                <span className={styles.optionLabel}>{t('settings.specialEditor.lineCount')}</span>
                <SettingsToggle label={t('settings.specialEditor.lineCount')} isOn={showLineCount}
                    onToggle={() => updateSetting('defaultEditorLineCount', !showLineCount)} />
            </div>
        </div>
    );
}
