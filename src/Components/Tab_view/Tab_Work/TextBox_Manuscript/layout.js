// Shared with the settings preview. Dimensions are in cell units, so resizing
// scales the paper, margins, grid and editable surface together.
export function getManuscriptPaperGeometry(pageSize = 400, fishTail = true) {
    const columns = pageSize / 20;
    const ratio = pageSize === 200 ? (fishTail ? 220 / 280 : 182 / 257)
        : (pageSize === 600 ? 594 / 280 : 396 / 280);
    const halfUnits = columns / 2 + (columns / 2 - 1) * .4;
    const gridUnits = halfUnits * 2 + (fishTail ? 2 : .4);
    const paperWidthUnits = Math.max(gridUnits / .82, 25 * ratio);
    const paperHeightUnits = paperWidthUnits / ratio;
    const pageUnits = gridUnits + .4;
    const stepUnits = paperWidthUnits + 2.8;
    return { gridUnits, paperWidthUnits, paperHeightUnits, pageUnits, stepUnits,
        marginX: (paperWidthUnits - gridUnits) / 2,
        marginY: (paperHeightUnits - 20) / 2 };
}

export function fitManuscriptCell(geometry, fontSize, width, height) {
    return Math.max(0, Math.min(fontSize / .7,
        Math.max(0, width) / geometry.paperWidthUnits,
        Math.max(0, height) / geometry.paperHeightUnits));
}

// All offsets are UTF-16 (ProseMirror); cell counts use Unicode characters.
export function getManuscriptLayout(doc, settings = {}) {
    const pageSize = [200, 400, 600].includes(settings.manuscriptPageSize) ? settings.manuscriptPageSize : 400;
    const columns = pageSize / 20;
    const fishTail = settings.manuscriptFishTail ?? true;
    const insideTitle = settings.manuscriptTitlePosition === 'inside';
    const geometry = getManuscriptPaperGeometry(pageSize, fishTail);
    let column = insideTitle ? 1 : 0;
    const gutters = [];
    const segments = [];
    const emptyParagraphs = [];
    if (insideTitle) gutters.push({ pos: 1, units: 1.4, kind: 'title', paragraphFrom: 0, paragraphTo: doc.firstChild.nodeSize });

    const addGutter = (pos, currentColumn, paragraph) => {
        if (!currentColumn) return;
        const anchor = paragraph ? { paragraphFrom: paragraph.from, paragraphTo: paragraph.to } : {};
        if (currentColumn % columns === 0) gutters.push({ pos, units: geometry.stepUnits - geometry.pageUnits, kind: 'page', ...anchor });
        else if (fishTail && currentColumn % columns === columns / 2) gutters.push({ pos, units: 1.6, kind: 'fish', ...anchor });
    };
    doc.forEach((paragraph, offset) => {
        const chars = Array.from(paragraph.textContent);
        let pos = offset + 1;
        if (!chars.length) emptyParagraphs.push({ from: offset, to: offset + paragraph.nodeSize, page: Math.floor(column / columns) });
        addGutter(pos, column, { from: offset, to: offset + paragraph.nodeSize });
        let segment;
        chars.forEach((char, index) => {
            if (index > 0 && index % 20 === 0) {
                column += 1;
                addGutter(pos, column);
            }
            const page = Math.floor(column / columns);
            if (!segment || segment.page !== page) {
                segment = { from: pos, to: pos, page };
                segments.push(segment);
            }
            pos += char.length;
            segment.to = pos;
        });
        column += 1;
    });
    const pages = Math.max(1, Math.ceil(column / columns));
    return { ...geometry, pageSize, columns, fishTail, insideTitle, gutters, pages, segments, emptyParagraphs,
        bodyWidthUnits: (pages - 1) * geometry.stepUnits + geometry.pageUnits,
        widthUnits: (pages - 1) * geometry.stepUnits + geometry.paperWidthUnits };
}
