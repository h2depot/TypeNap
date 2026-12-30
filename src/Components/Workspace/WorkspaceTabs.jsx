import { exclusiveDocuments } from '../../store/documentTargets.js';
import { workspaceTabTypes } from "./workspaceTabTypes";
import React, { useEffect, useState } from "react";
import styles from "./workspace.module.css";
import { isTauri } from "@tauri-apps/api/core";
import { platform } from "@tauri-apps/plugin-os";
import WindowControls from "../WindowControls/WindowControls";
import Navigation from "../Nav/nav";

import { X, Plus, User, Map, Entity, BookClose_TN } from '../../assets/IconList';
import { DndContext, closestCenter, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, useSortable, horizontalListSortingStrategy } from '@dnd-kit/sortable';
import { restrictToHorizontalAxis, restrictToFirstScrollableAncestor } from '@dnd-kit/modifiers';
import { CSS } from '@dnd-kit/utilities';
import { useTabStore } from "../../store/tabStore";
import { useTabViewStore } from "../../store/tabViewStore";
import { useTxtStore } from "../../store/txtStore";
import TN_Dialog from "../TNDesignSystem/TN_Dialog";
import TN_Button from "../TNDesignSystem/TN_Button";
import { SiteIcon } from "../Tab_view/Tab_Search/SiteIcon";
import { useTranslation } from "react-i18next";
import TabLauncher from "./TabLauncher";
import { TN_MarqueeText } from "../TNDesignSystem/Animation";
import { useAppSettings } from '../../store/saving/appSettings';
import { pendingFlowViews } from '../FlowDesignSystem/flowPersistence.js';
import useTabIndicator from '../../InputEvent/useTabIndicator';

function SortableTab({ id, isActive, children }) {
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
    const style = {
        transform: CSS.Translate.toString(transform),
        transition,
    };
    return (
        <div
            ref={setNodeRef}
            style={style}
            {...attributes}
            {...listeners}
            role="group"
            tabIndex={-1}
            data-marquee-trigger
            className={`${styles.tab_wrapper} ${isActive ? styles.wrapper_active : ""} ${isDragging ? styles.tab_dragging : ""}`}
        >
            {children}
        </div>
    );
}

export default function WorkspaceTabs() {
    const mac = isTauri() && platform() === "macos";
    const { t } = useTranslation();
    const { appMode, setAppMode, tabsList, selectedIndex, setSelectedIndex, reorderTabs } = useTabStore();
    const storyViewLabels = useTabViewStore(state => state.labels);
    const [closeConfirmId, setCloseConfirmId] = useState(null);
    const [targetTabInfo, setTargetTabInfo] = useState({ story_name: '', file_name: '' });
    const [dragging, setDragging] = useState(false);
    const { rowRef, indicatorRef } = useTabIndicator({ selectedIndex, appMode,
        order: tabsList.map(tab => tab.id).join(','), dragging });

    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: {
                distance: 5,
            },
        })
    );

    function handleDragEnd(event) {
        setDragging(false);
        const { active, over } = event;
        if (!over) return;

        if (active.id !== over.id) {
            const currentTabs = useTabStore.getState().tabsList;
            const oldIndex = currentTabs.findIndex(item => item.id === active.id);
            const newIndex = currentTabs.findIndex(item => item.id === over.id);

            reorderTabs(oldIndex, newIndex);
        }
    }

    const requestClose = (index) => {
        if (!Number.isInteger(index) || index < 0 || index >= tabsList.length) return;
        const tab = tabsList[index];
        if (tab) {
            const dirty = exclusiveDocuments(tab, tabsList, useTxtStore.getState().workspaces).filter(([, doc]) => doc.isEdited);
            const dirtyFlow = tab.type === 'story' && useAppSettings.getState().settings.autoSave === false
                && pendingFlowViews().includes(tab.props.story_name);
            if (dirty.length || dirtyFlow) {
                setTargetTabInfo({ story_name: tab.props.story_name, file_name: [
                    ...dirty.map(([, doc]) => doc.title), ...(dirtyFlow ? [t('workspaceTree.title')] : [])
                ].join(' / ') });
                setCloseConfirmId(tab.id);
                return;
            }
        }
        void finishClose(tab);
    };
    const finishClose = async (tab, discard = false) => {
        if (!tab) return;
        await useTxtStore.getState().waitForSaves().catch(error => console.error('Pending save failed while closing', error));
        const state = useTabStore.getState();
        const closed = await state.closeTab(state.tabsList.findIndex(other => other.id === tab.id), { discard });
        if (closed) exclusiveDocuments(tab, useTabStore.getState().tabsList, useTxtStore.getState().workspaces)
            .forEach(([id]) => useTxtStore.getState().removeWorkspace(id));
    };

    const onClose = (e, index) => {
        e.stopPropagation();
        requestClose(index);
    };

    useEffect(() => {
        const handleRequestClose = (event) => {
            if (useTabStore.getState().appMode === "workspace") requestClose(event.detail?.index);
        };

        window.addEventListener('request-close-tab', handleRequestClose);
        return () => window.removeEventListener('request-close-tab', handleRequestClose);
    });

    const handleConfirmClose = () => {
        if (closeConfirmId !== null) {
            void finishClose(tabsList.find(tab => tab.id === closeConfirmId), true);
            setCloseConfirmId(null);
        }
    };

    const handleCancelClose = () => {
        setCloseConfirmId(null);
    };

    return (
        <>
            <div className={`${styles.window_header} ${mac ? styles.macHeader : ""}`} data-tauri-drag-region>
                {mac && <WindowControls />}
                <Navigation />
                <div className={styles.tabshelf} data-tauri-drag-region>
                <div ref={rowRef} className={styles.tabswitch_row} data-tauri-drag-region>
                    <div ref={indicatorRef} className={styles.tab_selection} data-tab-indicator aria-hidden="true" hidden />
                    <DndContext collisionDetection={closestCenter} onDragEnd={handleDragEnd} sensors={sensors}
                        onDragStart={() => setDragging(true)} onDragCancel={() => setDragging(false)}
                        modifiers={[restrictToFirstScrollableAncestor, restrictToHorizontalAxis]}>
                        <SortableContext items={tabsList.map(tab => tab.id)} strategy={horizontalListSortingStrategy}>
                            {tabsList.map((tab, index) => {
                                const isActive = appMode === "workspace" && index === selectedIndex;
                                const title = ['browserHistory', 'browserDownloads', 'browserCookies'].includes(tab.type) ? t(`${tab.type}.title`)
                                    : tab.type === "search" && (!tab.props?.url || (tab.props.siteInfoUrl !== tab.props.url && tab.props.liveTitleUrl !== tab.props.url)) ? "Search" : tab.title;
                                const kind = tab.type === "story" ? storyViewLabels[tab.id] ?? t('workspaceTree.title')
                                    : tab.type === "work" ? t(`story.files.filter.${tab.props?.content_type || 'txt'}`)
                                    : tab.type === "search" ? "Web" : '';
                                const origin = tab.type === 'work' ? tab.props?.story_name : '';
                                const subtitle = origin ? `${kind} · ${origin}` : kind;
                                const label = subtitle ? `${title} — ${subtitle}` : title;

                                return (
                                    <SortableTab key={tab.id} id={tab.id} isActive={isActive}>
                                        <button
                                            type="button"
                                            data-tab-header={tab.id}
                                            className={`${styles.tab} ${isActive ? styles.tab_active : ""}`}
                                            aria-current={isActive ? "page" : undefined}
                                            aria-label={label}
                                            onClick={() => { setSelectedIndex(index); setAppMode("workspace"); }}
                                        >
                                            <span className={styles.tab_header}>
                                                <span className={styles.tab_icon}>{tab.type === "search"
                                                    ? <SiteIcon size={16} icon={tab.props?.url && tab.props.siteInfoUrl === tab.props.url ? tab.props.siteIcon : "Search"} />
                                                    : React.createElement((tab.type === "work" && { character: User, world: Map, entity: Entity }[tab.props?.content_type]) || workspaceTabTypes[tab.type]?.icon || Plus, { size: 16 })}</span>
                                                <span className={styles.tab_caption}>
                                                    <TN_MarqueeText className={styles.tab_text} animateOnFocus={false}>{title}</TN_MarqueeText>
                                                    {kind && <span className={styles.tab_kind} aria-hidden="true">
                                                        <span className={origin ? styles.tab_kind_type : styles.tab_kind_label}>{kind}</span>
                                                        {origin && <span className={styles.tab_origin}>
                                                            <BookClose_TN size={11} className={styles.tab_origin_icon} />
                                                            <span className={styles.tab_origin_text}>{origin}</span>
                                                        </span>}
                                                    </span>}
                                                </span>
                                            </span>
                                        </button>
                                        <button
                                            type="button"
                                            aria-label={`${t('windowControls.close')}: ${label}`}
                                            onPointerDown={(event) => event.stopPropagation()}
                                            className={styles.close_btn}
                                            onClick={(e) => onClose(e, index)}
                                        >
                                            <X size={14} />
                                        </button>
                                    </SortableTab>
                                );
                            })}
                        </SortableContext>
                    </DndContext>
                </div>
                <TabLauncher />
                </div>
                <div className={styles.window_drag_region} data-tauri-drag-region />
                {!mac && <WindowControls />}
            </div>

            <TN_Dialog
                isOpen={closeConfirmId !== null}
                onClose={handleCancelClose}
                title={t("tabs.unsaved.title")}
                maxWidth="400px"
            >
                <div style={{ marginBottom: "20px" }}>
                    <p style={{ margin: "0 0 10px 0" }}>{t("tabs.unsaved.message")}</p>
                    <div style={{ fontSize: "0.9em", color: "var(--tn-subtext)", background: "rgba(0,0,0,0.2)", padding: "10px", borderRadius: "8px" }}>
                        <div><strong>Story:</strong> {targetTabInfo.story_name}</div>
                        <div><strong>File:</strong> {targetTabInfo.file_name}</div>
                    </div>
                </div>
                <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                    <TN_Button variant="default" onClick={handleCancelClose}>
                        {t("common.cancel")}
                    </TN_Button>
                    <TN_Button variant="proceed" onClick={handleConfirmClose}>
                        {t("tabs.unsaved.closeWithoutSaving")}
                    </TN_Button>
                </div>
            </TN_Dialog>
        </>
    );
}
