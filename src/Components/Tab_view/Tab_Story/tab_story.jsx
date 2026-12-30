import { useState, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import { useStore } from 'zustand';
import { useTranslation } from 'react-i18next';
import { useFileStore } from '../../../store/fileStore';
import { useStoryStore } from '../../../store/storyStore';
import TabStoryNav from './tab_story_nav';
import StoryFolderView from './StoryFolderView.jsx';
import useStoryNavigationActions from './useStoryNavigationActions.jsx';
import useStoryContentActions from './useStoryContentActions.jsx';
import StoryContentCreateDialog from './StoryContentCreateDialog.jsx';
import TabStoryOverview from './tab_story_overview';
import FlowViewDialog from './FlowViewDialog';
import FlowViewBoundary from './FlowViewBoundary';
import FlowViewLoading from './FlowViewLoading';
import { prepareFlowView } from './flowViewModule';
import { useHoverPreparation } from '../../../InputEvent/useHoverPreparation';
import DocumentEditorHost from '../Tab_Work/DocumentEditorHost.jsx';
import { reconcileNavigation, moveNavigation, resourceKey } from './workspaceTree.js';
import { useTabStore } from '../../../store/tabStore';
import { useTabViewStore } from '../../../store/tabViewStore';
import { contentTabProps } from '../../../store/contentsInfo.js';
import treeStyles from './workspaceTree.module.css';
import { recordFlowDiagnostic } from '../../../utils/flowDiagnostics.js';
import { flowViewNameError } from '../../FlowDesignSystem/flowViewState.js';
import { getFlowStoryStore, attachFlowStore } from '../../FlowDesignSystem/flowPersistence.js';
import FlowPersistenceStatus from './FlowPersistenceStatus.jsx';
import { useToastStore } from '../../../store/toastStore';
import styles from './tab_story.module.css';

export default function Tab_Story({ story_name, tabId, isActive = true, isVisible = isActive }) {
    const { t } = useTranslation();
    const { storyList, getStoryInfo } = useFileStore();
    const { workspaces, initWorkspace, updateStoryInfo } = useStoryStore();
    const workspace = workspaces[story_name];
    const [view, setView] = useState('root');
    const [catalogReady, setCatalogReady] = useState(false);
    const [newContentParent, setNewContentParent] = useState(null);
    const [newContentType, setNewContentType] = useState('txt');
    const [sessionStore] = useState(() => getFlowStoryStore(story_name));
    const persistence = useStore(sessionStore);
    const { session, dispatch: dispatchSession } = persistence;
    useEffect(() => {
        const detach = attachFlowStore(sessionStore);
        if (sessionStore.getState().status !== 'ready') void sessionStore.getState().initialize().catch(() => {});
        return detach;
    }, [sessionStore]);
    const flowViews = session.views;
    const nodes = useMemo(() => catalogReady ? reconcileNavigation(session.navigation ?? [], workspace?.contentsList ?? [], flowViews)
        : session.navigation ?? [], [session.navigation, workspace?.contentsList, flowViews, catalogReady]);
    const selectedNode = nodes.find(node => resourceKey(node) === view || `folder:${node.id}` === view);
    const selectedFlowView = flowViews.find(entry => entry.id === view);
    const viewLabel = !workspace ? t('common.loading')
        : view === 'overview' ? t('story.overview.title')
        : view === 'root' ? t('workspaceTree.title')
        : selectedNode?.kind === 'content' ? `${t(`story.files.filter.${selectedNode.contentsInfo.content_type}`)} · ${selectedNode.contentsInfo.name}`
        : selectedNode?.kind === 'folder' ? `${t('workspaceTree.folder')} · ${selectedNode.name}`
        : selectedFlowView?.name || t('common.loading');
    useLayoutEffect(() => {
        useTabViewStore.getState().setLabel(tabId, viewLabel);
    }, [tabId, viewLabel]);
    useLayoutEffect(() => () => {
        if (tabId) useTabViewStore.getState().removeLabel(tabId);
    }, [tabId]);
    const contentParentId = selectedNode?.kind === 'folder' ? selectedNode.id : selectedNode?.parentId ?? null;
    useEffect(() => {
        if (catalogReady && persistence.status === 'ready' && !selectedNode
            && (view.startsWith('content:') || view.startsWith('folder:'))) setView('root');
    }, [catalogReady, persistence.status, selectedNode, view]);
    useEffect(() => {
        let active = true;
        setCatalogReady(false);
        getStoryInfo(story_name).then(info => { if (active) { updateStoryInfo(story_name, info); setCatalogReady(true); } }).catch(() => {});
        return () => { active = false; };
    }, [story_name, getStoryInfo, updateStoryInfo]);
    const editFlowView = useCallback((id, update) => dispatchSession({ type: 'edit', id, update }).histories[id], [dispatchSession]);
    const [flowDialog, setFlowDialog] = useState(null);
    const [openedFlowViews, setOpenedFlowViews] = useState([]);
    const openFlowView = nextView => {
        if (persistence.status !== 'ready' || persistence.blocked) return;
        recordFlowDiagnostic('open-view', { viewType: flowViews.find(entry => entry.id === nextView)?.type });
        dispatchSession({ type: 'open', id: nextView });
        setOpenedFlowViews(current => current.includes(nextView) ? current : [...current, nextView]);
        setView(nextView);
    };
    const openResource = (node, separate = false) => {
        if (node.kind === 'content') {
            if (separate) useTabStore.getState().addTab('work', node.contentsInfo.name, contentTabProps(node.contentsInfo));
            else setView(resourceKey(node));
        } else if (node.kind === 'view') openFlowView(node.viewId);
        else setView(`folder:${node.id}`);
    };
    const openContent = info => openResource({ kind: 'content', contentsInfo: info });
    const contentCreated = info => {
        const current = sessionStore.getState().session;
        const next = reconcileNavigation(current.navigation ?? [], [...(workspace.contentsList ?? []).filter(item => item.access_id !== info.access_id), info], current.views);
        dispatchSession({ type: 'navigation', nodes: moveNavigation(next, `content:${info.access_id}`, newContentParent) });
        openContent(info);
    };
    const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
    const [isTitleDialogOpen, setIsTitleDialogOpen] = useState(false);
    const addFlowViewDialog = (type, parentId = null) => {
        if (persistence.status !== 'ready' || persistence.blocked) return;
        const base = type === 'graph' ? 'GraphMap' : 'Tabular';
        let name = base;
        let suffix = 2;
        while (flowViewNameError(flowViews, name, type)) name = `${base} ${suffix++}`;
        setFlowDialog({ mode: 'create', type, name, parentId });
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
        if (created) {
            const navigation = reconcileNavigation(next.navigation ?? [], workspace.contentsList ?? [], next.views);
            dispatchSession({ type: 'navigation', nodes: moveNavigation(navigation, `view:${created.id}`, dialog.parentId ?? null) });
            openFlowView(created.id);
        }
        if (dialog.mode === 'delete') {
            setOpenedFlowViews(current => current.filter(id => id !== dialog.id));
            if (view === dialog.id) setView('root');
        }
    };
    useEffect(() => {
        const add = () => { if (isActive) { setNewContentParent(contentParentId); setNewContentType('txt'); setIsAddDialogOpen(true); } };
        window.addEventListener('open-add-episode-dialog', add);
        return () => window.removeEventListener('open-add-episode-dialog', add);
    }, [isActive, contentParentId]);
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


    const onViewAction = (mode, entry) => {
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
    };
    const navigationDisabled = !catalogReady || persistence.status !== 'ready' || persistence.blocked;
    const flowPreparation = useHoverPreparation(prepareFlowView, isActive && !navigationDisabled && !flowDialog);
    const contentActions = useStoryContentActions({ story_name, workspace, isActive });
    const navigationActions = useStoryNavigationActions({ nodes, flowViews, disabled: navigationDisabled,
        onNavigation: nextNodes => dispatchSession({ type: 'navigation', nodes: nextNodes }),
        onOpenResource: openResource, onViewAction,
        contentMenu: contentActions.menu,
        onAddContent: (parentId, type) => { setNewContentParent(parentId); setNewContentType(type); setIsAddDialogOpen(true); },
    });

    if (!workspace) return null;
    const selectedFlow = flowViews.some(entry => entry.id === view);
    const navView = selectedFlow ? `view:${view}` : view;
    return <div className={styles.container}>
        <TabStoryNav story_name={story_name} workspace={workspace} view={navView} nodes={nodes}
            flowViews={flowViews} onAddView={addFlowViewDialog}
            disabled={navigationDisabled}
            onNavigation={nextNodes => dispatchSession({ type: 'navigation', nodes: nextNodes })}
            onOpenResource={openResource}
            flowPreparation={flowPreparation}
            actions={navigationActions}
            onOverview={() => setView('overview')} onRoot={() => setView('root')}
            />
        <div className={styles.flowPersistenceBody}>
        {(persistence.status !== 'ready' || persistence.saveError || persistence.saveWarning)
            && (!selectedFlow || persistence.status !== 'ready' || persistence.blocked)
            && <FlowPersistenceStatus state={persistence} isActive={isActive} />}
        <div className={styles.flowPersistenceContent}>
        <div className={styles.contentPane} hidden={view !== 'overview'}>
            <TabStoryOverview story_name={story_name} workspace={workspace} isActive={isActive}
                isTitleDialogOpen={isTitleDialogOpen} onCloseTitleDialog={() => setIsTitleDialogOpen(false)} />
        </div>
        {(view === 'root' || view.startsWith('content:') || view.startsWith('folder:')) && <div className={treeStyles.pane}>
            {selectedNode?.kind === 'content' && isVisible && <div className={treeStyles.editor}><DocumentEditorHost key={selectedNode.contentsInfo.access_id} {...selectedNode.contentsInfo} isActive={isActive} isVisible={isVisible} /></div>}
            {(view === 'root' || selectedNode?.kind === 'folder') && <StoryFolderView key={view === 'root' ? 'root' : selectedNode.id} folder={view === 'root' ? null : selectedNode} nodes={nodes}
                flowViews={flowViews} onOpenResource={openResource} flowPreparation={flowPreparation} onAddView={addFlowViewDialog}
                actions={navigationActions} disabled={navigationDisabled} />}
        </div>}
        {openedFlowViews.length > 0 && <FlowViewBoundary key={story_name} hidden={!openedFlowViews.includes(view)}>
            <div className={styles.flowViewHost} inert={persistence.blocked || persistence.status !== 'ready'}>
            <FlowViewLoading key={story_name} view={view} mountedViews={openedFlowViews}
                storyName={story_name} session={session} persistence={persistence} onViewAction={editFlowView} isActive={isActive && !flowDialog} hidden={!openedFlowViews.includes(view)} />
            </div>
        </FlowViewBoundary>}
        {flowDialog && isActive && <FlowViewDialog key={`${flowDialog.mode}:${flowDialog.id ?? flowDialog.type}`}
            dialog={flowDialog} views={flowViews} onClose={() => setFlowDialog(null)} onConfirm={confirmFlowView} />}
        </div></div>
        <StoryContentCreateDialog story_name={story_name} workspace={workspace} isOpen={isActive && isAddDialogOpen}
            onClose={() => setIsAddDialogOpen(false)} contentType={newContentType} onCreated={contentCreated} />
        {isActive && navigationActions.dialogs}
        {contentActions.dialogs}
    </div>;
}
