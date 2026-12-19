# Windows WebView integration

The modified WRY source is ordinary repository content in `vendor/wry`.
Its origin is recorded in `vendor/WRY_SOURCE.md`; there is no submodule step.

## Application wiring

- `src/Components/Browser/useNativeBrowser.js` connects a search tab to its native view.
- `nativeBrowserBridge.js` serializes creation, layout, visibility, and disposal per tab. Cleanup only closes views owned by that tab. Background views keep their document and history.
- The bridge reads geometry after Motion renders. It uses a stationary viewport, moving page bounds, and rounded/polygon overlay shapes from WebViewNap. Pending layouts retain the latest geometry rather than building an unbounded queue.
- Nonselected native previews are drawn with their host input disabled. Modal dialogs temporarily hide native views, including their backdrop; ordinary menus, tooltips, floating panels, TabLauncher, and toast cards use overlay regions.
- `browserContextMenu.js` installs listeners before native registration, correlates labels and request IDs, waits for clipping before accepting input, and completes or cancels native requests on close.
- `NomalContextMenu` retains TypeNap's icons, stylesheet, and default TabLauncher. `renderSubmenu` is injectable. The store additionally supports `onReady`, `onClose`, and native window dismissal.
- `useTabSwipe.js` uses WebViewNap's continuous delta accumulation, 160 ms idle estimate, 280 ms landing animation, nearest-page landing, and one-neighbor limit. The tab count is dynamic. Child packets are accepted only from the currently selected tab's registered native label.
- Existing TypeNap native Back/Forward, navigation state, HTTPS policy, bookmark handling, and Home/Forward semantics remain the application navigation path.

The Windows commands are registered in `src-tauri/src/lib.rs` behind `cfg(windows)`.
Their control callers must be the local `main` view and their target labels must start with `search-`.
No remote IPC permissions were added. The only new core permission is setting webview focus.

macOS/Linux retain the previous native lifecycle and `LegacyTabPages` until their application adapters are connected on those machines. The WRY source includes all three backends, but that does not imply this application's new adapters have been verified on all three OSes. The macOS/Linux adapter source from WebViewNap is retained for that follow-up.

## Automated verification

On the Windows machine:

- `npm run test:webview`: 31 successful tests, including per-tab disposal, disposal during creation/layout, visibility, modal recovery, active-label routing, horizontal-scroll ownership, composition cancellation, gesture math, and native menu completion.
- `npm run build`: successful production build. Vite reports the existing large-chunk advisory.
- Targeted ESLint on the new browser/pager modules, menu, search integration, and fixtures: passed.
- `cargo check --manifest-path src-tauri/Cargo.toml --locked --offline`: passed.
- `cargo test --manifest-path src-tauri/Cargo.toml --lib --locked --offline`: 66 tests passed when run with a short process-local temporary directory.

The default sandbox temporary path caused existing backup/duplicate tests to exceed Windows path limits. Re-running with `TEMP` and `TMP` set only for the test process to `C:\tmp\typenap-tests` passed all 66 tests. No storage implementation or OS-wide environment setting was changed to suppress these failures.

## Native smoke fixture

`tests/webview/smoke.html` renders the real pager, native bridge, menu, tooltip, and TabLauncher with test tabs. It does not mount the main application or its manuscript views.

Start Vite, then launch with the additional integration configuration and a fresh WebView profile:

```powershell
npm.cmd run dev -- --host 127.0.0.1
```

In a separate PowerShell process:

```powershell
$env:TAURI_CONFIG = Get-Content -Raw -LiteralPath src-tauri/tauri.integration.conf.json
$env:WEBVIEW2_USER_DATA_FOLDER = "$PWD/src-tauri/target/integration-webview-profile"
cargo run --manifest-path src-tauri/Cargo.toml --locked --offline
```

The configuration uses a separate application identifier and a decorated test window. No remote-debugging port is required. Exit that process before building or running normally; the normal build does not include these process-local settings.

Observed with Windows Computer Use in this fixture:

- HTTPS child rendering and native right-click requests displayed by the TypeNap React menu; Escape closes it.
- Wheel injection from the native tab lands on a DOM tab; DOM wheel injection then lands on another native tab. Two native labels coexist while background views are retained.
- The DOM page's textarea remains present with its original text across tab movement.
- The application menu retains its icon, opens the real TabLauncher above a child WebView, and executes a test action.
- Existing native navigation APIs navigate from Example Domain to IANA, Back returns to Example Domain, and Forward returns to IANA.

The main TypeNap window also rendered a restored search tab and its parent toolbar. The UI helper could not reliably target coordinates in that frameless window, so detailed automated native interaction used the isolated decorated fixture. Input contention stopped further desktop actions after the recorded checks; this is not a claim that the full production UI was exhaustively exercised.

## Follow-up checks

Physical trackpad inertia, child-page IME, multiple-DPI monitors, arbitrary CSS transforms, and full installer testing remain manual checks. Wheel injection is not a physical trackpad test. The existing WebViewNap limitation for wheel routing inside iframe/frameset documents remains. Region clipping does not reproduce translucent shadows or blur across the native surface.

macOS and Linux application integration and their native GUI validation are the next platform tasks. Preserve the active-view ownership and shared menu lifecycle when connecting them.
