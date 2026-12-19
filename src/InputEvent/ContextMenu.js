import { useContextMenuStore } from "../store/contextMenuStore";
import { useAppSettings } from "../store/saving/appSettings";
import { useTabStore } from "../store/tabStore";
import { useStatsStore } from "../store/saving/stats";
import { useToastStore } from "../store/toastStore";
import i18next from "../store/languageController";
import { Scissors, Copy, Paintbrush } from '../assets/IconList';
import { textToDocument } from '../Components/Tab_view/Tab_Work/Shared/plainTextEditor';

document.addEventListener("contextmenu", async (e) => {
    e.preventDefault();
    try {
        const x = e.clientX;
        const y = e.clientY;

        const target = e.target;
        const editor = target.closest('[data-typenap-editor]')?.typenapEditor;
        const isEditable = target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable;
        const hasSelection = window.getSelection().toString().length > 0;

        const options = [];

        const shortcut = target.closest("[data-search-shortcut-url]");
        const shortcutUrl = shortcut?.dataset.searchShortcutUrl;
        const bookmark = useStatsStore.getState().stats.bookmarks.find((item) => item.url === shortcutUrl);
        if (bookmark) {
            const bookmarkTitle = String(bookmark.label || "");
            const displayName = Array.from(bookmarkTitle).slice(0, 6).join("")
                + (Array.from(bookmarkTitle).length > 6 ? "..." : "");
            options.push({
                label: i18next.t("search.deleteBookmark", { name: displayName }),
                isDanger: true,
                disabled: !useStatsStore.getState().isReady,
                onClick: async () => {
                    try {
                        await useStatsStore.getState().removeBookmark(shortcutUrl);
                    } catch (err) {
                        useToastStore.getState().addToast(i18next.t("common.errorWithDetail", {
                            message: i18next.t("search.bookmarkSaveFailed"),
                            error: String(err),
                        }), "error");
                    }
                },
            });
            options.push({ isSeparator: true });
        }

        if (editor) {
            const { from, to } = editor.state.selection;
            const selectedText = editor.state.doc.textBetween(from, to, '\n');
            const restoreSelection = () => !editor.isDestroyed && editor.chain().focus().setTextSelection({ from, to }).run();
            const copySelection = async (cut = false) => {
                try {
                    await navigator.clipboard.writeText(selectedText);
                    if (restoreSelection() && cut) editor.commands.deleteSelection();
                } catch (err) {
                    console.error('Failed to copy:', err);
                }
            };
            options.push({ label: i18next.t('contextMenu.cut'), icon: Scissors, disabled: !selectedText, onClick: () => copySelection(true) });
            options.push({ label: i18next.t('contextMenu.copy'), icon: Copy, disabled: !selectedText, onClick: () => copySelection() });
            options.push({
                label: i18next.t('contextMenu.paste'),
                icon: Paintbrush,
                onClick: async () => {
                    try {
                        const text = await navigator.clipboard.readText();
                        if (restoreSelection()) {
                            editor.commands.insertContent(textToDocument(text).content);
                        }
                    } catch (err) { console.error('Failed to paste:', err); }
                },
            });
            options.push({ label: i18next.t('contextMenu.selectAll'), onClick: () => {
                if (!editor.isDestroyed) editor.chain().focus().selectAll().run();
            } });
            options.push({ isSeparator: true });
        } else if (isEditable) {
            const start = target.selectionStart;
            const end = target.selectionEnd;

            options.push({
                label: i18next.t("contextMenu.cut"),
                disabled: !hasSelection,
                onClick: () => {
                    target.focus();
                    target.setSelectionRange(start, end);
                    document.execCommand("cut");
                    // Trigger input event to update React/Zustand state
                    const event = new Event('input', { bubbles: true });
                    target.dispatchEvent(event);
                }
            });
            options.push({
                label: i18next.t("contextMenu.copy"),
                disabled: !hasSelection,
                onClick: () => {
                    target.focus();
                    target.setSelectionRange(start, end);
                    document.execCommand("copy");
                }
            });
            options.push({
                label: i18next.t("contextMenu.paste"),
                onClick: async () => {
                    try {
                        const text = await navigator.clipboard.readText();
                        target.focus();
                        target.setSelectionRange(start, end);

                        // Insert at cursor
                        const val = target.value;
                        target.value = val.substring(0, start) + text + val.substring(end);

                        // Trigger input event so React state updates
                        const event = new Event('input', { bubbles: true });
                        target.dispatchEvent(event);

                        // Restore cursor position
                        target.selectionStart = target.selectionEnd = start + text.length;
                        target.focus();
                    } catch (err) {
                        console.error("Failed to paste: ", err);
                    }
                }
            });
            options.push({
                label: i18next.t("contextMenu.selectAll"),
                onClick: () => {
                    target.focus();
                    target.select();
                }
            });
            options.push({ isSeparator: true });
        } else if (hasSelection) {
            const selection = window.getSelection();
            if (selection.rangeCount > 0) {
                const range = selection.getRangeAt(0).cloneRange();
                options.push({
                    label: i18next.t("contextMenu.copy"),
                    onClick: () => {
                        const sel = window.getSelection();
                        sel.removeAllRanges();
                        sel.addRange(range);
                        document.execCommand("copy");
                    }
                });
                options.push({ isSeparator: true });
            }
        }

        // Tab-specific options
        const { appMode, tabsList, selectedIndex } = useTabStore.getState();
        const currentTab = appMode === "workspace" ? tabsList[selectedIndex] : null;

        if (appMode === "workspace") {
            options.push({
                label: i18next.t("tabLauncher.title"),
                submenu: "tab-launcher",
            });
            options.push({ isSeparator: true });
        }

        if (appMode === "library") {
            options.push({
                label: i18next.t("contextMenu.newStory"),
                onClick: () => {
                    window.dispatchEvent(new CustomEvent("open-add-story-dialog"));
                }
            });
            options.push({ isSeparator: true });
        } else if (currentTab?.type === "story") {
            options.push({
                label: i18next.t("contextMenu.newFile"),
                onClick: () => {
                    window.dispatchEvent(new CustomEvent("open-add-episode-dialog"));
                }
            });
            options.push({ isSeparator: true });
        }

        // Global/Workspace options
        const currentTheme = useAppSettings.getState().settings.theme;
        // Resolve system theme if theme is set to "System Theme"
        let resolvedTheme = currentTheme;
        if (currentTheme === "System Theme") {
            resolvedTheme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "Dark Theme" : "Light Theme";
        }
        const nextTheme = resolvedTheme === "Light Theme" ? "Dark Theme" : "Light Theme";

        options.push({
            label: i18next.t("contextMenu.switchTheme", {
                theme: i18next.t(nextTheme === "Dark Theme" ? "settings.theme.names.dark" : "settings.theme.names.light")
            }),
            onClick: () => {
                useAppSettings.getState().updateSetting("theme", nextTheme);
            }
        });

        options.push({
            label: i18next.t("contextMenu.reload"),
            onClick: () => {
                window.location.reload();
            }
        });

        useContextMenuStore.getState().showMenu(x, y, options);
    } catch (err) {
        console.error("Failed to open context menu:", err);
    }
});

// Capture before graph panning/selection handlers stop event propagation.
// Do not consume the event: the same press must still reach the graph.
document.addEventListener("pointerdown", (e) => {
    const contextMenu = useContextMenuStore.getState();
    if (!contextMenu.isOpen) return;
    const menuEl = document.getElementById("nomal-context-menu");
    if ((menuEl && menuEl.contains(e.target)) || document.getElementById("tab-launcher")?.contains(e.target)) {
        return;
    }
    contextMenu.closeMenu();
}, { capture: true });

window.addEventListener('blur', () => useContextMenuStore.getState().closeOnBlur());
window.addEventListener('resize', () => useContextMenuStore.getState().closeMenu());
