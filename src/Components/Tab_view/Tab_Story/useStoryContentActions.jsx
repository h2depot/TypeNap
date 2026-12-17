import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke } from '@tauri-apps/api/core';
import { contentId, contentsInfo } from '../../../store/contentsInfo.js';
import { useTabStore } from '../../../store/tabStore';
import { useFileStore } from '../../../store/fileStore';
import { useStoryStore } from '../../../store/storyStore';
import { useTxtStore } from '../../../store/txtStore';
import { useToastStore } from '../../../store/toastStore';
import { duplicateContent } from '../../../store/duplication.js';
import { TN_Dialog, TN_Button, TN_TextField, TN_Dropdown, TN_Slider } from '../../TNDesignSystem';
import BackupPreview from '../../JSONBox/BackupPreview';
import styles from './tab_story.module.css';

// Both file lists and the navigation use the same operations and confirmations.
export default function useStoryContentActions({ story_name, workspace, isActive }) {
    const { t } = useTranslation();
    const { renameWorkTabs, removeWorkTabs } = useTabStore();
    const { getStoryInfo, deleteTxt } = useFileStore();
    const { updateStoryInfo } = useStoryStore();
    const files = workspace?.contentsList ?? [];

    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [isFileRenameDialogOpen, setIsFileRenameDialogOpen] = useState(false);
    const [renameTargetFile, setRenameTargetFile] = useState("");
    const [editFileName, setEditFileName] = useState("");
    const renameErrorId = useId();

    const [isRestoreDialogOpen, setIsRestoreDialogOpen] = useState(false);
    const [restoreTargetFile, setRestoreTargetFile] = useState("");
    const [backupHistory, setBackupHistory] = useState([]);
    const [restoreGenerationIndex, setRestoreGenerationIndex] = useState(0);
    const [restoreSliderValue, setRestoreSliderValue] = useState(0);

    const normalizedRename = editFileName.trim().toLowerCase();
    const renameNameExists = normalizedRename !== '' && files.some(info => (
        contentId(info) !== contentId(renameTargetFile) && info.name.trim().toLowerCase() === normalizedRename
    ));

    const handleDelete = async () => {
        if (!deleteTarget) return;

        const info = contentsInfo(deleteTarget);

        try {
            await deleteTxt(info);
            removeWorkTabs(info);
            useTxtStore.getState().removeWorkspace(contentId(info));
            setIsDeleteDialogOpen(false);
            setDeleteTarget(null);
            const storyInfo = await getStoryInfo(story_name);
            updateStoryInfo(story_name, storyInfo);
        } catch (error) {
            console.error("Deletion failed", error);
        }
    };

    const handleUpdateTxtName = async (info, newFileName) => {
        if (renameNameExists) return;
        const oldFileName = info.name;
        const nextFileName = newFileName.trim();
        if (!nextFileName || oldFileName === nextFileName) {
            setIsFileRenameDialogOpen(false);
            setRenameTargetFile("");
            setEditFileName("");
            return;
        }

        try {
            const renamed = await useTxtStore.getState().renameContent(info, nextFileName);
            renameWorkTabs(renamed);


            const storyInfo = await getStoryInfo(story_name);
            updateStoryInfo(story_name, storyInfo);
            setIsFileRenameDialogOpen(false);
            setRenameTargetFile("");
            setEditFileName("");
        } catch (error) {
            console.error("Text name update failed", error);
        }
    }

    const handleOpenRestoreDialog = async (value) => {
        try {
            const info = contentsInfo(value);
            const history = await invoke("get_backup_history", {
                contentsInfo: info
            });
            if (!history || history.length === 0) {
                useToastStore.getState().addToast(t("story.restore.noHistory"), "error");
                return;
            }
            setBackupHistory(history);
            const latestHistoryIndex = history.length - 1;
            setRestoreGenerationIndex(history[latestHistoryIndex]?.generationIndex ?? 0);
            setRestoreSliderValue(latestHistoryIndex);
            setRestoreTargetFile(info);
            setIsRestoreDialogOpen(true);
        } catch (error) {
            console.error("Failed to fetch backup history", error);
            useToastStore.getState().addToast(t("story.restore.historyFailed", { error: String(error) }), "error");
        }
    };

    const handleRestoreConfirm = async () => {
        if (!restoreTargetFile || backupHistory.length === 0) return;

        const selectedHistory = backupHistory[restoreSliderValue];
        if (!selectedHistory) return;

        try {
            await invoke("increment_backup", {
                contentsInfo: restoreTargetFile,
            });

            await invoke(restoreTargetFile.content_type === "txt" ? "save_document_content" : "save_json_content", {
                contentsInfo: restoreTargetFile,
                content: restoreTargetFile.content_type === "txt" ? selectedHistory.content : JSON.parse(selectedHistory.content)
            });

            const workspaceId = contentId(restoreTargetFile);
            if (useTxtStore.getState().workspaces[workspaceId]) {
                await useTxtStore.getState().loadContent(restoreTargetFile);
            }

            useToastStore.getState().addToast(t("story.restore.success", { name: restoreTargetFile.name }), "success");
            setIsRestoreDialogOpen(false);
            setRestoreTargetFile("");
            setBackupHistory([]);
            setRestoreGenerationIndex(0);
        } catch (error) {
            console.error("Failed to restore backup", error);
            useToastStore.getState().addToast(t("story.restore.failed"), "error");
        }
    };

    const backupGenerations = backupHistory.reduce((generations, item, historyIndex) => {
        const generationIndex = item.generationIndex ?? 0;
        let generation = generations.find((entry) => entry.generationIndex === generationIndex);
        if (!generation) {
            generation = {
                generationIndex,
                entries: []
            };
            generations.push(generation);
        }
        generation.entries.push({ historyIndex, item });
        return generations;
    }, []);

    const selectedGeneration = backupGenerations.find(
        (generation) => generation.generationIndex === restoreGenerationIndex
    ) ?? backupGenerations[backupGenerations.length - 1];
    const selectedGenerationEntries = selectedGeneration?.entries ?? [];
    const selectedGenerationPosition = Math.max(
        0,
        selectedGenerationEntries.findIndex((entry) => entry.historyIndex === restoreSliderValue)
    );
    const selectedHistory = backupHistory[restoreSliderValue];
    const generationOptions = backupGenerations.map((generation) => ({
        value: generation.generationIndex,
        label: t("story.restore.generationOption", { current: generation.generationIndex + 1, total: backupGenerations.length })
    }));

    const handleRestoreGenerationChange = (generationIndex) => {
        const nextGenerationIndex = Number(generationIndex);
        const nextGeneration = backupGenerations.find(
            (generation) => generation.generationIndex === nextGenerationIndex
        );
        setRestoreGenerationIndex(nextGenerationIndex);
        if (nextGeneration?.entries.length) {
            setRestoreSliderValue(nextGeneration.entries[nextGeneration.entries.length - 1].historyIndex);
        }
    };

    return { menu: info => [
            {
                label: t("story.actions.restoreBackup"),
                onClick: () => handleOpenRestoreDialog(info)
            },
            {
                label: t("common.rename"),
                onClick: () => {
                    setRenameTargetFile(info);
                    setEditFileName(info.name);
                    setIsFileRenameDialogOpen(true);
                }
            },
            {
                label: t("common.duplicate"),
                onClick: () => duplicateContent(info).catch(error => {
                    console.error('Content duplication failed', error);
                })
            },
            {
                label: t("common.delete"),
                isDanger: true,
                onClick: () => {
                    setDeleteTarget(info);
                    setIsDeleteDialogOpen(true);
                }
            }
        ], dialogs: <>
            <TN_Dialog
                isOpen={isActive && isDeleteDialogOpen}
                onClose={() => {
                    setIsDeleteDialogOpen(false);
                    setDeleteTarget(null);
                }}
                title={t("common.deleteConfirmation")}
            >
                <p style={{ marginTop: 0, color: 'var(--tn-text)' }}>
                    {t("story.files.deleteMessage", { name: deleteTarget?.name })}
                </p>
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '24px', gap: '12px' }}>
                    <TN_Button
                        variant="secondary"
                        onClick={() => {
                            setIsDeleteDialogOpen(false);
                            setDeleteTarget(null);
                        }}
                    >
                        {t("common.cancel")}
                    </TN_Button>
                    <TN_Button
                        variant="danger"
                        onClick={handleDelete}
                    >
                        {t("common.delete")}
                    </TN_Button>
                </div>
            </TN_Dialog>

            <TN_Dialog
                isOpen={isActive && isFileRenameDialogOpen}
                onClose={() => {
                    setIsFileRenameDialogOpen(false);
                    setRenameTargetFile("");
                    setEditFileName("");
                }}
                title={t("story.files.renameTitle")}
            >
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        handleUpdateTxtName(renameTargetFile, editFileName);
                    }}
                    style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}
                >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <label style={{
                            fontSize: '14px',
                            fontWeight: 'var(--font-weight-ui)',
                            color: 'var(--tn-text)',
                            opacity: 0.8
                        }}>
                            {t("story.files.renameLabel")}
                        </label>
                        <TN_TextField
                            value={editFileName}
                            onChange={(e) => setEditFileName(e.target.value)}
                            placeholder={t("story.files.renamePlaceholder")}
                            aria-invalid={renameNameExists}
                            aria-describedby={renameNameExists ? renameErrorId : undefined}
                            autoFocus
                        />
                        {renameNameExists && <div id={renameErrorId} role="alert" style={{ color: '#d9534f', fontSize: '13px' }}>
                            {t('story.files.duplicateName')}
                        </div>}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '8px' }}>
                        <TN_Button
                            type="button"
                            onClick={(e) => {
                                e.preventDefault();
                                setIsFileRenameDialogOpen(false);
                                setRenameTargetFile("");
                                setEditFileName("");
                            }}
                            variant="secondary"
                        >
                            {t("common.cancel")}
                        </TN_Button>
                        <TN_Button
                            type="submit"
                            variant="proceed"
                            disabled={editFileName.trim() === "" || renameNameExists}
                        >
                            {t("common.change")}
                        </TN_Button>
                    </div>
                </form>
            </TN_Dialog>

            <TN_Dialog
                isOpen={isActive && isRestoreDialogOpen}
                onClose={() => {
                    setIsRestoreDialogOpen(false);
                    setRestoreTargetFile("");
                    setBackupHistory([]);
                    setRestoreGenerationIndex(0);
                }}
                title={t("story.restore.title", { name: restoreTargetFile.name })}
                maxWidth="600px"
                bodyStyle={{
                    height: 'min(680px, calc(100dvh - 180px))',
                    maxHeight: 'none',
                    boxSizing: 'border-box',
                    overflow: 'hidden',
                    display: 'flex',
                    flexDirection: 'column',
                    minHeight: 0,
                }}
            >
                {backupHistory.length > 0 && (
                    <div className={styles.restoreLayout}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                            <span style={{ fontSize: '14px', opacity: 0.8, color: 'var(--tn-text)' }}>
                                {t("story.restore.generationLabel")}
                            </span>
                            <TN_Dropdown
                                options={generationOptions}
                                value={selectedGeneration?.generationIndex ?? restoreGenerationIndex}
                                onChange={handleRestoreGenerationChange}
                                placeholder={t("story.restore.generationPlaceholder")}
                            />
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontSize: '14px', opacity: 0.8, color: 'var(--tn-text)' }}>
                                {t("story.restore.generation", { current: selectedGenerationPosition + 1, total: selectedGenerationEntries.length })}
                            </span>
                            <span style={{ fontSize: '14px', fontWeight: 'var(--font-weight-ui)', color: 'var(--tn-text)' }}>
                                {selectedHistory?.timestamp === 0
                                    ? t("story.restore.unknownDate")
                                    : new Date(selectedHistory.timestamp * 1000).toLocaleString()}
                            </span>
                        </div>
                        {selectedGenerationEntries.length > 1 && (
                            <div style={{ marginTop: '24px', marginBottom: '24px' }}>
                                <TN_Slider
                                    key={selectedGeneration?.generationIndex ?? restoreGenerationIndex}
                                    min={0}
                                    max={selectedGenerationEntries.length - 1}
                                    defaultValue={selectedGenerationPosition}
                                    onChange={(val) => {
                                        const nextEntry = selectedGenerationEntries[val];
                                        if (nextEntry) {
                                            setRestoreSliderValue(nextEntry.historyIndex);
                                        }
                                    }}
                                />
                            </div>
                        )}
                        <div style={{
                            padding: '12px',
                            background: 'var(--tn-hover-bg)',
                            borderRadius: '8px',
                            border: '1px solid var(--tn-border-light)',
                            flex: '1 1 0',
                            minHeight: 0,
                            overflowY: 'auto',
                            whiteSpace: restoreTargetFile.content_type === 'txt' ? 'pre-wrap' : 'normal',
                            overflowWrap: 'anywhere',
                            fontSize: '14px',
                            lineHeight: 1.6,
                            color: 'var(--tn-text)'
                        }}>
                            {selectedHistory?.content
                                ? restoreTargetFile.content_type === 'txt'
                                    ? selectedHistory.content
                                    : <BackupPreview content={selectedHistory.content} title={restoreTargetFile.name} />
                                : <span style={{ opacity: 0.5 }}>{t("story.restore.noContent")}</span>}
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '16px' }}>
                            <TN_Button
                                variant="secondary"
                                onClick={() => {
                                    setIsRestoreDialogOpen(false);
                                    setRestoreTargetFile("");
                                    setBackupHistory([]);
                                    setRestoreGenerationIndex(0);
                                }}
                            >
                                {t("common.cancel")}
                            </TN_Button>
                            <TN_Button
                                variant="proceed"
                                onClick={handleRestoreConfirm}
                            >
                                {t("story.restore.submit")}
                            </TN_Button>
                        </div>
                    </div>
                )}
            </TN_Dialog>
    </> };
}
