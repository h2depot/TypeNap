import Preview from './Preview';
import DetailsSettings from './DetailsSettings';
import EditorDetailsPanel from '../../EditorDetailsPanel';
import { useAppSettings } from '../../../../../../store/saving/appSettings';

export default function ManuscriptEditor() {
    const savedPageSize = useAppSettings((state) => state.settings.manuscriptPageSize);
    const pageSize = [200, 400, 600].includes(savedPageSize) ? savedPageSize : 400;
    const showFishTail = useAppSettings((state) => state.settings.manuscriptFishTail) ?? true;
    const titlePosition = useAppSettings((state) => state.settings.manuscriptTitlePosition) === 'inside' ? 'inside' : 'outside';
    return (
        <>
            <Preview pageSize={pageSize} showFishTail={showFishTail} titlePosition={titlePosition} />
            <EditorDetailsPanel><DetailsSettings /></EditorDetailsPanel>
        </>
    );
}
