# Workspace integration checks

Run `npm run test:workspace` from the repository root. The test starts its own
Vite server and runs installed Chrome or Edge headlessly. `CHROME_PATH` can select
a different Chromium executable. Both OS reduced-motion preferences are checked.

The fixture uses Tauri's mock IPC and an in-memory library; it never reads or
writes the user's stories. It covers folder creation, Japanese emoji search,
loading the bundled Noto Color Emoji font, resource moves, navigation persistence,
inline text/JSON editing, shared independent tabs, undo history, Ctrl+S, GraphMap,
reload and removal of a folder without deleting its contents.

For manual inspection with Vite running, open
`/tests/workspace/fixture.html?manual`. Its library is also entirely in memory.

Navigation is an app-level hierarchy. Physical file paths stay in the existing
UUID-based storage. The optional `navigation` field is saved atomically alongside
the view catalog, using its existing revision checks, backups and copy/rename
reference remapping. Older records without this field acquire root entries from
the current content catalog; unsupported/corrupt records are never overwritten.
