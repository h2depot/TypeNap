import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { documentToText, textToDocument } from './plainTextEditor.js';

export const searchHighlightKey = new PluginKey('textBoxSearch');

export function findSearchMatches(doc, query) {
    if (!query) return [];
    // Paragraph boundaries occupy two ProseMirror positions but one text newline.
    const positions = [];
    doc.forEach((node, offset) => {
        for (let index = 0; index < node.textContent.length; index++) {
            positions.push(offset + 1 + index);
        }
        positions.push(offset + 1 + node.textContent.length);
    });
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return Array.from(documentToText(doc).matchAll(new RegExp(escaped, 'gi')), (match) => ({
        from: positions[match.index],
        to: positions[match.index + match[0].length],
    }));
}

export function createSearchState(doc, query, activeIndex, classes) {
    const matches = findSearchMatches(doc, query);
    const index = Math.min(activeIndex, Math.max(0, matches.length - 1));
    const decorations = [];
    matches.forEach((match, matchIndex) => {
        doc.nodesBetween(match.from, match.to, (node, pos) => {
            if (node.isText) {
                decorations.push(Decoration.inline(Math.max(pos, match.from), Math.min(pos + node.nodeSize, match.to), {
                    class: matchIndex === index ? classes.active : classes.match,
                }));
            }
        });
    });
    return { query, activeIndex: index, matches, decorations: DecorationSet.create(doc, decorations) };
}

export const SearchHighlight = Extension.create({
    name: 'textBoxSearch',
    addOptions() { return { match: '', active: '' }; },
    addCommands() {
        return {
            setTextBoxSearch: (query, activeIndex = 0) => ({ tr, dispatch }) => {
                if (dispatch) tr.setMeta(searchHighlightKey, { query, activeIndex });
                return true;
            },
            replaceTextBoxSearch: (replacement, all = false) => ({ state, tr, dispatch }) => {
                const search = searchHighlightKey.getState(state);
                if (!search?.matches.length) return false;
                if (!dispatch) return true;

                const targets = all ? search.matches : [search.matches[search.activeIndex]];
                const replacementDoc = state.schema.nodeFromJSON(textToDocument(replacement));
                // Open paragraph edges preserve the surrounding text, including when
                // inserting newlines or deleting a match across paragraph boundaries.
                const slice = replacementDoc.slice(1, replacementDoc.content.size - 1);
                closeHistory(tr);
                for (const { from, to } of [...targets].reverse()) {
                    tr.replaceRange(from, to, slice);
                }
                const nextPosition = tr.mapping.map(targets[0].to, 1);
                const remaining = findSearchMatches(tr.doc, search.query);
                const nextIndex = all ? 0 : Math.max(0, remaining.findIndex(match => match.from >= nextPosition));
                const next = remaining[nextIndex];
                tr.setMeta(searchHighlightKey, { query: search.query, activeIndex: nextIndex });
                tr.setSelection(next
                    ? TextSelection.create(tr.doc, next.from, next.to)
                    : TextSelection.near(tr.doc.resolve(nextPosition)));
                tr.scrollIntoView();
                return true;
            },
        };
    },
    addProseMirrorPlugins() {
        const classes = this.options;
        return [new Plugin({
            key: searchHighlightKey,
            state: {
                init: (_, state) => createSearchState(state.doc, '', 0, classes),
                apply: (tr, previous) => {
                    const search = tr.getMeta(searchHighlightKey);
                    return search || tr.docChanged
                        ? createSearchState(tr.doc, search?.query ?? previous.query, search?.activeIndex ?? previous.activeIndex, classes)
                        : previous;
                },
            },
            props: { decorations: (state) => searchHighlightKey.getState(state).decorations },
        })];
    },
});
