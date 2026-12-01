export const normalizePageDirection = (value, fallback = 'down') => value === 'left' || value === 'down' ? value : fallback;

export function getPageFlow({ width, height, pages, direction, gap = 32 }) {
    const down = direction === 'down';
    return {
        width: down ? width : pages * width + (pages - 1) * gap,
        height: down ? pages * height + (pages - 1) * gap : height,
        pagePosition: (page) => ({ right: down ? 0 : page * (width + gap), top: down ? page * (height + gap) : 0 }),
    };
}

// Move fragments from the native continuous text flow onto physical sheets.
// No page breaks or display-only whitespace are inserted into the saved text.
export function getPageTextOffset(page, { width, height, capacity, lineHeight, direction, isVertical, gap = 32 }) {
    const consumed = page * capacity * lineHeight;
    if (isVertical) return direction === 'down'
        ? { x: consumed, y: page * (height + gap) }
        : { x: consumed - page * (width + gap), y: 0 };
    return direction === 'down'
        ? { x: 0, y: page * (height + gap) - consumed }
        : { x: -page * (width + gap), y: -consumed };
}
