use tauri::{AppHandle, Webview};

#[cfg(windows)]
#[path = "context_image_windows.rs"]
mod windows_image;

#[cfg(target_os = "macos")]
#[path = "context_menu_macos.rs"]
mod mac;

#[cfg(target_os = "macos")]
async fn with_mac_view<T: Send + 'static>(
    view: Webview,
    callback: impl FnOnce(&wry::WryWebView) -> T + Send + 'static,
) -> Result<T, String> {
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    view.with_webview(move |platform| {
        // Tauri's pinned macOS backend uses WryWebView for each browser child.
        let child = unsafe { &*platform.inner().cast::<wry::WryWebView>() };
        let _ = tx.try_send(callback(child));
    })
    .map_err(|e| e.to_string())?;
    rx.recv().await.ok_or_else(|| "Menu callback closed".into())
}

#[tauri::command]
pub async fn browser_print(caller: Webview, app: AppHandle, label: String) -> Result<(), String> {
    crate::browser::parent_only(&caller)?;
    let view = crate::browser::child(&app, &label)?;

    #[cfg(target_os = "macos")]
    return with_mac_view(view, |child| {
        crate::page_output::run(child, crate::page_output::Output::Print);
    })
    .await;

    #[cfg(any(windows, target_os = "linux"))]
    {
        let (tx, mut rx) = tauri::async_runtime::channel(1);
        view.with_webview(move |platform| {
            #[cfg(windows)]
            let result = native::print(&platform.controller()).map_err(|error| error.to_string());
            #[cfg(target_os = "linux")]
            let result = {
                native::print(platform.inner());
                Ok(())
            };
            let _ = tx.try_send(result);
        })
        .map_err(|error| error.to_string())?;
        rx.recv().await.ok_or("Print request callback closed")?
    }
}

#[tauri::command]
pub async fn browser_context_menu_install(
    caller: Webview,
    app: AppHandle,
    label: String,
) -> Result<bool, String> {
    crate::browser::parent_only(&caller)?;
    let view = crate::browser::child(&app, &label)?;
    #[cfg(windows)]
    {
        let parent_hwnd = caller.window().hwnd().map_err(|e| e.to_string())?.0 as isize;
        let (tx, mut rx) = tauri::async_runtime::channel(1);
        view.with_webview(move |platform| {
            let result = unsafe { native::install(platform.controller(), app, label, parent_hwnd) }
                .map_err(|e| e.to_string());
            let _ = tx.try_send(result);
        })
        .map_err(|e| e.to_string())?;
        rx.recv()
            .await
            .ok_or("Context menu setup callback closed")?
    }
    #[cfg(target_os = "linux")]
    {
        use gtk::prelude::*;
        let (tx, mut rx) = tauri::async_runtime::channel(1);
        caller
            .with_webview(move |parent| {
                let main = gtk::glib::SendWeakRef::from(parent.inner().downgrade());
                let done = tx.clone();
                if let Err(error) = view.with_webview(move |child| {
                    native::install(child.inner(), main, app, label);
                    let _ = done.try_send(Ok(true));
                }) {
                    let _ = tx.try_send(Err(error.to_string()));
                }
            })
            .map_err(|e| e.to_string())?;
        rx.recv()
            .await
            .ok_or("Context menu setup callback closed")?
    }
    #[cfg(target_os = "macos")]
    {
        if mac_backend() == "system" {
            return Ok(false);
        }
        with_mac_view(view, move |child| mac::install(child, app, label)).await?;
        Ok(true)
    }
    #[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
    {
        let _ = view;
        Ok(false)
    }
}

#[tauri::command]
pub async fn browser_context_menu_finish(
    caller: Webview,
    app: AppHandle,
    label: String,
    request_id: String,
    command_id: Option<i32>,
) -> Result<(), String> {
    crate::browser::parent_only(&caller)?;
    let view = crate::browser::child(&app, &label)?;
    #[cfg(windows)]
    {
        let (tx, mut rx) = tauri::async_runtime::channel(1);
        view.with_webview(move |_| {
            let _ = tx.try_send(native::finish(&label, &request_id, command_id));
        })
        .map_err(|error| error.to_string())?;
        if let Some(image) = rx
            .recv()
            .await
            .ok_or("Context menu completion callback closed")??
        {
            windows_image::save(view, app, image).await;
        }
    }
    #[cfg(target_os = "linux")]
    {
        let (tx, mut rx) = tauri::async_runtime::channel(1);
        view.with_webview(move |_| {
            let result = native::finish(&label, &request_id, command_id);
            let _ = tx.try_send(result);
        })
        .map_err(|e| e.to_string())?;
        rx.recv()
            .await
            .ok_or("Context menu completion callback closed")??;
    }
    #[cfg(target_os = "macos")]
    with_mac_view(view, move |child| {
        mac::finish(child, &label, &request_id, command_id)
    })
    .await??;
    Ok(())
}

#[tauri::command]
pub async fn browser_context_menu_uninstall(
    caller: Webview,
    app: AppHandle,
    label: String,
) -> Result<(), String> {
    crate::browser::parent_only(&caller)?;
    let view = crate::browser::child(&app, &label)?;
    #[cfg(any(windows, target_os = "linux"))]
    {
        let (tx, mut rx) = tauri::async_runtime::channel(1);
        view.with_webview(move |_| {
            native::uninstall(&label);
            let _ = tx.try_send(());
        })
        .map_err(|e| e.to_string())?;
        rx.recv()
            .await
            .ok_or("Context menu cleanup callback closed")?;
    }
    #[cfg(target_os = "macos")]
    with_mac_view(view, |child| child.set_context_handler(None)).await?;
    Ok(())
}

// WebView2 objects stay on the UI thread, including deferred event arguments.
#[cfg(windows)]
mod native {
    use std::{
        cell::RefCell,
        collections::{HashMap, HashSet},
        sync::atomic::{AtomicU64, Ordering},
    };
    use tauri::{AppHandle, Emitter};
    use webview2_com::{
        ContextMenuRequestedEventHandler, FocusChangedEventHandler,
        Microsoft::Web::WebView2::Win32::*, NavigationStartingEventHandler,
    };
    use windows::{
        core::{Interface, PWSTR},
        Win32::{
            Foundation::{HWND, POINT},
            Graphics::Gdi::{ClientToScreen, ScreenToClient},
            UI::WindowsAndMessaging::{KillTimer, SetTimer},
        },
    };

    thread_local! {
        static VIEWS: RefCell<HashMap<String, Registration>> = RefCell::new(HashMap::new());
    }
    static NEXT_REQUEST: AtomicU64 = AtomicU64::new(1);

    struct Pending {
        id: String,
        args: ICoreWebView2ContextMenuRequestedEventArgs,
        deferral: ICoreWebView2Deferral,
        allowed: HashSet<i32>,
        save_image: Option<i32>,
        timer: usize,
    }
    impl Drop for Pending {
        fn drop(&mut self) {
            unsafe {
                if self.timer != 0 {
                    let _ = KillTimer(None, self.timer);
                }
                let _ = self.deferral.Complete();
            }
        }
    }
    struct Registration {
        app: AppHandle,
        controller: ICoreWebView2Controller,
        webview: ICoreWebView2_11,
        menu_token: Option<i64>,
        focus_token: Option<i64>,
        navigation_token: Option<i64>,
        pending: Option<Pending>,
    }
    impl Drop for Registration {
        fn drop(&mut self) {
            // Complete pending work before releasing the controller or its handlers.
            drop(self.pending.take());
            unsafe {
                if let Some(t) = self.menu_token {
                    let _ = self.webview.remove_ContextMenuRequested(t);
                }
                if let Some(t) = self.focus_token {
                    let _ = self.controller.remove_GotFocus(t);
                }
                if let Some(t) = self.navigation_token {
                    let _ = self.webview.remove_NavigationStarting(t);
                }
            }
        }
    }

    #[derive(serde::Serialize)]
    #[serde(rename_all = "camelCase")]
    struct Item {
        label: String,
        command_id: Option<i32>,
        disabled: bool,
        checked: bool,
        is_separator: bool,
    }

    // Existing React menu has no browser submenu renderer. Expose descendants as
    // labelled rows ("parent › item"), preserving enabled/checked state and IDs.
    unsafe fn read_items(
        collection: &ICoreWebView2ContextMenuItemCollection,
        prefix: &str,
        parent_enabled: bool,
        depth: usize,
        rows: &mut Vec<Item>,
        allowed: &mut HashSet<i32>,
        save_image: &mut Option<i32>,
    ) -> windows::core::Result<()> {
        if depth > 6 {
            return Ok(());
        }
        let mut count = 0;
        collection.Count(&mut count)?;
        for index in 0..count.min(128) {
            if rows.len() >= 256 {
                break;
            }
            let item = collection.GetValueAtIndex(index)?;
            // Match WebView2's unlocalized identifier, not the translated label
            // or request-specific command ID. This hides the menu entry only.
            let mut name = PWSTR::null();
            item.Name(&mut name)?;
            let name = webview2_com::take_pwstr(name);
            let is_save_image = name == "saveImageAs";
            if matches!(name.as_str(), "inspect" | "inspectElement" | "share") {
                continue;
            }
            let mut kind = COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND::default();
            item.Kind(&mut kind)?;
            if kind == COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SEPARATOR {
                rows.push(Item {
                    label: String::new(),
                    command_id: None,
                    disabled: false,
                    checked: false,
                    is_separator: true,
                });
                continue;
            }
            let mut text = PWSTR::null();
            item.Label(&mut text)?;
            let name = webview2_com::take_pwstr(text);
            let label = if prefix.is_empty() {
                name
            } else {
                format!("{prefix} › {name}")
            };
            let mut enabled = Default::default();
            item.IsEnabled(&mut enabled)?;
            let enabled = parent_enabled && enabled.as_bool();
            if kind == COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SUBMENU {
                read_items(
                    &item.Children()?,
                    &label,
                    enabled,
                    depth + 1,
                    rows,
                    allowed,
                    save_image,
                )?;
            } else {
                let mut id = -1;
                item.CommandId(&mut id)?;
                let mut checked = Default::default();
                item.IsChecked(&mut checked)?;
                if enabled {
                    allowed.insert(id);
                    if is_save_image {
                        *save_image = Some(id);
                    }
                }
                rows.push(Item {
                    label,
                    command_id: Some(id),
                    disabled: !enabled,
                    checked: checked.as_bool(),
                    is_separator: false,
                });
            }
        }
        Ok(())
    }

    pub fn finish(
        label: &str,
        id: &str,
        command: Option<i32>,
    ) -> Result<Option<super::windows_image::Image>, String> {
        let pending = VIEWS.with(|views| -> Result<Option<Pending>, String> {
            let mut views = views.borrow_mut();
            let Some(view) = views.get_mut(label) else {
                return Ok(None);
            };
            let Some(pending) = view.pending.as_ref() else {
                return Ok(None);
            };
            if pending.id != id {
                return Ok(None);
            } // Late cancellation of a replaced menu.
            if command.is_some_and(|c| !pending.allowed.contains(&c)) {
                return Err("Context menu command is not enabled for this request".into());
            }
            Ok(view.pending.take())
        })?;
        if let Some(pending) = pending {
            if let Some(command) = command {
                if pending.save_image == Some(command) {
                    return unsafe { super::windows_image::Image::from_menu(&pending.args) }
                        .map(Some)
                        .map_err(|error| error.to_string());
                }
                unsafe { pending.args.SetSelectedCommandId(command) }.map_err(|e| e.to_string())?;
            }
            // Drop completes the deferral exactly once, even on an error above.
        }
        Ok(None)
    }

    fn cancel(label: &str) {
        let work = VIEWS.with(|views| {
            let mut views = views.borrow_mut();
            let view = views.get_mut(label)?;
            Some((view.app.clone(), view.pending.take()?))
        });
        if let Some((app, pending)) = work {
            let _ = app.emit_to(
                "main",
                "browser-context-menu-dismiss",
                serde_json::json!({ "label": label, "requestId": pending.id }),
            );
            drop(pending);
        }
    }

    unsafe extern "system" fn expire(_hwnd: HWND, _message: u32, timer: usize, _time: u32) {
        let label = VIEWS.with(|views| {
            views
                .borrow()
                .iter()
                .find(|(_, v)| v.pending.as_ref().is_some_and(|p| p.timer == timer))
                .map(|(label, _)| label.clone())
        });
        if let Some(label) = label {
            cancel(&label);
        }
    }

    pub fn uninstall(label: &str) {
        cancel(label);
        let registration = VIEWS.with(|views| views.borrow_mut().remove(label));
        drop(registration); // COM may reenter; never drop while borrowing VIEWS.
    }

    pub fn print(controller: &ICoreWebView2Controller) -> windows::core::Result<()> {
        // Tauri calls this on the WebView2 controller's owning thread.
        unsafe {
            controller
                .CoreWebView2()?
                .cast::<ICoreWebView2_16>()?
                .ShowPrintUI(COREWEBVIEW2_PRINT_DIALOG_KIND_BROWSER)
        }
    }

    pub unsafe fn install(
        controller: ICoreWebView2Controller,
        app: AppHandle,
        label: String,
        parent_hwnd: isize,
    ) -> windows::core::Result<bool> {
        if VIEWS.with(|views| views.borrow().contains_key(&label)) {
            return Ok(true);
        }
        let core = controller.CoreWebView2()?;
        let Ok(webview) = core.cast::<ICoreWebView2_11>() else {
            return Ok(false);
        };
        // Keep native requests enabled; suppress only requests actually forwarded.
        core.Settings()?.SetAreDefaultContextMenusEnabled(true)?;
        let mut registration = Registration {
            app: app.clone(),
            controller: controller.clone(),
            webview: webview.clone(),
            menu_token: None,
            focus_token: None,
            navigation_token: None,
            pending: None,
        };
        let source = label.clone();
        let anchor_controller = controller.clone();
        let mut token = 0;
        webview.add_ContextMenuRequested(
            &ContextMenuRequestedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else {
                    return Ok(());
                };
                cancel(&source);
                let mut rows = Vec::new();
                let mut allowed = HashSet::new();
                let mut save_image = None;
                // Failure before SetHandled leaves the native menu available.
                if read_items(
                    &args.MenuItems()?,
                    "",
                    true,
                    0,
                    &mut rows,
                    &mut allowed,
                    &mut save_image,
                )
                .is_err()
                    || rows.is_empty()
                {
                    return Ok(());
                }
                // Removing the final command must not leave a dangling divider.
                while rows.last().is_some_and(|item| item.is_separator) {
                    rows.pop();
                }
                let mut point = POINT::default();
                args.Location(&mut point)?;
                // Context-menu locations are in the WebView's rasterization units,
                // whereas ClientToScreen consumes physical client pixels.
                let mut raster_scale = 1.0;
                anchor_controller
                    .cast::<ICoreWebView2Controller3>()?
                    .RasterizationScale(&mut raster_scale)?;
                point.x = (point.x as f64 * raster_scale).round() as i32;
                point.y = (point.y as f64 * raster_scale).round() as i32;
                // Composition moves the visual inside a fixed host HWND.
                let anchor = wry::webview_to_host_point(
                    &anchor_controller,
                    wry::dpi::PhysicalPosition::new(point.x, point.y),
                )
                .map_err(|_| windows::core::Error::from(windows::Win32::Foundation::E_FAIL))?;
                point.x = anchor.x;
                point.y = anchor.y;
                let mut child_hwnd = HWND::default();
                anchor_controller.ParentWindow(&mut child_hwnd)?;
                if !ClientToScreen(child_hwnd, &mut point).as_bool()
                    || !ScreenToClient(HWND(parent_hwnd as *mut _), &mut point).as_bool()
                {
                    return Ok(());
                }
                let deferral = args.GetDeferral()?;
                let timer = SetTimer(None, 0, 60_000, Some(expire));
                let pending = Pending {
                    id: NEXT_REQUEST.fetch_add(1, Ordering::Relaxed).to_string(),
                    args: args.clone(),
                    deferral,
                    allowed,
                    save_image,
                    timer,
                };
                if timer == 0 {
                    return Ok(());
                }
                let id = pending.id.clone();
                args.SetHandled(true)?;
                VIEWS.with(|views| {
                    if let Some(view) = views.borrow_mut().get_mut(&source) {
                        view.pending = Some(pending);
                    }
                });
                if app
                    .emit_to(
                        "main",
                        "browser-context-menu",
                        serde_json::json!({
                            "label": source, "requestId": id, "x": point.x, "y": point.y,
                            "items": rows,
                        }),
                    )
                    .is_err()
                {
                    args.SetHandled(false)?;
                    cancel(&source);
                }
                Ok(())
            })),
            &mut token,
        )?;
        registration.menu_token = Some(token);
        let source = label.clone();
        controller.add_GotFocus(
            &FocusChangedEventHandler::create(Box::new(move |_, _| {
                cancel(&source);
                Ok(())
            })),
            &mut token,
        )?;
        registration.focus_token = Some(token);
        let source = label.clone();
        core.add_NavigationStarting(
            &NavigationStartingEventHandler::create(Box::new(move |_, _| {
                cancel(&source);
                Ok(())
            })),
            &mut token,
        )?;
        registration.navigation_token = Some(token);
        VIEWS.with(|views| views.borrow_mut().insert(label, registration));
        Ok(true)
    }
}

#[cfg(target_os = "linux")]
#[path = "context_menu_linux.rs"]
mod native;

#[cfg(target_os = "macos")]
pub(crate) fn mac_backend() -> &'static str {
    if std::env::var("NAP_CONTEXT_MENU").as_deref() == Ok("system") {
        "system"
    } else {
        "appkit"
    }
}
