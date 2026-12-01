import assert from 'node:assert/strict';
import test from 'node:test';
import { getSchema } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import { history, undo, redo } from '@tiptap/pm/history';
import { PlainStarterKit, PlainParagraph, textToDocument, documentToText } from './plainTextEditor.js';
import { SearchHighlight, searchHighlightKey } from './searchHighlight.js';
import { shortcuts, isShortcutAvailable } from '../../../../InputEvent/shortcuts.js';

const schema = getSchema([PlainStarterKit, PlainParagraph]);
const commands = SearchHighlight.config.addCommands.call({});

function manuscript(text, query, activeIndex = 0) {
    let state = EditorState.create({
        schema,
        doc: schema.nodeFromJSON(textToDocument(text)),
        plugins: [history(), ...SearchHighlight.config.addProseMirrorPlugins.call({
            options: { match: 'match', active: 'active' },
        })],
    });
    state = state.apply(state.tr.setMeta(searchHighlightKey, { query, activeIndex }));
    const dispatch = tr => { state = state.apply(tr); };
    return {
        text: () => documentToText(state.doc),
        search: () => searchHighlightKey.getState(state),
        replace(replacement, all = false) {
            const tr = state.tr;
            const result = commands.replaceTextBoxSearch(replacement, all)({ state, tr, dispatch });
            if (result) dispatch(tr);
            return result;
        },
        undo: () => undo(state, dispatch),
        redo: () => redo(state, dispatch),
        type(text) { dispatch(state.tr.insertText(text)); },
    };
}

test('single replacement changes only the active match and advances', () => {
    const doc = manuscript('猫 犬 猫 猫', '猫', 1);
    doc.replace('羊');
    assert.equal(doc.text(), '猫 犬 羊 猫');
    assert.equal(doc.search().activeIndex, 1);
    doc.replace('鳥');
    assert.equal(doc.text(), '猫 犬 羊 鳥');
    assert.equal(doc.search().activeIndex, 0);
});

test('replace all uses the existing case-insensitive literal search', () => {
    const doc = manuscript('Cat cat CAT [cat] a.* a.*', 'cat');
    doc.replace('$&<b>', true);
    assert.equal(doc.text(), '$&<b> $&<b> $&<b> [$&<b>] a.* a.*');
    assert.equal(doc.search().matches.length, 0);
    const symbols = manuscript('a.* aZZ a.*', 'a.*');
    symbols.replace('x', true);
    assert.equal(symbols.text(), 'x aZZ x');
});

test('empty replacement deletes matches including an entire document', () => {
    const doc = manuscript('猫猫', '猫');
    doc.replace('', true);
    assert.equal(doc.text(), '');
    assert.equal(doc.search().matches.length, 0);
    assert.ok(doc.undo());
    assert.equal(doc.text(), '猫猫');
});

test('replace all does not recursively replace newly inserted matches', () => {
    const doc = manuscript('a a a', 'a');
    doc.replace('aa', true);
    assert.equal(doc.text(), 'aa aa aa');
    assert.equal(doc.search().matches.length, 6);
});

test('a single replacement advances past matches inside the inserted text', () => {
    const doc = manuscript('a a', 'a');
    doc.replace('aa');
    assert.equal(doc.text(), 'aa a');
    assert.equal(doc.search().activeIndex, 2);
});

test('paragraph boundaries, blank lines and newline replacements preserve text', () => {
    const doc = manuscript('前猫\n犬後\n猫\n犬', '猫\n犬');
    doc.replace('羊\n\n鳥', true);
    assert.equal(doc.text(), '前羊\n\n鳥後\n羊\n\n鳥');
    assert.ok(doc.undo());
    assert.equal(doc.text(), '前猫\n犬後\n猫\n犬');
    const deletion = manuscript('前猫\n犬後', '猫\n犬');
    deletion.replace('');
    assert.equal(deletion.text(), '前後');
    const boundary = manuscript('前\n\n後\n', '\n');
    boundary.replace('-', true);
    assert.equal(boundary.text(), '前--後-');
});

test('whitespace and emoji can be replaced without trimming or offset errors', () => {
    const spaces = manuscript('猫  犬 猫', ' ');
    spaces.replace('_', true);
    assert.equal(spaces.text(), '猫__犬_猫');
    const emoji = manuscript('🐑猫🐑\n🐑', '🐑');
    emoji.replace('羊', true);
    assert.equal(emoji.text(), '羊猫羊\n羊');
});

test('no query or no matches never changes content or undo history', () => {
    for (const query of ['', '犬']) {
        const doc = manuscript('猫', query);
        assert.equal(doc.replace('羊', true), false);
        assert.equal(doc.text(), '猫');
        assert.equal(doc.undo(), false);
    }
});

test('replace all is a single undo step, separate from previous typing', () => {
    const doc = manuscript('猫 猫', '猫');
    doc.type('前');
    const before = doc.text();
    doc.replace('羊', true);
    assert.equal(doc.text(), before.replaceAll('猫', '羊'));
    assert.ok(doc.undo());
    assert.equal(doc.text(), before);
    assert.ok(doc.redo());
    assert.equal(doc.text(), before.replaceAll('猫', '羊'));
});

test('Ctrl+H targets only the current work tab and respects modal/IME guards', () => {
    const shortcut = shortcuts.find(item => item.id === 'replace');
    assert.equal(shortcut.keys, 'ctrl+h');
    const state = { appMode: 'workspace', tabsList: [{ type: 'work' }], selectedIndex: 0 };
    assert.equal(isShortcutAvailable(shortcut, state), true);
    assert.equal(isShortcutAvailable(shortcut, state, { isComposing: true }), false);
    assert.equal(isShortcutAvailable(shortcut, state, { overlayOpen: true }), false);
    assert.equal(isShortcutAvailable(shortcut, { ...state, appMode: 'settings' }), false);
    assert.equal(isShortcutAvailable(shortcut, { ...state, tabsList: [{ type: 'search' }] }), false);
});
