import { Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Paragraph from '@tiptap/extension-paragraph';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

// Keep the existing .txt contract: one paragraph represents one line.
export const PlainParagraph = Paragraph.extend({
    content: 'text*',
    whitespace: 'pre',
    addKeyboardShortcuts() {
        return { 'Shift-Enter': () => this.editor.commands.splitBlock() };
    },
});

export const PlainStarterKit = StarterKit.configure({
    paragraph: false, hardBreak: false, heading: false, blockquote: false,
    bulletList: false, orderedList: false, listItem: false, listKeymap: false,
    bold: false, italic: false, strike: false, underline: false, code: false,
    codeBlock: false, horizontalRule: false, link: false, trailingNode: false,
});

export function textToDocument(text) {
    return {
        type: 'doc',
        content: text.replace(/\r\n?/g, '\n').split('\n').map((line) => ({
            type: 'paragraph',
            ...(line ? { content: [{ type: 'text', text: line }] } : {}),
        })),
    };
}

export function documentToText(doc) {
    return doc.textBetween(0, doc.content.size, '\n');
}

// Render the hint in the empty paragraph so it shares the caret's font,
// line box and writing direction without adding text to the document.
export const PlainTextPlaceholder = Extension.create({
    name: 'plainTextPlaceholder',
    addOptions() { return { placeholder: () => '' }; },
    addProseMirrorPlugins() {
        const options = this.options;
        return [new Plugin({
            props: {
                decorations(state) {
                    const paragraph = state.doc.firstChild;
                    if (state.doc.childCount !== 1 || paragraph?.content.size !== 0) return DecorationSet.empty;
                    const placeholder = typeof options.placeholder === 'function'
                        ? options.placeholder() : options.placeholder;
                    return DecorationSet.create(state.doc, [Decoration.node(0, paragraph.nodeSize, {
                        'data-placeholder': placeholder,
                    })]);
                },
            },
        })];
    },
});

export const PlainTextClipboard = Extension.create({
    name: 'plainTextClipboard',
    onCreate() {
        this.editor.setOptions({
            editorProps: {
                ...this.editor.options.editorProps,
                clipboardTextSerializer: (slice) => slice.content.textBetween(0, slice.content.size, '\n'),
                handlePaste: (_view, event) => {
                    if (!event.clipboardData) return false;
                    event.preventDefault();
                    this.editor.commands.insertContent(textToDocument(event.clipboardData.getData('text/plain')).content);
                    return true;
                },
            },
        });
    },
});
