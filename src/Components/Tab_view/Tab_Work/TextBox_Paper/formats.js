export const PAPER_FORMATS = [
    { id: 'a3', name: 'A3', widthMm: 297, heightMm: 420 },
    { id: 'a4', name: 'A4', widthMm: 210, heightMm: 297 },
    { id: 'a5', name: 'A5', widthMm: 148, heightMm: 210 },
    { id: 'b5', name: 'B5', widthMm: 182, heightMm: 257 },
    { id: 'letter', name: 'US Letter', widthMm: 215.9, heightMm: 279.4 },
    { id: 'legal', name: 'US Legal', widthMm: 215.9, heightMm: 355.6 },
];

export function getPaperFormat(id) {
    return PAPER_FORMATS.find((format) => format.id === id) || PAPER_FORMATS[1];
}

export function getPaperDimensions(format) {
    return { width: format.widthMm * 96 / 25.4, height: format.heightMm * 96 / 25.4 };
}

export function getPaperPreviewScale(format, availableWidth, availableHeight) {
    const { width, height } = getPaperDimensions(format);
    return Math.max(0, Math.min(availableWidth / width, availableHeight / height));
}
