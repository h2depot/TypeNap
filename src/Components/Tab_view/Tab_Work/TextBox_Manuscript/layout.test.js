import assert from 'node:assert/strict';
import test from 'node:test';
import { getSchema } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import { history, undo } from '@tiptap/pm/history';
import { PlainStarterKit, PlainParagraph, textToDocument, documentToText } from '../Shared/plainTextEditor.js';
import { fitManuscriptCell, getManuscriptLayout, getManuscriptPaperGeometry } from './layout.js';
import { ManuscriptLayout, manuscriptLayoutKey } from './manuscriptLayout.js';

const schema = getSchema([PlainStarterKit, PlainParagraph]);
const doc = (text) => schema.nodeFromJSON(textToDocument(text));
const settings = { specialEditor: 'manuscript', manuscriptPageSize: 400 };

test('the whole sheet, outside title and all twenty rows fit narrow and short workspaces', () => {
    for (const size of [200, 400, 600]) {
        for (const fishTail of [true, false]) {
            const geometry = getManuscriptPaperGeometry(size, fishTail);
            for (const [width, height] of [[260, 180], [400, 300], [900, 500]]) {
                for (const fontSize of [12, 16, 24]) {
                    const cell = fitManuscriptCell(geometry, fontSize, width, height);
                    assert.ok(geometry.paperWidthUnits * cell <= width + 1e-8);
                    assert.ok(geometry.paperHeightUnits * cell <= height + 1e-8);
                    assert.ok(geometry.marginX >= 1.7, 'outside title is inside the sheet');
                    assert.ok(geometry.marginY >= 0);
                    assert.ok(geometry.marginY + 20 < geometry.paperHeightUnits);
                }
            }
        }
    }
});

test('every sheet and its margins remain inside the scrollable document bounds', () => {
    for (const size of [200, 400, 600]) {
        for (const fishTail of [true, false]) {
            const layout = getManuscriptLayout(doc('あ'.repeat(1500)), {
                ...settings, manuscriptPageSize: size, manuscriptFishTail: fishTail,
            });
            const lastSheetLeft = (layout.pages - 1) * layout.stepUnits;
            assert.equal(lastSheetLeft + layout.paperWidthUnits, layout.widthUnits);
            assert.ok(layout.marginX + layout.gridUnits <= layout.paperWidthUnits);
            assert.ok(layout.stepUnits > layout.paperWidthUnits);
            const expectedRatio = size === 200 ? (fishTail ? 220 / 280 : 182 / 257)
                : size === 400 ? 396 / 280 : 594 / 280;
            assert.ok(Math.abs(layout.paperWidthUnits / layout.paperHeightUnits - expectedRatio) < 1e-8);
        }
    }
});

test('all page sizes paginate without clipping text at a full column or sheet', () => {
    for (const size of [200, 400, 600]) {
        const config = { ...settings, manuscriptPageSize: size };
        assert.equal(getManuscriptLayout(doc('あ'.repeat(size)), config).pages, 1);
        const overflow = getManuscriptLayout(doc('あ'.repeat(size + 1)), config);
        assert.equal(overflow.pages, 2);
        assert.equal(overflow.gutters.find((g) => g.kind === 'page').pos, size + 1);
        assert.equal(getManuscriptLayout(doc('あ'.repeat(size) + '\n'), config).pages, 2);
    }
});

test('inside title reserves one column only on the first sheet', () => {
    const config = { ...settings, manuscriptTitlePosition: 'inside' };
    assert.equal(getManuscriptLayout(doc('あ'.repeat(380)), config).pages, 1);
    const layout = getManuscriptLayout(doc('あ'.repeat(381)), config);
    assert.equal(layout.pages, 2);
    assert.equal(layout.gutters.filter((g) => g.kind === 'title').length, 1);
    assert.equal(layout.gutters.find((g) => g.kind === 'page').pos, 381);
});

test('fish tails occupy the middle gutter and never affect saved text', () => {
    const source = doc('あ'.repeat(201));
    assert.equal(getManuscriptLayout(source, settings).gutters.find((g) => g.kind === 'fish').pos, 201);
    const plain = getManuscriptLayout(source, { ...settings, manuscriptFishTail: false });
    assert.equal(plain.gutters.length, 0);
    assert.equal(documentToText(source), 'あ'.repeat(201));
});

test('emoji offsets and empty paragraphs survive pagination', () => {
    const text = '🐑'.repeat(200) + '\n\n終';
    const layout = getManuscriptLayout(doc(text), settings);
    assert.equal(layout.gutters.find((g) => g.kind === 'fish').pos, 403);
    assert.equal(documentToText(doc(text)), text);
    assert.equal(getManuscriptLayout(doc('\n'.repeat(20)), settings).pages, 2);
});

test('changing layouts preserves selection, text and undo history', () => {
    const [plugin] = ManuscriptLayout.config.addProseMirrorPlugins.call({});
    let state = EditorState.create({ schema, doc: doc('原文'), plugins: [history(), plugin] });
    state = state.apply(state.tr.insertText('追記', 3));
    const selection = state.selection.toJSON();
    for (const specialEditor of ['manuscript', 'paper', 'none', 'manuscript']) {
        state = state.apply(state.tr.setMeta(manuscriptLayoutKey, { ...settings, specialEditor }));
        assert.deepEqual(state.selection.toJSON(), selection);
        assert.equal(documentToText(state.doc), '原文追記');
    }
    assert.equal(undo(state, (tr) => { state = state.apply(tr); }), true);
    assert.equal(documentToText(state.doc), '原文');
});

test('downward manuscript fragments cover all text across sheets including Unicode and blank lines', () => {
    const source = doc('🐑'.repeat(425) + '\n\n末尾');
    const layout = getManuscriptLayout(source, { ...settings, manuscriptPageDirection: 'down' });
    assert.equal(layout.pages, 2);
    assert.deepEqual(layout.segments.slice(0, 2), [
        { from: 1, to: 801, page: 0 }, { from: 801, to: 851, page: 1 },
    ]);
    assert.equal(layout.emptyParagraphs.length, 1);
    assert.equal(layout.emptyParagraphs[0].page, 1);
    const [plugin] = ManuscriptLayout.config.addProseMirrorPlugins.call({});
    let state = EditorState.create({ schema, doc: source, plugins: [plugin] });
    for (const manuscriptPageDirection of ['down', 'left', 'down']) {
        state = state.apply(state.tr.setMeta(manuscriptLayoutKey, { ...settings, manuscriptPageDirection }));
        assert.equal(documentToText(state.doc), documentToText(source));
        const offsets = manuscriptLayoutKey.getState(state).decorations.find()
            .filter((decoration) => decoration.type.attrs?.style);
        assert.equal(offsets.length, manuscriptPageDirection === 'down' ? 3 : 0);
    }
});

test('paragraphs starting a new sheet reserve its margins outside the text line box', () => {
    for (const size of [200, 400, 600]) {
        for (const fishTail of [true, false]) {
            for (const titlePosition of ['inside', 'outside']) {
                for (const direction of ['left', 'down']) {
                    // Short and empty paragraphs reproduce the reported typing
                    // case, including Latin input and Japanese IME commits.
                    const text = Array.from({ length: size / 20 * 3 }, (_, i) => ['j', 'あ', '', '🐑'][i % 4]).join('\n');
                    const source = doc(text);
                    const config = { ...settings, manuscriptPageSize: size,
                        manuscriptFishTail: fishTail, manuscriptTitlePosition: titlePosition,
                        manuscriptPageDirection: direction };
                    const layout = getManuscriptLayout(source, config);
                    const [plugin] = ManuscriptLayout.config.addProseMirrorPlugins.call({});
                    let state = EditorState.create({ schema, doc: source, plugins: [plugin] });
                    state = state.apply(state.tr.setMeta(manuscriptLayoutKey, config));
                    const decorations = manuscriptLayoutKey.getState(state).decorations.find();
                    const pageGutters = layout.gutters.filter((gutter) => gutter.kind === 'page');
                    assert.ok(pageGutters.length >= 2);
                    for (const gutter of pageGutters) {
                        const node = decorations.find((item) => item.from === gutter.paragraphFrom &&
                            item.type.attrs?.['data-manuscript-gutter']);
                        assert.ok(node, 'page margins belong to the paragraph, not an inline spacer');
                        assert.equal(node.to, gutter.paragraphTo);
                        assert.match(node.type.attrs.style, /padding-block-start:/);
                        assert.ok(Math.abs(gutter.units + layout.pageUnits - layout.stepUnits) < 1e-8);
                    }
                    assert.equal(documentToText(state.doc), text);
                }
            }
        }
    }
});

test('page breaks inside long paragraphs keep inline gaps separate from paragraph margins', () => {
    const layout = getManuscriptLayout(doc('あ'.repeat(801)), settings);
    const pageGutters = layout.gutters.filter((gutter) => gutter.kind === 'page');
    assert.deepEqual(pageGutters.map((gutter) => gutter.pos), [401, 801]);
    assert.ok(pageGutters.every((gutter) => gutter.paragraphFrom === undefined));
});
