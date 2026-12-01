import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { getManuscriptLayout } from './layout.js';

export const manuscriptLayoutKey = new PluginKey('manuscriptLayout');

function decorations(doc, settings) {
    if (settings.specialEditor !== 'manuscript') return DecorationSet.empty;
    const layout = getManuscriptLayout(doc, settings);
    const result = [];
    const paragraphGutters = new Map();
    for (const { pos, units, kind, paragraphFrom, paragraphTo } of layout.gutters) {
        // A whole-column spacer at a paragraph boundary otherwise shares a
        // browser line box with its trailing break and can shift the next sheet.
        if (paragraphFrom !== undefined) {
            const previous = paragraphGutters.get(paragraphFrom);
            paragraphGutters.set(paragraphFrom, { to: paragraphTo, units: (previous?.units ?? 0) + units });
            continue;
        }
        result.push(Decoration.widget(pos, () => {
            const spacer = document.createElement('span');
            spacer.dataset.manuscriptSpacer = kind;
            spacer.contentEditable = 'false';
            spacer.setAttribute('aria-hidden', 'true');
            spacer.style.cssText = `display:inline-block;inline-size:calc(20 * var(--cell));block-size:calc(${units} * var(--cell));font-size:0;line-height:0;letter-spacing:0;vertical-align:middle;pointer-events:none;`;
            return spacer;
        }, { side: -1, key: `${pos}-${units}-${kind}`, ignoreSelection: true }));
    }
    for (const [from, { to, units }] of paragraphGutters) {
        result.push(Decoration.node(from, to, {
            'data-manuscript-gutter': 'true',
            style: `box-sizing:content-box;padding-block-start:calc(${units} * var(--cell));`,
        }));
    }
    if (settings.manuscriptPageDirection === 'down') {
        const attributes = (page) => ({ style: `position:relative;left:calc(${page * layout.stepUnits} * var(--cell));top:calc(${page * (layout.paperHeightUnits + 2.8)} * var(--cell));` });
        for (const segment of layout.segments) {
            if (segment.page) result.push(Decoration.inline(segment.from, segment.to, attributes(segment.page)));
        }
        for (const paragraph of layout.emptyParagraphs) {
            if (paragraph.page) result.push(Decoration.node(paragraph.from, paragraph.to, attributes(paragraph.page)));
        }
    }
    return DecorationSet.create(doc, result);
}

export const ManuscriptLayout = Extension.create({
    name: 'manuscriptLayout',
    addProseMirrorPlugins() {
        return [new Plugin({
            key: manuscriptLayoutKey,
            state: {
                init: () => ({ settings: {}, decorations: DecorationSet.empty }),
                apply(tr, previous) {
                    const settings = tr.getMeta(manuscriptLayoutKey) ?? previous.settings;
                    if (!tr.docChanged && settings === previous.settings) return previous;
                    return { settings, decorations: decorations(tr.doc, settings) };
                },
            },
            props: { decorations: (state) => manuscriptLayoutKey.getState(state).decorations },
        })];
    },
});
