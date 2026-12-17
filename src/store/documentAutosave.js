// One timer per shared document session, independent of its visible editor host.
export function startDocumentAutosave({ documents, settings, save, delay = 750 }) {
    const timers = new Map();
    const attempted = new Map();
    let enabled = false;
    const cancel = id => { clearTimeout(timers.get(id)?.timer); timers.delete(id); };
    const reconcile = () => {
        const nextEnabled = settings.getState().isReady && settings.getState().settings.autoSave !== false;
        if (nextEnabled !== enabled) attempted.clear();
        enabled = nextEnabled;
        const workspaces = documents.getState().workspaces;
        for (const id of timers.keys()) {
            const doc = workspaces[id];
            if (!enabled || !doc?.isEdited || doc.isLoading || doc.loadError) cancel(id);
        }
        for (const [id, doc] of Object.entries(workspaces)) {
            if (!doc.isEdited) attempted.delete(id);
            if (!enabled || !doc.isEdited || doc.isLoading || doc.loadError || doc.isSaving) continue;
            if (attempted.get(id) === doc.content || timers.get(id)?.content === doc.content) continue;
            cancel(id);
            timers.set(id, { content: doc.content, timer: setTimeout(() => {
                timers.delete(id);
                const current = documents.getState().workspaces[id];
                if (!current?.isEdited || current.isSaving || !enabled) return;
                attempted.set(id, current.content);
                void save(id).catch(error => console.error('Document autosave failed', error));
            }, delay) });
        }
    };
    const stopDocuments = documents.subscribe(reconcile);
    const stopSettings = settings.subscribe(reconcile);
    reconcile();
    return () => { stopDocuments(); stopSettings(); for (const id of timers.keys()) cancel(id); };
}
