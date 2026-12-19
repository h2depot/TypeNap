# Vendored WRY

WRY is stored as ordinary tracked source under `vendor/wry`, without Git submodules.
Cargo's `[patch.crates-io]` in `src-tauri/Cargo.toml` connects Tauri's WRY runtime to it.

- Upstream: https://github.com/tauri-apps/wry
- Upstream baseline: `a5bf203a1c8dbb3583588382538d6521655222a8` (WRY 0.55.1)
- Fork: https://github.com/h2depot/Tauri_WebViewNap/tree/codex/vendor-wry-desktop
- Imported revision: `05d33ed3c6baf57acd41344babb9fa47ed68a9fa`
- Includes Windows composition hosting, Linux IPC message filtering, and macOS overlay/context-menu support.

All source files were exported from the fixed fork revision. Original license files
and copyright notices are retained. There is no nested `.git` directory and no
submodule initialization step. Changes to this copy are committed with TypeNap.

Application-side layout synchronization, overlay discovery, menu events, and swipe
routing are separate from the WRY backend and are integrated incrementally.
