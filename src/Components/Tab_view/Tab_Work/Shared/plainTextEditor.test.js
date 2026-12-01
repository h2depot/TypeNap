import assert from 'node:assert/strict';
import test from 'node:test';
import { getSchema } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import { PlainStarterKit, PlainParagraph, PlainTextPlaceholder, textToDocument, documentToText } from './plainTextEditor.js';

const schema = getSchema([PlainStarterKit, PlainParagraph]);

function editor(text, placeholder = () => 'インスピレーションをここに書き留めてください...') {
    const [plugin] = PlainTextPlaceholder.config.addProseMirrorPlugins.call({ options: { placeholder } });
    let state = EditorState.create({ schema, doc: schema.nodeFromJSON(textToDocument(text)), plugins: [plugin] });
    return {
        decorations: () => plugin.props.decorations(state).find(),
        text: () => documentToText(state.doc),
        type(text) { state = state.apply(state.tr.insertText(text)); },
        clear() { state = state.apply(state.tr.delete(1, state.doc.content.size - 1)); },
    };
}

test('empty manuscript hint decorates the caret paragraph without becoming saved text', () => {
    const doc = editor('');
    const [hint] = doc.decorations();
    assert.equal(hint.from, 0);
    assert.equal(hint.to, 2);
    assert.equal(hint.type.attrs['data-placeholder'], 'インスピレーションをここに書き留めてください...');
    assert.equal(doc.text(), '');
});

test('hint disappears on typing and returns after deleting all text', () => {
    const doc = editor('');
    doc.type('羊');
    assert.equal(doc.decorations().length, 0);
    assert.equal(doc.text(), '羊');
    doc.clear();
    assert.equal(doc.decorations().length, 1);
    assert.equal(doc.text(), '');
});

test('spaces and blank lines are actual manuscript content, not placeholder text', () => {
    for (const text of [' ', '\n', '\n\n', '本文\n']) {
        const doc = editor(text);
        assert.equal(doc.decorations().length, 0);
        assert.equal(doc.text(), text);
    }
});

test('changing the hint language leaves document and editor state intact', () => {
    let label = 'インスピレーション';
    const doc = editor('', () => label);
    assert.equal(doc.decorations()[0].type.attrs['data-placeholder'], label);
    label = 'Write your ideas here...';
    assert.equal(doc.decorations()[0].type.attrs['data-placeholder'], label);
    assert.equal(doc.text(), '');
});
