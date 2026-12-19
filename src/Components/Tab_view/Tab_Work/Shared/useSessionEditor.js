import { useId, useLayoutEffect, useRef, useState } from 'react';
import { getWritingEditor, destroyWritingEditor } from '../../../../store/writingEditorSessions.js';

export function useSessionEditor(id, options, preview = false) {
    const { onUpdate, onSelectionUpdate, onTransaction, ...configuration } = options;
    // A Story preview and the selected Work tab can show the same UUID. A
    // separate read-only instance keeps the preview from moving its live view.
    const previewId = `preview:${useId()}`;
    // Cache by hook ID as well: StrictMode can invoke a state initializer twice.
    const [editor] = useState(() => getWritingEditor(preview ? previewId : id,
        preview ? { ...configuration, editable: false } : configuration));
    const mounted = useRef(false);
    useLayoutEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            // StrictMode immediately reconnects the same instance.
            if (preview) queueMicrotask(() => { if (!mounted.current) destroyWritingEditor(previewId); });
        };
    }, [editor, preview, previewId]);
    useLayoutEffect(() => {
        editor.setOptions({ editorProps: configuration.editorProps });
        const bindings = { update: onUpdate, selectionUpdate: onSelectionUpdate, transaction: onTransaction };
        for (const [event, handler] of Object.entries(bindings)) if (handler) editor.on(event, handler);
        return () => { for (const [event, handler] of Object.entries(bindings)) if (handler) editor.off(event, handler); };
    });
    return editor;
}
