import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PenNib } from '../../../../assets/IconList';
import { getPaperColor } from '../../../../Constants/paperColors';
import { useAppSettings } from '../../../../store/saving/appSettings';
import { SettingsRow } from '../shared/SettingsListView';
import EditorSettingsDialog from './EditorSettingsDialog';
import DefaultEditor from './Editors/DefaultEditor';
import ManuscriptEditor from './Editors/ManuscriptEditor';
import PaperEditor from './Editors/PaperEditor';
import { getPaperFormat } from './Editors/PaperEditor/formats';
import styles from './writing_settings.module.css';

const editorComponents = { none: DefaultEditor, manuscript: ManuscriptEditor, paper: PaperEditor };

export default function WritingEditorSettings() {
    const { t } = useTranslation();
    const [isOpen, setIsOpen] = useState(false);
    const settings = useAppSettings(state => state.settings);
    const updateSetting = useAppSettings(state => state.updateSetting);
    const editor = Object.hasOwn(editorComponents, settings.specialEditor) ? settings.specialEditor : 'none';
    const Editor = editorComponents[editor];
    const options = ['none', 'manuscript', 'paper'].map(value => ({ value, label: t(`settings.specialEditor.${value}`) }));
    const summary = [t(`settings.specialEditor.${editor}`)];
    if (editor === 'manuscript') {
        const count = [200, 400, 600].includes(settings.manuscriptPageSize) ? settings.manuscriptPageSize : 400;
        summary.push(t('settings.specialEditor.pageCharacters', { count }),
            t(settings.manuscriptTitlePosition === 'inside' ? 'settings.specialEditor.titleInside' : 'settings.specialEditor.titleOutside'));
    } else if (editor === 'paper') {
        summary.push(getPaperFormat(settings.paperFormat).name,
            t(`settings.specialEditor.paperColors.${getPaperColor(settings.paperColor).value}`));
    } else {
        summary.push(t(settings.defaultEditorLineCount ? 'settings.editorSettings.lineNumbersOn' : 'settings.editorSettings.lineNumbersOff'));
    }

    return <>
        <SettingsRow icon={<PenNib size={20} />} title={t('settings.editorSettings.writingTitle')}
            description={summary.join(' · ')} onClick={() => setIsOpen(true)} dialog />
        {isOpen && <EditorSettingsDialog title={t('settings.editorSettings.writingTitle')} value={editor}
            options={options} onChange={value => updateSetting('specialEditor', value)} onClose={() => setIsOpen(false)}>
            <div className={styles.editorLayout}><Editor /></div>
        </EditorSettingsDialog>}
    </>;
}
