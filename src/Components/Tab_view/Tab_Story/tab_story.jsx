import { useState, useEffect, useCallback } from 'react';
import { useStore } from 'zustand';
import { useTranslation } from 'react-i18next';
import { useFileStore } from '../../../store/fileStore';
import { useStoryStore } from '../../../store/storyStore';
import TabStoryNav from './tab_story_nav';
import TabStoryContents from './tab_story_contents';
import TabStoryOverview from './tab_story_overview';
import FlowViewDialog from './FlowViewDialog';
import FlowViewBoundary from './FlowViewBoundary';
import FlowViewLoading from './FlowViewLoading';
import Architecture from '../../Architecture/Architecture.jsx';
import { recordFlowDiagnostic } from '../../../utils/flowDiagnostics.js';
import { flowViewNameError } from '../../FlowDesignSystem/flowViewState.js';
import { getFlowStoryStore, attachFlowStore } from '../../FlowDesignSystem/flowPersistence.js';
import FlowPersistenceStatus from './FlowPersistenceStatus.jsx';
import { useToastStore } from '../../../store/toastStore';
import styles from './tab_story.module.css';

export default function Tab_Story({ story_name, isActive = true }) {
    const { t } = useTranslation();
    const { storyList, getStoryInfo } = useFileStore();
    const { workspaces, initWorkspace, updateStoryInfo } = useStoryStore();
    const workspace = workspaces[story_name];
    const [view, setView] = useState('contents');
    const [sessionStore] = useState(() => getFlowStoryStore(story_name));
    const persistence = useStore(sessionStore);
    const { session, dispatch: dispatchSession } = persistence;
    useEffect(() => {
        const detach = attachFlowStore(sessionStore);
        if (sessionStore.getState().status !== 'ready') void sessionStore.getState().initialize().catch(() => {});
        return detach;
    }, [sessionStore]);
    const flowViews = session.views;
    const editFlowView = useCallback((id, update) => dispatchSession({ type: 'edit', id, update }).histories[id], [dispatchSession]);
    const [flowDialog, setFlowDialog] = useState(null);
    const [openedFlowViews, setOpenedFlowViews] = useState([]);
    const openFlowView = nextView => {
        if (nextView !== 'roadmap' && (persistence.status !== 'ready' || persistence.blocked)) return;
        recordFlowDiagnostic('open-view', { viewType: nextView === 'roadmap' ? 'roadmap' : flowViews.find(entry => entry.id === nextView)?.type });
        if (nextView !== 'roadmap') {
            dispatchSession({ type: 'open', id: nextView });
            setOpenedFlowViews(current => current.includes(nextView) ? current : [...current, nextView]);
        }
        setView(nextView);
    };
    const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
    const [isTitleDialogOpen, setIsTitleDialogOpen] = useState(false);
    const reorderViews = (activeId, overId) => {
        dispatchSession({ type: 'reorder', id: activeId, overId });
    };
    const addFlowViewDialog = type => {
        if (persistence.status !== 'ready' || persistence.blocked) return;
        const base = type === 'graph' ? 'GraphMap' : 'Tabular';
        let name = base;
        let suffix = 2;
        while (flowViewNameError(flowViews, name, type)) name = `${base} ${suffix++}`;
        setFlowDialog({ mode: 'create', type, name });
    };
    const confirmFlowView = dialog => {
        const created = dialog.mode === 'create' ? { id: `${dialog.type}-${crypto.randomUUID()}`, type: dialog.type, name: dialog.name } : null;
        const previous = sessionStore.getState().session;
        const next = dispatchSession(created ? { type: 'create', view: created }
            : { type: dialog.mode === 'rename' ? 'rename' : 'remove', id: dialog.id, name: dialog.name });
        if (next === previous) {
            useToastStore.getState().addToast(t('story.views.changeFailed'), 'error');
            return;
        }
        setFlowDialog(null);
        if (created) openFlowView(created.id);
        if (dialog.mode === 'delete') {
            setOpenedFlowViews(current => current.filter(id => id !== dialog.id));
            if (view === dialog.id) setView('contents');
        }
    };
    useEffect(() => {
        const add = () => { if (isActive) { setView('contents'); setIsAddDialogOpen(true); } };
        window.addEventListener('open-add-episode-dialog', add);
        return () => window.removeEventListener('open-add-episode-dialog', add);
    }, [isActive]);
    useEffect(() => {
        if (!workspace) {
            initWorkspace(story_name, []);

            getStoryInfo(story_name).then((storyInfo) => {
                updateStoryInfo(story_name, storyInfo);
            }).catch((err) => {
                console.error(t("story.files.fetchFailed"), err);
            });
        }
    }, [story_name, workspace, initWorkspace, getStoryInfo, updateStoryInfo]);

    useEffect(() => {
        const storyInfo = storyList.find((story) => story.story_name === story_name);
        if (!storyInfo) return;

        if (!useStoryStore.getState().workspaces[story_name]) {
            initWorkspace(
                story_name,
                storyInfo.chapters ?? storyInfo.files ?? [],
                storyInfo.char_cnt ?? 0,
                storyInfo
            );
        }
        updateStoryInfo(story_name, storyInfo);
    }, [storyList, story_name, initWorkspace, updateStoryInfo]);


    if (!workspace) return <div>{t('common.loading')}</div>;
    return <div className={styles.container}>
        <TabStoryNav story_name={story_name} workspace={workspace} view={view}
            flowViews={flowViews} onAddView={addFlowViewDialog}
            onReorderViews={reorderViews}
            onViewAction={(mode, entry) => {
                if (persistence.status !== 'ready' || persistence.blocked) return;
                if (mode !== 'duplicate') { setFlowDialog({ ...entry, mode }); return; }
                try {
                    const previous = sessionStore.getState().session;
                    const next = dispatchSession({ type: 'duplicate', id: entry.id });
                    if (next === previous) throw new Error('View no longer exists');
                    openFlowView(next.views.at(-1).id);
                } catch {
                    useToastStore.getState().addToast(t('story.views.changeFailed'), 'error');
                }
            }}
            onAddContent={() => { setView('contents'); setIsAddDialogOpen(true); }}
            onOverview={() => setView('overview')} onContents={() => setView('contents')}
            onFlowView={openFlowView} />
        <div className={styles.flowPersistenceBody}>
        <FlowPersistenceStatus state={persistence} isActive={isActive} />
        <div className={styles.flowPersistenceContent} inert={persistence.blocked || persistence.status !== 'ready'}>
        <div className={styles.contentPane} hidden={view !== 'overview'}>
            <TabStoryOverview story_name={story_name} workspace={workspace} isActive={isActive}
                isTitleDialogOpen={isTitleDialogOpen} onCloseTitleDialog={() => setIsTitleDialogOpen(false)} />
        </div>
        <div className={styles.contentPane} hidden={view !== 'contents'}>
            <TabStoryContents story_name={story_name} workspace={workspace} isActive={isActive}
                isAddDialogOpen={isAddDialogOpen} setIsAddDialogOpen={setIsAddDialogOpen} />
        </div>
        <div className={styles.contentPane} hidden={view !== 'roadmap'}>
            <Architecture key={story_name} active={isActive && view === 'roadmap' && !flowDialog}
                contents={workspace.contentsList ?? []} />
        </div>
        {openedFlowViews.length > 0 && <FlowViewBoundary key={story_name} hidden={!openedFlowViews.includes(view)}>
            <FlowViewLoading key={story_name} view={view} mountedViews={openedFlowViews}
                storyName={story_name} session={session} onViewAction={editFlowView} isActive={isActive && !flowDialog} hidden={!openedFlowViews.includes(view)} />
        </FlowViewBoundary>}
        {flowDialog && isActive && <FlowViewDialog key={`${flowDialog.mode}:${flowDialog.id ?? flowDialog.type}`}
            dialog={flowDialog} views={flowViews} onClose={() => setFlowDialog(null)} onConfirm={confirmFlowView} />}
        </div></div>
    </div>;
}
