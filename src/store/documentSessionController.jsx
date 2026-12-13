import { useEffect } from 'react';
import { listen } from '@tauri-apps/api/event';
import { useTxtStore } from './txtStore';
import { useAppSettings } from './saving/appSettings';
import { useFileStore } from './fileStore';
import { useStoryStore } from './storyStore';

export async function saveDocumentSessions(storyName) {
    const state = useTxtStore.getState();
    const dirty = Object.entries(state.workspaces).filter(([, doc]) => doc.isEdited && !doc.isLoading && !doc.loadError
        && (!storyName || doc.story_name === storyName));
    const results = await Promise.allSettled(dirty.map(([id]) => state.saveContent(id)));
    const stories = [...new Set(dirty.map(([, doc]) => doc.story_name))];
    await Promise.allSettled(stories.map(async story => {
        const info = await useFileStore.getState().getStoryInfo(story);
        useStoryStore.getState().updateStoryInfo(story, info);
    }));
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
}

// One autosave clock and battery listener for every document, regardless of host.
export default function DocumentSessionController() {
    useEffect(() => {
        const save = () => { void saveDocumentSessions().catch(error => console.error('Autosave failed', error)); };
        const interval = setInterval(() => { if (useAppSettings.getState().settings.autoSave !== false) save(); }, 5 * 60 * 1000);
        let active = true, unlisten;
        listen('battery-low', () => { if (active && useAppSettings.getState().settings.batterySave !== false) save(); })
            .then(stop => { if (active) unlisten = stop; else stop(); }).catch(error => console.error('Battery listener failed', error));
        return () => { active = false; clearInterval(interval); unlisten?.(); };
    }, []);
    return null;
}
