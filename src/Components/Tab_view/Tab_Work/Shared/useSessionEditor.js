import { useLayoutEffect, useState } from 'react';
import { getWritingEditor } from '../../../../store/writingEditorSessions.js';

export function useSessionEditor(id, options) {
    const { onUpdate, onSelectionUpdate, onTransaction, ...configuration } = options;
    const [editor] = useState(() => getWritingEditor(id, configuration));
    useLayoutEffect(() => {
        editor.setOptions({ editorProps: configuration.editorProps });
        const bindings = { update: onUpdate, selectionUpdate: onSelectionUpdate, transaction: onTransaction };
        for (const [event, handler] of Object.entries(bindings)) if (handler) editor.on(event, handler);
        return () => { for (const [event, handler] of Object.entries(bindings)) if (handler) editor.off(event, handler); };
    });
    return editor;
}
