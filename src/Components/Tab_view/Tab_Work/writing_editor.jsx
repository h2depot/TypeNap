import React, { useRef, useState, useEffect } from "react";
import styles from "./writingEditor.module.css";
import TN_IconButton from "../../TNDesignSystem/TN_IconButton";
import TN_Tooltip from "../../TNDesignSystem/TN_Tooltip";
import { Search, Repeat, X, LeftArrow, DownArrow, UpArrow, Save, SaveProblem } from '../../../assets/IconList';
import { useTranslation } from "react-i18next";

import DefaultEditor from './TextBox_Default/textbox';
import PaperEditor from './TextBox_Paper/textbox';
import ManuscriptEditor from './TextBox_Manuscript/textbox';
import { PaperPagination } from './TextBox_Paper/pagination';
import { ManuscriptLayout, manuscriptLayoutKey } from './TextBox_Manuscript/manuscriptLayout';
import { useSessionEditor } from './Shared/useSessionEditor';
import { PlainStarterKit, PlainParagraph, PlainTextClipboard, PlainTextPlaceholder, textToDocument, documentToText } from './Shared/plainTextEditor';
import { SearchHighlight, searchHighlightKey } from './Shared/searchHighlight';

export default function WritingEditor({ workspaceId, title, content, onChangeContent, isTitleEdible = false, setIsTitleEdible, onRename, isSaved, isSaving, saveError, onSaveClick, charLength, fontSize, settings = {}, isPreview = false }) {
    const { t } = useTranslation();
    const SaveIcon = saveError ? SaveProblem : Save;
    const placeholderRef = useRef('');
    placeholderRef.current = t('editor.bodyPlaceholder');
    const [isVertical, setIsVertical] = useState(false);
    const [pageInfo, setPageInfo] = useState({ current: 1, total: 1 });
    const [editedTitle, setEditedTitle] = useState(title);
    const renamingTitle = useRef(false);
    const confirmedTitle = useRef(title);
    confirmedTitle.current = title;
    const [selectedCharLength, setSelectedCharLength] = useState(0);
    const [selectedVisible, setSelectedVisible] = useState(false);
    const [searchMode, setSearchMode] = useState(null);
    const searchVisible = searchMode !== null;
    const [searchQuery, setSearchQuery] = useState("");
    const [replacement, setReplacement] = useState("");
    const [activeSearchIndex, setActiveSearchIndex] = useState(0);
    const searchInputRef = useRef(null);
    const normalizedSearchQuery = searchQuery;
    const bodyContent = content || "";

    const [searchMatches, setSearchMatches] = useState([]);
    const editor = useSessionEditor(workspaceId, {
        extensions: [PaperPagination, ManuscriptLayout, PlainStarterKit, PlainParagraph, PlainTextClipboard,
            PlainTextPlaceholder.configure({ placeholder: () => placeholderRef.current }),
            SearchHighlight.configure({ match: styles.searchMark, active: styles.searchMarkActive })],
        content: textToDocument(bodyContent),
        enableInputRules: false,
        enablePasteRules: false,
        editorProps: {
            attributes: {
                class: styles.textbox, spellcheck: 'false', 'data-typenap-editor': 'true',
                role: 'textbox', 'aria-multiline': 'true', 'aria-label': t('editor.bodyPlaceholder'),
            },
        },
        onUpdate: ({ editor }) => onChangeContent(documentToText(editor.state.doc)),
        onSelectionUpdate: ({ editor }) => {
            const { from, to } = editor.state.selection;
            const length = editor.state.doc.textBetween(from, to, '\n').length;
            setSelectedCharLength(length);
            setSelectedVisible(length > 0);
        },
        onTransaction: ({ editor }) => {
            const search = searchHighlightKey.getState(editor.state);
            setSearchMatches(search.matches);
            setActiveSearchIndex(search.activeIndex);
        },
    }, isPreview);

    useEffect(() => {
        if (!editor) return;
        editor.view.dispatch(editor.state.tr.setMeta(manuscriptLayoutKey, {
            specialEditor: settings.specialEditor,
            manuscriptPageSize: settings.manuscriptPageSize,
            manuscriptFishTail: settings.manuscriptFishTail,
            manuscriptTitlePosition: settings.manuscriptTitlePosition,
            manuscriptPageDirection: settings.manuscriptPageDirection,
        }));
    }, [editor, settings.specialEditor, settings.manuscriptPageSize, settings.manuscriptFishTail, settings.manuscriptTitlePosition, settings.manuscriptPageDirection]);

    useEffect(() => {
        if (editor) editor.view.updateState(editor.state);
    }, [editor, t]);

    useEffect(() => {
        if (!editor) return;
        const normalizedContent = bodyContent.replace(/\r\n?/g, '\n');
        if (documentToText(editor.state.doc) !== normalizedContent) {
            editor.commands.setContent(textToDocument(bodyContent), { emitUpdate: false });
        }
    }, [editor, bodyContent]);

    useEffect(() => {
        if (!editor) return;
        editor.commands.setTextBoxSearch(searchVisible ? normalizedSearchQuery : '', 0);
    }, [editor, normalizedSearchQuery, searchVisible]);

    useEffect(() => {
        if (!editor) return;
        const dom = editor.view.dom;
        dom.typenapEditor = editor;
        return () => { delete dom.typenapEditor; };
    }, [editor]);

    useEffect(() => {
        setEditedTitle(title);
    }, [title]);

    const toggleWritingMode = () => {
        setIsVertical(!isVertical);
    };

    useEffect(() => {
        const togglePanel = (mode) => (e) => {
            if (e.detail?.workspaceID === workspaceId) {
                const nextMode = searchMode === mode ? null : mode;
                setSearchMode(nextMode);
                if (nextMode === null) editor?.commands.focus();
            }
        };
        const handleOpenSearch = togglePanel('search');
        const handleOpenReplace = togglePanel('replace');
        const closeSearch = () => setSearchMode(null);
        window.addEventListener('open-search', handleOpenSearch);
        window.addEventListener('open-replace', handleOpenReplace);
        window.addEventListener('close-dialogs', closeSearch);
        return () => {
            window.removeEventListener('open-search', handleOpenSearch);
            window.removeEventListener('open-replace', handleOpenReplace);
            window.removeEventListener('close-dialogs', closeSearch);
        };
    }, [workspaceId, searchMode, editor]);

    useEffect(() => {
        if (searchVisible) {
            searchInputRef.current?.focus();
            searchInputRef.current?.select();
        }
    }, [searchMode]);

    const handleInputClick = () => {
        if (!isTitleEdible && !renamingTitle.current) {
            setIsTitleEdible(true);
        }
    };

    const moveSearchResult = (direction, focusEditor = true) => {
        if (!editor || searchMatches.length === 0) return;
        const nextIndex = (activeSearchIndex + direction + searchMatches.length) % searchMatches.length;
        const nextMatch = searchMatches[nextIndex];
        const chain = editor.chain().setTextBoxSearch(normalizedSearchQuery, nextIndex)
            .setTextSelection(nextMatch).scrollIntoView();
        if (focusEditor) chain.focus();
        chain.run();
    };

    const handleSearchKeyDown = (event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === 'Enter') {
            event.preventDefault();
            moveSearchResult(event.shiftKey ? -1 : 1, false);
        }
    };

    const replaceMatches = (all = false) => {
        editor?.commands.replaceTextBoxSearch(replacement, all);
    };

    const handleSave = async () => {
        if (!isTitleEdible || renamingTitle.current) return;
        const nextTitle = editedTitle.trim();
        setIsTitleEdible(false);
        if (!nextTitle || nextTitle === title) {
            setEditedTitle(title);
            return;
        }
        renamingTitle.current = true;
        try {
            await onRename(nextTitle);
        } catch {
            // A rejected rename leaves the persisted identity and body intact.
            setEditedTitle(confirmedTitle.current);
        } finally {
            renamingTitle.current = false;
        }
    };

    const handleTitleKeyDown = (e) => {
        if (e.nativeEvent?.isComposing || e.isComposing || e.keyCode === 229 || e.nativeEvent?.keyCode === 229) return;
        if (e.key === "Enter") {
            // Blur is the single commit path for both Enter and focus changes.
            e.target.blur();
        } else if (e.key === "Escape") {
            setEditedTitle(title);
            setIsTitleEdible(false);
        }
    };

    const Editor = { paper: PaperEditor, manuscript: ManuscriptEditor }[settings.specialEditor] || DefaultEditor;
    const titleInput = (
                    <input
                        type="text"
                        aria-label={t("editor.titlePlaceholder")}
                        className={`${styles.titlebox} ${isTitleEdible ? styles.edible : styles.clickable}`}
                        placeholder={t("editor.titlePlaceholder")}
                        value={isTitleEdible ? editedTitle : (title || "")}
                        onChange={(e) => setEditedTitle(e.target.value)}
                        onBlur={handleSave}
                        onClick={handleInputClick}
                        onKeyDown={handleTitleKeyDown}
                        readOnly={!isTitleEdible}
                    />
    );

    return (
        <div className={styles.container}>
            <div className={styles.toolbar}>
                {searchVisible && <div className={`${styles.searchUi} ${searchMode === 'replace' ? styles.replaceUi : ''}`} role="group" aria-label={t(searchMode === 'replace' ? 'editor.replace.label' : 'editor.search.label')}>
                    <div className={styles.searchRow}>
                    <Search size={16} className={styles.searchIcon} />
                    <input ref={searchInputRef} type="text" aria-label={t('editor.search.label')} placeholder={t('editor.search.placeholder')} className={styles.searchInput} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} onKeyDown={handleSearchKeyDown} />
                    <span className={styles.searchResultText} role="status">
                        {normalizedSearchQuery
                            ? searchMatches.length > 0
                                ? `${activeSearchIndex + 1} / ${searchMatches.length}`
                                : t("editor.search.noResults")
                            : t("editor.search.label")}
                    </span>
                    <button type="button" className={styles.icon_btn} aria-label={t('editor.search.previous')} title={t('editor.search.previous')} onClick={() => moveSearchResult(-1)} disabled={searchMatches.length === 0}><UpArrow size={16} /></button>
                    <button type="button" className={styles.icon_btn} aria-label={t('editor.search.next')} title={t('editor.search.next')} onClick={() => moveSearchResult(1)} disabled={searchMatches.length === 0}><DownArrow size={16} /></button>
                    <button type="button" className={styles.icon_btn} aria-label={t('editor.replace.toggle')} title={t('editor.replace.toggle')} aria-pressed={searchMode === 'replace'} onClick={() => setSearchMode(searchMode === 'replace' ? 'search' : 'replace')}><Repeat size={16} /></button>
                    <button type="button" className={styles.icon_btn} aria-label={t('editor.search.close')} title={t('editor.search.close')} onClick={() => { setSearchMode(null); editor?.commands.focus(); }}><X size={16} /></button>
                    </div>
                    {searchMode === 'replace' && <div className={styles.searchRow}>
                        <Repeat size={16} className={styles.searchIcon} />
                        <input type="text" aria-label={t('editor.replace.with')} placeholder={t('editor.replace.with')} className={styles.searchInput} value={replacement} onChange={(e) => setReplacement(e.target.value)} onKeyDown={(event) => {
                            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                            if (event.key === 'Enter') { event.preventDefault(); replaceMatches(); }
                        }} />
                        <button type="button" className={styles.replaceButton} disabled={!searchMatches.length} onClick={() => replaceMatches()}>{t('editor.replace.one')}</button>
                        <button type="button" className={styles.replaceButton} disabled={!searchMatches.length} onClick={() => replaceMatches(true)}>{t('editor.replace.all')}</button>
                    </div>}
                </div>}

                <div className={styles.toolbarRight}>
                    {charLength !== undefined && (
                        <span className={styles.charLength}>
                            {selectedVisible ? `${selectedCharLength} / ` : ''}{t("common.characterCount", { count: charLength })}
                            {['manuscript', 'paper'].includes(settings.specialEditor) && (
                                <span className={styles.pageCount}>
                                    {t('editor.pageCount', { current: pageInfo.current, total: pageInfo.total })}
                                </span>
                            )}
                        </span>
                    )}
                    <button
                        className={`${styles.saveStatus} ${isSaved ? styles.saved : styles.unsaved}`}
                        disabled={isSaving}
                        title={`${t('editor.save')} (Ctrl+S)`}
                        onClick={() => { void onSaveClick().catch(error => console.error('Document save failed', error)); }}
                    >
                        <SaveIcon size={16} /> {t(isSaving ? 'jsonBox.saving' : saveError ? 'workspaceTree.saveFailed' : isSaved ? "editor.saved" : "editor.unsaved")}
                    </button>
                    {settings.specialEditor !== 'manuscript' && <TN_Tooltip content={t(isVertical ? "editor.writingMode.horizontal" : "editor.writingMode.vertical")} position="left">
                        <TN_IconButton
                            icon={isVertical ? <LeftArrow /> : <DownArrow />}
                            aria-label={t(isVertical ? "editor.writingMode.horizontal" : "editor.writingMode.vertical")}
                            aria-pressed={isVertical}
                            onClick={toggleWritingMode}
                            variant="secondary"
                            size="small"
                        />
                    </TN_Tooltip>}
                </div>
            </div>

            <Editor editor={editor} titleInput={titleInput} isVertical={isVertical}
                fontSize={fontSize ?? 16} settings={settings} content={bodyContent} onPageChange={setPageInfo} />
        </div>
    );
}
