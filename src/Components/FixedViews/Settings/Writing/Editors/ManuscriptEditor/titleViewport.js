// The title column has 18 visible cells after its two-cell top margin.
// Offsets use UTF-16 for textarea selections; visible cells use Unicode code points.
export function getTitleViewport(title, cursorOffset, previousStart = 0, visibleCells = 18) {
    const characters = Array.from(title);
    const cursor = Array.from(title.slice(0, cursorOffset)).length;
    let start = Math.max(0, Math.min(previousStart, Math.max(0, characters.length - visibleCells)));
    if (cursor < start) start = cursor;
    if (cursor > start + visibleCells) start = cursor - visibleCells;

    let offset = characters.slice(0, start).join('').length;
    const visible = characters.slice(start, start + visibleCells).map((character) => {
        const entry = { character, offset };
        offset += character.length;
        return entry;
    });

    return { start, visible, cursorCell: cursor - start };
}
