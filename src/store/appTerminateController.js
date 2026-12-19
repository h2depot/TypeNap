import React, { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import TerminateAppDialog from "../Components/Dialog/TerminateAppDialog";
import { useTxtStore } from "./txtStore";
import { useStoryStore } from "./storyStore";
import i18next from "./languageController";
import { flushAllFlowViews, pendingFlowViews, waitForFlowSaves } from '../Components/FlowDesignSystem/flowPersistence.js';
import { useAppSettings } from './saving/appSettings';

const unsavedWorkFiles = () => {
    const { workspaces } = useTxtStore.getState();
    return Object.values(workspaces)
        .filter(workspace => workspace?.isEdited)
        .map(workspace => `${workspace.story_name} / ${workspace.title}`);
};

export default function AppTerminateController() {
    const [isOpen, setIsOpen] = useState(false);
    const [files, setFiles] = useState([]);
    useEffect(() => {
        const appWindow = getCurrentWindow();
        let unlisten;
        let active = true;
        let flushing = false;

        appWindow.onCloseRequested(async (event) => {
            if (flushing) { event.preventDefault(); return; }
            if (Object.values(useTxtStore.getState().workspaces).some(workspace => workspace.isSaving)) {
                event.preventDefault(); flushing = true;
                try { await useTxtStore.getState().waitForSaves(); }
                catch (error) { console.error('Failed to finish document saves', error); }
                finally { flushing = false; }
                if (active) await appWindow.close();
                return;
            }
            if (pendingFlowViews({ savingOnly: true }).length) {
                event.preventDefault(); flushing = true;
                try { await waitForFlowSaves(); }
                catch (error) { console.error('Failed to finish flow saves', error); }
                finally { flushing = false; }
                if (active) await appWindow.close();
                return;
            }
            if (useAppSettings.getState().settings.autoSave !== false && pendingFlowViews().length) {
                event.preventDefault(); flushing = true;
                try { await flushAllFlowViews(); }
                catch (error) {
                    setFiles([...unsavedWorkFiles(), ...pendingFlowViews().map(story => `${story} / ${i18next.t('workspaceTree.title')}`)]);
                    setIsOpen(true);
                    return;
                } finally { flushing = false; }
                if (active) await appWindow.close();
                return;
            }
            const pendingSynopsis = Object.values(useStoryStore.getState().workspaces)
                .some(workspace => workspace.synopsisIsSaving);
            if (pendingSynopsis) {
                event.preventDefault();
                flushing = true;
                try {
                    await useStoryStore.getState().waitForSynopsisSaves();
                } catch (error) {
                    console.error('Failed to finish synopsis saves before closing', error);
                } finally { flushing = false; }
                if (active) await appWindow.close();
                return;
            }
            const synopses = Object.entries(useStoryStore.getState().workspaces)
                .filter(([, workspace]) => workspace.synopsisIsEdited)
                .map(([name]) => `${name} / ${i18next.t('story.summary.synopsis')}`);
            const unsavedFiles = [...unsavedWorkFiles(), ...synopses,
                ...pendingFlowViews().map(story => `${story} / ${i18next.t('workspaceTree.title')}`)];
            if (unsavedFiles.length) {
                event.preventDefault();
                setFiles(unsavedFiles);
                setIsOpen(true);
            }
        }).then((dispose) => {
            if (active) unlisten = dispose;
            else dispose();
        });

        return () => {
            active = false;
            unlisten?.();
        };
    }, []);

    const terminate = async () => {
        setIsOpen(false);
        await getCurrentWindow().destroy();
    };

    return React.createElement(TerminateAppDialog, {
        isOpen,
        files,
        onCancel: () => setIsOpen(false),
        onTerminate: terminate,
    });
}
