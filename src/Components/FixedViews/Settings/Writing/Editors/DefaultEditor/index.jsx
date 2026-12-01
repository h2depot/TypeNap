import Preview from './Preview';
import DetailsSettings from './DetailsSettings';
import EditorDetailsPanel from '../../EditorDetailsPanel';
import { useAppSettings } from '../../../../../../store/saving/appSettings';

export default function DefaultEditor() {
    const fontSize = useAppSettings((state) => state.settings.fontSize);
    const writingFont = useAppSettings((state) => state.settings.writingFont);
    const showLineCount = useAppSettings((state) => state.settings.defaultEditorLineCount) ?? false;
    return (
        <>
            <Preview fontSize={fontSize} writingFont={writingFont} showLineCount={showLineCount} />
            <EditorDetailsPanel><DetailsSettings /></EditorDetailsPanel>
        </>
    );
}
