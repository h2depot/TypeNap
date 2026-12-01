import assert from 'node:assert/strict';
import test from 'node:test';
import { getSchema } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import { history, undo } from '@tiptap/pm/history';
import { PlainStarterKit, PlainParagraph, textToDocument, documentToText } from '../Shared/plainTextEditor.js';
import { PaperPagination, paperPaginationKey } from './pagination.js';

const schema = getSchema([PlainStarterKit, PlainParagraph]);

test('flow changes preserve text, blank paragraphs, selection and undo history', () => {
    const [plugin] = PaperPagination.config.addProseMirrorPlugins.call({});
    let state = EditorState.create({ schema, doc: schema.nodeFromJSON(textToDocument('あ\n\n🐑')),
        plugins: [history(), plugin] });
    state = state.apply(state.tr.insertText('い', 2));
    const original = documentToText(state.doc);
    const selection = state.selection.toJSON();
    const lines = [];
    state.doc.forEach((paragraph, offset, index) => lines.push({
        from: offset + (paragraph.textContent ? 1 : 0),
        to: offset + paragraph.nodeSize - (paragraph.textContent ? 1 : 0),
        index, empty: !paragraph.textContent,
    }));
    for (const direction of ['down', 'left', 'down']) {
        state = state.apply(state.tr.setMeta(paperPaginationKey, {
            lines, width: 600, height: 800, capacity: 1, lineHeight: 24, direction,
        }));
        assert.equal(documentToText(state.doc), original);
        assert.deepEqual(state.selection.toJSON(), selection);
        const decorations = paperPaginationKey.getState(state).find();
        assert.equal(decorations.length, 2);
        assert.match(decorations[0].type.attrs.style, direction === 'down' ? /top:808px/ : /left:-632px/);
    }
    assert.equal(undo(state, (tr) => { state = state.apply(tr); }), true);
    assert.equal(documentToText(state.doc), 'あ\n\n🐑');
});

test('leaving the paper editor removes display decorations without editing content', () => {
    const [plugin] = PaperPagination.config.addProseMirrorPlugins.call({});
    let state = EditorState.create({ schema, doc: schema.nodeFromJSON(textToDocument('本文')), plugins: [plugin] });
    state = state.apply(state.tr.setMeta(paperPaginationKey, null));
    assert.equal(paperPaginationKey.getState(state).find().length, 0);
    assert.equal(documentToText(state.doc), '本文');
});
