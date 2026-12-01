import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BluePrint } from '../../../../../assets/IconList';
import { SettingsRow, SettingsSelect } from '../../shared/SettingsListView';
import EditorDetailsPanel from '../EditorDetailsPanel';
import StructureEditorPreview from './StructureEditorPreview';
import styles from '../writing_settings.module.css';
import { useAppSettings } from '../../../../../store/saving/appSettings';
import DetailsSettings from './DetailsSettings';

export default function StructureEditorSettings() {
    const { t } = useTranslation();
    const [contentType, setContentType] = useState('character');
    const editor = useAppSettings(state => state.settings.structureEditor) ?? 'default';
    const updateSetting = useAppSettings(state => state.updateSetting);

    return (
        <SettingsRow icon={<BluePrint size={20} />} title={t('settings.structureEditor.title')}
            control={<SettingsSelect label={t('settings.structureEditor.title')} value={editor} onChange={value => updateSetting('structureEditor', value)}
                options={[{ value: 'default', label: t('settings.specialEditor.none') }, { value: 'paper', label: t('settings.specialEditor.paper') }]} />}>
            <div className={styles.workspace}>
                <div className={`${styles.editorLayout} ${styles.structureEditorLayout}`}>
                    <StructureEditorPreview contentType={contentType} onContentTypeChange={setContentType} />
                    {editor === 'paper' && <EditorDetailsPanel>
                        <DetailsSettings />
                    </EditorDetailsPanel>}
                </div>
            </div>
        </SettingsRow>
    );
}
