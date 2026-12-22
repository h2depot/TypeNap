# Windows WebView integration

The modified WRY source is ordinary repository content in `vendor/wry`.
Its origin is recorded in `vendor/WRY_SOURCE.md`; there is no submodule step.

## Application wiring

- Windows enables the vendored WRY `composition-scene` feature. Each top-level HWND owns one DirectComposition device, target, and root visual. Native pages occupy the back layer; the existing React WebView occupies the foreground layer. No second React runtime or duplicated application state is introduced.
- Tauri's unstable multi-WebView runtime creates even its initial view as `WindowChild`. The local label `main` identifies the foreground shell; child construction alone cannot determine the composition role. The shell controller has a transparent background.
- `src/Components/Browser/useNativeBrowser.js` connects a search tab to its native view.
- `nativeBrowserBridge.js` serializes creation, layout, visibility, and disposal per tab. Cleanup only closes views owned by that tab. Background views keep their document and history.
- The bridge samples fixed page geometry and rounded/polygon overlay shapes from WebViewNap. Tab switching uses a foreground fade-through veil. Pending layouts retain the latest geometry rather than building an unbounded queue. See `TAB_GESTURES.md` for the current tab behavior and transition settings.
- `viewportShape.js` reads the workspace's actual CSS padding edge and inner corner radii (outer radii minus border widths). CSS coordinates and the parent's pixel ratio cross IPC without intermediate rounding; only the covering HWND/raster allocation uses integer bounds. Native hit testing retains the exact rounded shape, independently of who paints the visible frame.
- The rounded viewport visual explicitly uses `DCOMPOSITION_BORDER_MODE_SOFT` for antialiased corners. The moving WebView visual uses `HARD` so it does not inherit soft bitmap edges. DirectComposition's default inherited border mode alone produces aliased corners even with matching CSS geometry.
- The outer aliased rectangle covers whole physical pixels (floor left/top, ceil right/bottom), preserving pixels partially covered by the inner soft viewport mask. Empty clip axes stay empty. The CSS silhouette, radii, and geometric hit testing retain their exact fractional coordinates.
- Layouts with `viewport.reactFrame` let React paint the stationary frame and leave the native visual rectangular beneath it. The original radii still control native hit testing. These layouts do not round the Scene root. Other consumers retain the existing native rounded clipping and full-width root-clip behavior.
- The Windows React shell is transparent from the start. `AppFrameBackground` paints only four shell strips, four corner patches, and the positive background rectangles declared by DOM pages, fixed views, and toolbars through `AppSurface`. The image pattern spans the window, preserving alignment through content zoom. Page background rectangles are painted beneath the frame outside the DOM's rounded clipping, avoiding a second antialiased cut at the same corners.
- The bridge marks its own slot with `data-native-browser-visible` only after layout and show succeed. CSS then omits that page's background and makes its browser viewport transparent. Hiding, modal suspension, and disposal restore the DOM background. `sceneForeground.js` and its root SVG mask have been removed; menus and embedded panels render normally above native pages without reopening mask regions.
- Overlay regions now route input rather than cutting page pixels. The Scene maps mouse/wheel messages from any host into window coordinates, then into the visible interactive page or foreground shell. Rounded/polygon regions, hover cursors, focus, and captured drags share that routing. Nonselected previews remain visible without accepting page input. Modal dialogs retain the existing hide/restore policy.
- `sceneLayoutQueue.js` coalesces pending layouts by label and allows one IPC batch at a time. Serialized native layout/show operations reserve the queue before their promise runs. The tab transition waits for the actual DOM swap, then briefly waits for native layout/show/hide and `data-native-browser-pending` before revealing. This wait is bounded and does not wait for URL loading or guarantee physical texture presentation. The active `TabPages` uses fixed page bounds without neighbor previews. The unused legacy pager and sliding frame renderer have been removed.
- `browser_scene_layout` runs Scene begin, all page updates and the final Commit in one UI task, with one async response. Tauri/WRY executes `with_webview` inline on the UI thread; the command checks that contract without blocking or transferring COM controllers across threads. Every successfully opened transaction is closed even if a page update fails. This removes the executor/UI round trip between beginning and applying a frame. It synchronizes submitted positions, but does not force Chromium and DirectComposition to present their textures in the same physical display refresh. A failed update preserves an already visible slot; an initial failure retains the DOM background.
- Scene membership uses weak host references. Teardown detaches the controller visual and HWND subclass before releasing the host; closing a child preserves the shell and other pages.
- `browserContextMenu.js` installs listeners before native registration, correlates labels and request IDs, waits for clipping before accepting input, and completes or cancels native requests on close.
- `NomalContextMenu` retains TypeNap's icons, stylesheet, and default TabLauncher. `renderSubmenu` is injectable. The store additionally supports `onReady`, `onClose`, and native window dismissal.
- Two-finger horizontal swipes no longer control tabs or display edge cues. The DOM gesture hook, native wheel interception/forwarding scripts, payload handlers, and swipe offset command have been removed. Horizontal scrolling belongs to the page; content pinch zoom and zoomed-page panning retain their existing handlers. Tab selection and drag reordering remain available.
- Existing TypeNap native Back/Forward, navigation state, HTTPS policy, bookmark handling, and Home/Forward semantics remain the application navigation path.

The Windows commands are registered in `src-tauri/src/lib.rs` behind `cfg(windows)`.
Their control callers must be the local `main` view and their target labels must start with `search-`.
No remote IPC permissions were added. The only new core permission is setting webview focus.

macOS/Linux retain the previous native lifecycle until their application adapters are connected on those machines. The shared `TabPages` is the active frontend pager; the unused `LegacyTabPages` has been removed. The WRY source includes all three backends, but that does not imply this application's new adapters have been verified on all three OSes. The macOS/Linux adapter source from WebViewNap is retained for that follow-up.

## Automated verification

The results below record the earlier shared-Scene implementation. The transparent-shell follow-up removes the two obsolete root-mask tests and updates lifecycle checks for the slot marker. During that follow-up the production frontend build and 15 Rust composition tests completed successfully before the final background-painting simplification. Targeted ESLint also passed after that simplification. The user will perform runtime/visual testing; the final implementation has not been visually validated by the agent.

On the Windows machine:

- `npm run build`: successful production build. Vite reports the existing large-chunk advisory.
- Targeted ESLint on the new browser/pager modules, menu, search integration, and fixtures: passed.
- `cargo build --manifest-path src-tauri/Cargo.toml --bin typenap --locked --offline`: passed for the integration configuration and normal application configuration.
- `cargo test --manifest-path src-tauri/Cargo.toml --lib --locked --offline`: 76 tests passed when run with a short process-local temporary directory.

The default sandbox temporary path caused existing backup/duplicate tests to exceed Windows path limits. Setting `TEMP` and `TMP` only for the test process to the workspace's `.tmp/tauri-tests` passed all 76 tests. No storage implementation or OS-wide environment setting was changed. Repository-wide `cargo fmt --check` still reports pre-existing formatting differences in unrelated files; the modified browser/Scene Rust files were formatted separately.

## Follow-up checks

Physical trackpad inertia, child-page IME, touch/pen behavior, multiple-DPI monitors, arbitrary CSS transforms, and full installer testing remain manual checks. The explicit composition input route currently forwards mouse/wheel messages; touch/pen PointerInfo forwarding is a follow-up. Wheel injection is not a physical trackpad test. The existing WebViewNap limitation for wheel routing inside iframe/frameset documents remains. Portal alpha and shadows compose over native pages, but CSS `backdrop-filter` can only sample the shell WebView's own texture, not another WebView's pixels. The reported corner dots still require visual validation in the user's display configuration.

macOS and Linux application integration and their native GUI validation are the next platform tasks. Preserve the active-view ownership and shared menu lifecycle when connecting them.
