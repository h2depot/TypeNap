import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { getPageTextOffset } from '../Shared/pageFlow.js';

export const paperPaginationKey = new PluginKey('paperPagination');

export function createPaperDecorations(doc, layout) {
    if (!layout) return DecorationSet.empty;
    const result = [];
    for (const line of layout.lines) {
        const page = Math.floor(line.index / layout.capacity);
        if (!page) continue;
        const { x, y } = getPageTextOffset(page, layout);
        const attributes = { style: `position:relative;left:${x}px;top:${y}px;` };
        result.push(line.empty
            ? Decoration.node(line.from, line.to, attributes)
            : Decoration.inline(line.from, line.to, attributes));
    }
    return DecorationSet.create(doc, result);
}

export const PaperPagination = Extension.create({
    name: 'paperPagination',
    addProseMirrorPlugins() {
        return [new Plugin({
            key: paperPaginationKey,
            state: {
                init: () => DecorationSet.empty,
                apply(tr, previous) {
                    const layout = tr.getMeta(paperPaginationKey);
                    if (layout !== undefined) return createPaperDecorations(tr.doc, layout);
                    return previous.map(tr.mapping, tr.doc);
                },
            },
            props: { decorations: (state) => paperPaginationKey.getState(state) },
        })];
    },
});

// Measure a hidden, undecorated copy using the same fonts and native wrapping.
// A binary search finds each visual line without measuring every character.
export function measurePaperLines(doc, element, { bodyWidth, bodyHeight, lineHeight, isVertical }) {
    const computed = getComputedStyle(element);
    const mirror = document.createElement('div');
    for (const property of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing',
        'tabSize', 'whiteSpace', 'wordBreak', 'overflowWrap', 'lineBreak', 'textOrientation']) {
        mirror.style[property] = computed[property];
    }
    Object.assign(mirror.style, {
        position: 'fixed', left: '-100000px', top: '0', visibility: 'hidden', pointerEvents: 'none',
        lineHeight: `${lineHeight}px`, writingMode: isVertical ? 'vertical-rl' : 'horizontal-tb',
        width: isVertical ? 'max-content' : `${bodyWidth}px`, height: isVertical ? `${bodyHeight}px` : 'auto',
        direction: 'ltr', padding: '0', margin: '0', border: '0',
    });
    const paragraphs = [];
    doc.forEach((node, offset) => {
        const paragraph = document.createElement('p');
        Object.assign(paragraph.style, { margin: '0', padding: '0', font: 'inherit',
            minHeight: isVertical ? '0' : `${lineHeight}px`,
            minWidth: isVertical ? `${lineHeight}px` : '0' });
        paragraph.textContent = node.textContent || '\u200b';
        mirror.appendChild(paragraph);
        paragraphs.push({ paragraph, node, offset });
    });
    document.body.appendChild(mirror);
    const lines = [];
    let count = 0;
    try {
        for (const { paragraph, node, offset } of paragraphs) {
            const bounds = paragraph.getBoundingClientRect();
            const extent = isVertical ? bounds.width : bounds.height;
            const paragraphLines = Math.max(1, Math.round(extent / lineHeight));
            if (!node.textContent) {
                lines.push({ from: offset, to: offset + node.nodeSize, index: count, empty: true });
            } else {
                const boundaries = [0];
                for (const char of node.textContent) boundaries.push(boundaries.at(-1) + char.length);
                const range = document.createRange();
                const coordinate = (index) => {
                    range.setStart(paragraph.firstChild, boundaries[index]);
                    range.setEnd(paragraph.firstChild, boundaries[index + 1]);
                    const rect = range.getBoundingClientRect();
                    return isVertical ? -rect.right : rect.top;
                };
                const origin = coordinate(0);
                let start = 0;
                while (start < boundaries.length - 1) {
                    const current = coordinate(start);
                    let low = start + 1;
                    let high = boundaries.length - 1;
                    while (low < high) {
                        const middle = Math.floor((low + high) / 2);
                        if (coordinate(middle) - current < lineHeight / 2) low = middle + 1;
                        else high = middle;
                    }
                    lines.push({ from: offset + 1 + boundaries[start], to: offset + 1 + boundaries[low],
                        index: count + Math.round((current - origin) / lineHeight) });
                    start = low;
                }
            }
            count += paragraphLines;
        }
        return { lines, count };
    } finally {
        mirror.remove();
    }
}
