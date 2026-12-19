import { useAppSettings } from '../../../../../../store/saving/appSettings';
import EditorDetailsPanel from '../../EditorDetailsPanel';
import Preview from './Preview';
import DetailsSettings from './DetailsSettings';

export default function PaperEditor() {
    const fontSize = useAppSettings((state) => state.settings.fontSize);
    const paperFormat = useAppSettings((state) => state.settings.paperFormat) ?? 'a4';
    const paperColor = useAppSettings((state) => state.settings.paperColor) ?? 'white';
    const showUnderlines = useAppSettings((state) => state.settings.paperUnderlines) ?? false;
    const showLineCount = useAppSettings((state) => state.settings.paperLineCount) ?? false;

    return (
        <>
            <Preview fontSize={fontSize} paperFormat={paperFormat} paperColor={paperColor} showUnderlines={showUnderlines} showLineCount={showLineCount} />
            <EditorDetailsPanel><DetailsSettings /></EditorDetailsPanel>
        </>
    );
}
