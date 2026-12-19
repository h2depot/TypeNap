import { useTranslation } from 'react-i18next';
import { useAppSettings } from '../../../../store/saving/appSettings';
import { SettingsSelect } from '../shared/SettingsListView';
import styles from './writing_settings.module.css';

export default function PageDirectionSettings({ settingKey, defaultDirection }) {
    const { t } = useTranslation();
    const value = useAppSettings((state) => state.settings[settingKey]);
    const updateSetting = useAppSettings((state) => state.updateSetting);
    return <div className={styles.editorOption}>
        <span className={styles.optionLabel}>{t('settings.specialEditor.pageDirection')}</span>
        <SettingsSelect label={t('settings.specialEditor.pageDirection')} value={value ?? defaultDirection}
            options={[
                { value: 'down', label: t('settings.specialEditor.pageDown') },
                { value: 'left', label: t('settings.specialEditor.pageLeft') },
            ]} onChange={(direction) => updateSetting(settingKey, direction)} />
    </div>;
}
