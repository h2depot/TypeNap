import { getManuscriptPaperGeometry } from '../../../../../Tab_view/Tab_Work/TextBox_Manuscript/layout';

// Keep the preview and writing surface on the same paper proportions.
export function getManuscriptPaperLayout(pageSize = 400, showFishTail = true) {
    const height = 280;
    const geometry = getManuscriptPaperGeometry(pageSize, showFishTail);
    const width = height * geometry.paperWidthUnits / geometry.paperHeightUnits;

    // Fit every format inside the same 396 x 280 preview, keeping the divider fixed.
    const scale = Math.min(1, 396 / width);
    return { width: width * scale, height: height * scale };
}
