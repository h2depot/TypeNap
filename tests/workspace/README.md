# Workspace integration checks

Run `npm run test:workspace` from the repository root. The test starts its own
Vite server and runs installed Chrome or Edge headlessly. `CHROME_PATH` can select
a different Chromium executable. Both OS reduced-motion preferences are checked.
Menu checks also cover all three sizes in both themes, submenu/search size
inheritance, viewport placement, and keeping the trigger's dimensions unchanged.
The Tabular fixture checks that only an editing cell mounts TipTap, plain text
copy/paste preserves whitespace, text Undo/Redo and table history coexist,
IME key events do not finish editing, and focus/scrolling survive cell switches.
It uses an isolated table in memory; real OS IME composition still needs a manual check.
The focus fixture checks that controls and resize handles add no focus frames,
input fields add no focus glow, and selection markers and explicit hover/tap
feedback still work under both OS motion preferences.

The fixture uses Tauri's mock IPC and an in-memory library; it never reads or
writes the user's stories. It covers folder creation, Japanese emoji search,
loading the bundled Noto Color Emoji font, resource moves, navigation persistence,
inline text/JSON editing without a top toolbar, shared independent tabs opened
through navigation menus, undo history, Ctrl+S, GraphMap,
reload and removal of a folder without deleting its contents.
Folder contents also cover the shared list appearance, search, child action menus,
file confirmations, icon editing from the icon itself, and icon persistence.
Stories open directly in Architecture; the separate All files entry and view
have been removed. The Architecture heading and collapsed icon return to the
story root. Root and folder toolbars offer creation actions, and type filters
find nested files while preserving their ancestor path. Creation details keep
the originating view visible and place new files in that folder; removing the
open folder returns to the story root. Folder lists retain the shared ListView surface and hover styles, align
name/type/item-count columns, and expand nested resources using disclosure
buttons without branch lines. Search includes descendants and their ancestor
path; files can be opened directly from an expanded folder. Narrow list widths
progressively hide metadata columns to leave room for names.
GraphMap and Tabular also cover their resident autosave icons, stable toolbar
layout during delayed saves, the Unsaved icon before successful writes, error
Toasts on failed saves, retry, warnings, and draft confirmation
before reloading. Every save in these checks uses the in-memory IPC fixture.
Failed text, JSON, synopsis, GraphMap and Tabular saves display SaveProblem,
preserve drafts, and restore the normal icon after a successful retry.
Backup warnings after successful document writes retain the normal saved icon.
The settings Toggle persists the shared saving mode. Text and JSON edits are
checked for quiet autosave, while GraphMap and Tabular are checked for explicit
button/Ctrl+S saving, mode changes with pending drafts, and closing protection
in manual mode. Scheduler and in-flight mode changes also have unit coverage in
`src/store/documentAutosave.test.js` and `flowPersistence.test.js`.

For manual inspection with Vite running, open
`/tests/workspace/fixture.html?manual`. Its library is also entirely in memory.
The navigation's right edge resizes by dragging, snaps to a 48px icon rail,
and supports arrow keys and Enter to collapse/restore. Clicking it does not open a dialog.
For manual resize/zoom checks, append `&width=900` (navigation capped at 330px)
or `&zoom=2` (pointer movement is converted back into layout pixels).

Navigation is an app-level hierarchy. Physical file paths stay in the existing
UUID-based storage. The optional `navigation` field is saved atomically alongside
the view catalog, using its existing revision checks, backups and copy/rename
reference remapping. Older records without this field acquire root entries from
the current content catalog; unsupported/corrupt records are never overwritten.
