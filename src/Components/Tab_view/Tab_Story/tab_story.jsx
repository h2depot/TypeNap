import { useState, useEffect, useCallback, useMemo } from 'react';
import { useStore } from 'zustand';
import { useTranslation } from 'react-i18next';
import { useFileStore } from '../../../store/fileStore';
import { useStoryStore } from '../../../store/storyStore';
import TabStoryNav, { ResourceIcon, navigationName } from './tab_story_nav';
import TabStoryContents from './tab_story_contents';
import TabStoryOverview from './tab_story_overview';
import FlowViewDialog from './FlowViewDialog';
import FlowViewBoundary from './FlowViewBoundary';
import FlowViewLoading from './FlowViewLoading';
import DocumentEditorHost from '../Tab_Work/DocumentEditorHost.jsx';
import { reconcileNavigation, moveNavigation, resourceKey } from './workspaceTree.js';
import { useTabStore } from '../../../store/tabStore';
import { contentTabProps } from '../../../store/contentsInfo.js';
import { ArrowUpRight, ChevronRight } from 'lucide-react';
import treeStyles from './workspaceTree.module.css';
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
    const [catalogReady, setCatalogReady] = useState(false);
    const [newContentParent, setNewContentParent] = useState(null);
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
    useEffect(() => {
        if (catalogReady && persistence.status === 'ready' && !persistence.blocked && nodes !== session.navigation)
            dispatchSession({ type: 'navigation', nodes });
    }, [nodes, session.navigation, catalogReady, persistence.status, persistence.blocked, dispatchSession]);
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
            if (view === dialog.id) setView('contents');
        }
    };
    useEffect(() => {
        const add = () => { if (isActive) { setNewContentParent(null); setView('contents'); setIsAddDialogOpen(true); } };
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
    const selectedNode = nodes.find(node => resourceKey(node) === view || `folder:${node.id}` === view);
    const selectedFlow = flowViews.some(entry => entry.id === view);
    const navView = selectedFlow ? `view:${view}` : view;
    const parents = [];
    let parent = selectedNode?.parentId;
    while (parent) { const folder = nodes.find(node => node.id === parent); if (!folder) break; parents.unshift(folder); parent = folder.parentId; }
    return <div className={styles.container}>
        <TabStoryNav story_name={story_name} workspace={workspace} view={navView} nodes={nodes}
            flowViews={flowViews} onAddView={addFlowViewDialog}
            disabled={!catalogReady || persistence.status !== 'ready' || persistence.blocked}
            onNavigation={nextNodes => dispatchSession({ type: 'navigation', nodes: nextNodes })}
            onOpenResource={openResource}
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
            onAddContent={parentId => { setNewContentParent(parentId); setView('contents'); setIsAddDialogOpen(true); }}
            onOverview={() => setView('overview')} onContents={() => setView('contents')}
            />
        <div className={styles.flowPersistenceBody}>
        {(persistence.status !== 'ready' || persistence.dirty || persistence.saving || persistence.saveError || persistence.saveWarning) && <FlowPersistenceStatus state={persistence} isActive={isActive} />}
        <div className={styles.flowPersistenceContent}>
        <div className={styles.contentPane} hidden={view !== 'overview'}>
            <TabStoryOverview story_name={story_name} workspace={workspace} isActive={isActive}
                isTitleDialogOpen={isTitleDialogOpen} onCloseTitleDialog={() => setIsTitleDialogOpen(false)} />
        </div>
        <div className={styles.contentPane} hidden={view !== 'contents'}>
            <TabStoryContents story_name={story_name} workspace={workspace} isActive={isActive}
                isAddDialogOpen={isAddDialogOpen} setIsAddDialogOpen={setIsAddDialogOpen}
                onOpenContent={openContent} onCreated={contentCreated} />
        </div>
        {(view.startsWith('content:') || view.startsWith('folder:')) && <div className={treeStyles.pane}>
            <div className={treeStyles.paneHeader}>
                {parents.map(folder => <button key={folder.id} onClick={() => openResource(folder)}>{folder.name}<ChevronRight size={12} /></button>)}
                <span>{selectedNode ? navigationName(selectedNode, flowViews) : t('workspaceTree.missing')}</span>
                {selectedNode?.kind === 'content' && <button onClick={() => openResource(selectedNode, true)} title={t('workspaceTree.openInTab')} aria-label={t('workspaceTree.openInTab')}><ArrowUpRight size={16} /></button>}
            </div>
            {selectedNode?.kind === 'content' && isActive && <div className={treeStyles.editor}><DocumentEditorHost key={selectedNode.contentsInfo.access_id} {...selectedNode.contentsInfo} isActive={isActive} /></div>}
            {selectedNode?.kind === 'folder' && <div className={treeStyles.folderPane}>
                <h1><ResourceIcon node={selectedNode} views={flowViews} size={28} expanded />{selectedNode.name}</h1>
                {nodes.filter(node => node.parentId === selectedNode.id).map(node => <button className={treeStyles.folderEntry} key={node.id} onClick={() => openResource(node)}>
                    <ResourceIcon node={node} views={flowViews} /><span>{navigationName(node, flowViews)}</span></button>)}
                {!nodes.some(node => node.parentId === selectedNode.id) && <p>{t('workspaceTree.emptyFolder')}</p>}
            </div>}
        </div>}
        {openedFlowViews.length > 0 && <FlowViewBoundary key={story_name} hidden={!openedFlowViews.includes(view)}>
            <div className={styles.flowViewHost} inert={persistence.blocked || persistence.status !== 'ready'}>
            <FlowViewLoading key={story_name} view={view} mountedViews={openedFlowViews}
                storyName={story_name} session={session} onViewAction={editFlowView} isActive={isActive && !flowDialog} hidden={!openedFlowViews.includes(view)} />
            </div>
        </FlowViewBoundary>}
        {flowDialog && isActive && <FlowViewDialog key={`${flowDialog.mode}:${flowDialog.id ?? flowDialog.type}`}
            dialog={flowDialog} views={flowViews} onClose={() => setFlowDialog(null)} onConfirm={confirmFlowView} />}
        </div></div>
    </div>;
}
