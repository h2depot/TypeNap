import { useEffect } from 'react';
import { listen } from '@tauri-apps/api/event';
import { useTxtStore } from './txtStore';
import { useAppSettings } from './saving/appSettings';
import { useFileStore } from './fileStore';
import { useStoryStore } from './storyStore';
import { startDocumentAutosave } from './documentAutosave.js';
import { flushAllFlowViews } from '../Components/FlowDesignSystem/flowPersistence.js';

async function savePendingDocuments() {
    const state = useTxtStore.getState();
    const dirty = Object.entries(state.workspaces).filter(([, doc]) => doc.isEdited && !doc.isLoading && !doc.loadError);
    const results = await Promise.allSettled(dirty.map(([id]) => state.saveContent(id, { silent: true, automatic: true })));
    const stories = [...new Set(dirty.map(([, doc]) => doc.story_name))];
    await Promise.allSettled(stories.map(async story => {
        const info = await useFileStore.getState().getStoryInfo(story);
        useStoryStore.getState().updateStoryInfo(story, info);
    }));
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
}

// Shared sessions keep saving even when another tab or editor is visible.
export default function DocumentSessionController() {
    useEffect(() => {
        const stopAutosave = startDocumentAutosave({ documents: useTxtStore, settings: useAppSettings,
            save: async id => {
                const doc = useTxtStore.getState().workspaces[id];
                await useTxtStore.getState().saveContent(id, { silent: true, automatic: true });
                if (doc) {
                    const info = await useFileStore.getState().getStoryInfo(doc.story_name);
                    useStoryStore.getState().updateStoryInfo(doc.story_name, info);
                }
            } });
        const save = () => { void Promise.all([savePendingDocuments(), flushAllFlowViews({ automatic: true })])
            .catch(error => console.error('Battery save failed', error)); };
        let active = true, unlisten;
        listen('battery-low', () => {
            const { settings } = useAppSettings.getState();
            if (active && settings.autoSave !== false && settings.batterySave !== false) save();
        })
            .then(stop => { if (active) unlisten = stop; else stop(); }).catch(error => console.error('Battery listener failed', error));
        return () => { active = false; stopAutosave(); unlisten?.(); };
    }, []);
    return null;
}
