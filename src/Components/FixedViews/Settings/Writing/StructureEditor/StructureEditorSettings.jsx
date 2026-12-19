import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BluePrint } from '../../../../../assets/IconList';
import { SettingsRow } from '../../shared/SettingsListView';
import EditorSettingsDialog from '../EditorSettingsDialog';
import EditorDetailsPanel from '../EditorDetailsPanel';
import StructureEditorPreview from './StructureEditorPreview';
import styles from '../writing_settings.module.css';
import { useAppSettings } from '../../../../../store/saving/appSettings';
import DetailsSettings from './DetailsSettings';
import { getPaperColor } from '../../../../../Constants/paperColors';
import { getPaperFormat } from '../Editors/PaperEditor/formats';

export default function StructureEditorSettings() {
    const { t } = useTranslation();
    const [isOpen, setIsOpen] = useState(false);
    const [contentType, setContentType] = useState('character');
    const settings = useAppSettings(state => state.settings);
    const editor = settings.structureEditor === 'paper' ? 'paper' : 'default';
    const updateSetting = useAppSettings(state => state.updateSetting);
    const options = [{ value: 'default', label: t('settings.specialEditor.none') }, { value: 'paper', label: t('settings.specialEditor.paper') }];
    const summary = [options.find(option => option.value === editor).label];
    if (editor === 'paper') {
        summary.push(getPaperFormat(settings.structurePaperFormat).name,
            t(`settings.specialEditor.paperColors.${getPaperColor(settings.structurePaperColor).value}`));
    }

    return (
        <>
            <SettingsRow icon={<BluePrint size={20} />} title={t('settings.editorSettings.structureTitle')}
                description={summary.join(' · ')} onClick={() => setIsOpen(true)} dialog />
            {isOpen && <EditorSettingsDialog title={t('settings.editorSettings.structureTitle')} value={editor}
                options={options} onChange={value => updateSetting('structureEditor', value)} onClose={() => setIsOpen(false)}>
                <div className={`${styles.editorLayout} ${editor === 'paper' ? styles.structureEditorLayout : styles.previewOnly}`}>
                    <StructureEditorPreview contentType={contentType} onContentTypeChange={setContentType} />
                    {editor === 'paper' && <EditorDetailsPanel>
                        <DetailsSettings />
                    </EditorDetailsPanel>}
                </div>
            </EditorSettingsDialog>}
        </>
    );
}
