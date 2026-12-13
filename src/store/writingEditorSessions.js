import { Editor } from '@tiptap/core';

// One live editor per UUID; only the visible host mounts its EditorContent.
// The ProseMirror document, selection and undo history survive moving hosts.
const editors = new Map();
export function getWritingEditor(id, options) {
    let editor = editors.get(id);
    if (!editor || editor.isDestroyed) {
        editor = new Editor(options);
        editors.set(id, editor);
    }
    return editor;
}
export function destroyWritingEditor(id) {
    const editor = editors.get(id);
    if (editor && !editor.isDestroyed) editor.destroy();
    editors.delete(id);
}
