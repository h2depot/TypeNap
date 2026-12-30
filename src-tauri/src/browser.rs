use tauri::{AppHandle, Manager, Webview};

#[cfg(target_os = "macos")]
#[path = "mac_mask.rs"]
mod mac_mask;

#[cfg(windows)]
#[path = "browser_composition.rs"]
mod composition;

#[cfg(windows)]
#[path = "browser_scene_transaction.rs"]
mod scene_transaction;

include!("browser_geometry.rs");

#[cfg(all(windows, test))]
fn physical_rect(rect: &BrowserRect, scale: f64) -> windows::Win32::Foundation::RECT {
    // Round all shapes on the same physical-pixel grid. Outward floor/ceil
    // rounding could turn a zero-width offscreen clip into a visible pixel.
    windows::Win32::Foundation::RECT {
        left: (rect.x * scale).round() as i32,
        top: (rect.y * scale).round() as i32,
        right: ((rect.x + rect.width) * scale).round() as i32,
        bottom: ((rect.y + rect.height) * scale).round() as i32,
    }
}

// CSS/logical pixels. bounds is moving content, host is the fixed viewport;
// clip and overlay shapes are relative to host, never to the moving content.
#[tauri::command]
pub async fn browser_layout(
    caller: Webview,
    app: AppHandle,
    label: String,
    bounds: BrowserRect,
    host: BrowserRect,
    clip: BrowserRect,
    overlays: Vec<BrowserOverlay>,
    interactive: bool,
    viewport: Option<BrowserViewport>,
    pixel_ratio: Option<f64>,
) -> Result<bool, String> {
    apply_browser_layout(
        caller,
        app,
        label,
        bounds,
        host,
        clip,
        overlays,
        interactive,
        viewport,
        pixel_ratio,
        true,
    )
    .await
}

#[cfg(windows)]
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserSceneLayout {
    #[serde(flatten)]
    update: BrowserSceneUpdate,
    label: String,
    zoom: Option<BrowserContentZoom>,
}

#[cfg(windows)]
#[derive(serde::Deserialize)]
struct BrowserContentZoom {
    x: f64,
    y: f64,
    scale: f32,
}

#[cfg(windows)]
#[derive(serde::Deserialize)]
#[serde(untagged)]
enum BrowserSceneUpdate {
    Position {
        position: BrowserPoint,
        #[serde(rename = "pixelRatio")]
        pixel_ratio: f64,
    },
    Layout(BrowserFullLayout),
}

#[cfg(windows)]
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct BrowserFullLayout {
    bounds: BrowserRect,
    host: BrowserRect,
    clip: BrowserRect,
    overlays: Vec<BrowserOverlay>,
    interactive: bool,
    viewport: Option<BrowserViewport>,
    pixel_ratio: Option<f64>,
}

// Tauri/WRY dispatches with_webview inline when already on its UI thread. Keep
// COM controllers on that thread, and fail rather than blocking if that contract
// is ever changed by a runtime update.
#[cfg(windows)]
fn scene_controller(
    view: &Webview,
    apply: impl FnOnce(
            &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller,
        ) -> Result<(), String>
        + Send
        + 'static,
) -> Result<(), String> {
    let (tx, rx) = std::sync::mpsc::sync_channel(1);
    view.with_webview(move |platform| {
        let _ = tx.try_send(apply(&platform.controller()));
    })
    .map_err(|e| e.to_string())?;
    rx.try_recv()
        .map_err(|_| "Scene callback was not run inline on the UI thread".to_string())?
}

#[tauri::command]
pub async fn browser_set_visible(
    caller: Webview,
    app: AppHandle,
    label: String,
    visible: bool,
) -> Result<(), String> {
    parent_only(&caller)?;
    let view = child(&app, &label)?;
    if view.window().label() != caller.window().label() {
        return Err("Browser belongs to another window".into());
    }
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    caller
        .run_on_main_thread(move || {
            #[cfg(windows)]
            let result = scene_controller(&view, move |controller| {
                wry::set_composition_visibility(controller, visible).map_err(|e| e.to_string())
            });
            #[cfg(not(windows))]
            let result = if visible { view.show() } else { view.hide() }.map_err(|e| e.to_string());
            let _ = tx.try_send(result);
        })
        .map_err(|e| e.to_string())?;
    rx.recv().await.ok_or_else(|| "Browser visibility callback closed".to_string())?
}

#[cfg(windows)]
#[tauri::command]
pub async fn browser_trackpad_zoom_install(
    caller: Webview,
    app: AppHandle,
    label: String,
) -> Result<(), String> {
    use tauri::Emitter;

    parent_only(&caller)?;
    let view = child(&app, &label)?;
    if view.window().label() != caller.window().label() {
        return Err("Browser belongs to another window".into());
    }
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    view.with_webview(move |platform| {
        let result =
            wry::set_composition_wheel_handler(&platform.controller(), move |point, delta, pinch| {
                let _ = app.emit_to(
                    "main",
                    "browser-trackpad-wheel",
                    serde_json::json!({
                        "label": label, "x": point.x, "y": point.y,
                        "deltaX": delta.x, "deltaY": delta.y, "pinch": pinch,
                    }),
                );
            });
        let _ = tx.try_send(result.map_err(|e| e.to_string()));
    })
    .map_err(|e| e.to_string())?;
    rx.recv().await.ok_or("Browser zoom setup callback closed")?
}

#[cfg(windows)]
#[tauri::command]
pub async fn browser_scene_layout(
    caller: Webview,
    app: AppHandle,
    layouts: Vec<BrowserSceneLayout>,
) -> Result<(), String> {
    parent_only(&caller)?;
    if layouts.len() > 20 {
        return Err("Too many browser layouts".into());
    }
    let mut prepared = Vec::with_capacity(layouts.len());
    for layout in layouts {
        let view = child(&app, &layout.label)?;
        if view.window().label() != caller.window().label() {
            return Err("Browser belongs to another window".into());
        }
        let zoom = layout.zoom.unwrap_or(BrowserContentZoom {
            x: 0.0,
            y: 0.0,
            scale: 1.0,
        });
        if ![zoom.x, zoom.y]
            .iter()
            .all(|v| v.is_finite() && v.abs() <= 2_000_000.0)
            || !(1.0..=3.0).contains(&zoom.scale)
        {
            return Err("Invalid browser content zoom".into());
        }
        let scale = match &layout.update {
            BrowserSceneUpdate::Position {
                position,
                pixel_ratio,
            } => {
                if ![position.x, position.y]
                    .iter()
                    .all(|v| v.is_finite() && v.abs() <= 1_000_000.0)
                    || !pixel_ratio.is_finite()
                    || *pixel_ratio <= 0.0
                    || *pixel_ratio > 100.0
                {
                    return Err("Invalid browser position".into());
                }
                *pixel_ratio
            }
            BrowserSceneUpdate::Layout(layout) => {
                validate_browser_layout(
                    &layout.bounds,
                    &layout.host,
                    &layout.clip,
                    &layout.overlays,
                    layout.viewport.as_ref(),
                    layout.pixel_ratio,
                )?;
                match layout.pixel_ratio {
                    Some(ratio) => ratio,
                    None => view.window().scale_factor().map_err(|e| e.to_string())?,
                }
            }
        };
        let zoom_offset =
            wry::dpi::PhysicalPosition::new((zoom.x * scale) as f32, (zoom.y * scale) as f32);
        prepared.push((view, layout.update, scale, zoom_offset, zoom.scale));
    }
    let Some((scene_view, ..)) = prepared.first() else {
        return Ok(());
    };
    let scene_view = scene_view.clone();
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    caller
        .run_on_main_thread(move || {
            // One UI task owns begin, every page update and the final Commit.
            // No executor/UI handshake can insert a render turn mid-frame.
            let result = scene_transaction::apply(
                || {
                    scene_controller(&scene_view, |controller| {
                        wry::begin_composition_scene(controller).map_err(|e| e.to_string())
                    })
                },
                prepared,
                |(view, update, scale, zoom_offset, content_scale)| {
                    scene_controller(&view, move |controller| match update {
                        BrowserSceneUpdate::Position { position, .. } => {
                            wry::set_composition_transform(
                                controller,
                                wry::dpi::PhysicalPosition::new(
                                    position.x * scale,
                                    position.y * scale,
                                ),
                                zoom_offset,
                                content_scale,
                            )
                            .map_err(|e| e.to_string())
                        }
                        BrowserSceneUpdate::Layout(layout) => composition::apply(
                            controller,
                            &layout.bounds,
                            &layout.host,
                            &layout.clip,
                            layout.viewport.as_ref(),
                            &layout.overlays,
                            scale,
                            zoom_offset,
                            content_scale,
                            layout.interactive,
                            false,
                        ),
                    })
                },
                || {
                    scene_controller(&scene_view, |controller| {
                        wry::end_composition_scene(controller).map_err(|e| e.to_string())
                    })
                },
            );
            let _ = tx.try_send(result);
        })
        .map_err(|e| e.to_string())?;
    rx.recv().await.ok_or("Scene frame callback closed")?
}

// CSS/logical pixels. bounds is moving content, host is the fixed viewport;
// clip and overlay shapes are relative to host, never to the moving content.
async fn apply_browser_layout(
    caller: Webview,
    app: AppHandle,
    label: String,
    bounds: BrowserRect,
    host: BrowserRect,
    clip: BrowserRect,
    overlays: Vec<BrowserOverlay>,
    interactive: bool,
    viewport: Option<BrowserViewport>,
    pixel_ratio: Option<f64>,
    #[cfg_attr(target_os = "linux", allow(unused_variables))] commit: bool,
) -> Result<bool, String> {
    parent_only(&caller)?;
    validate_browser_layout(
        &bounds,
        &host,
        &clip,
        &overlays,
        viewport.as_ref(),
        pixel_ratio,
    )?;
    let view = child(&app, &label)?;
    #[cfg(target_os = "linux")]
    layout_gtk(&caller, &view, bounds, host, clip, overlays, interactive).await?;
    #[cfg(all(not(windows), not(target_os = "linux")))]
    view.set_bounds(tauri::Rect {
        position: tauri::LogicalPosition::new(bounds.x, bounds.y).into(),
        size: tauri::LogicalSize::new(bounds.width.max(1.0), bounds.height.max(1.0)).into(),
    })
    .map_err(|e| e.to_string())?;
    #[cfg(target_os = "macos")]
    {
        let (tx, mut rx) = tauri::async_runtime::channel(1);
        caller
            .with_webview(move |platform| {
                // The pinned WRY backend supplies a live WryWebView on main.
                let main = unsafe { &*platform.inner().cast::<wry::WryWebView>() };
                // Both callbacks run on AppKit's UI thread; the child must be
                // clipped even where the foreground React surface is transparent.
                let (clip_tx, clip_rx) = std::sync::mpsc::sync_channel(1);
                let child_bounds = bounds;
                let child_host = host;
                let child_clip = clip;
                let child_viewport = viewport;
                let result = view.with_webview(move |platform| {
                    let child = unsafe { &*platform.inner().cast::<wry::WryWebView>() };
                    let _ = clip_tx.send(mac_mask::clip_child(child, &child_bounds, &child_host, &child_clip, child_viewport.as_ref()));
                }).map_err(|e| e.to_string()).and_then(|_| {
                    clip_rx.try_recv().map_err(|_| "Browser clip callback was not run inline".to_string())?
                }).and_then(|_| mac_mask::apply(main, &label, &bounds, &host, &clip, &overlays, viewport.as_ref()));
                if result.is_ok() {
                    main.set_overlay_passthrough(move |x, y| {
                        if !bounds.contains(x, y) {
                            return false;
                        }
                        let (x, y) = (x - host.x, y - host.y);
                        interactive && clip.contains(x, y)
                            && viewport.as_ref().is_none_or(|v| v.contains(x, y))
                            && !overlays.iter().any(|o| o.contains(x, y))
                    });
                }
                let _ = tx.try_send(result);
            })
            .map_err(|e| e.to_string())?;
        rx.recv().await.ok_or("Browser mask callback closed")??;
    }
    #[cfg(windows)]
    {
        // DOM geometry is in parent CSS pixels, including parent WebView zoom.
        let scale = match pixel_ratio {
            Some(ratio) => ratio,
            None => view.window().scale_factor().map_err(|e| e.to_string())?,
        };
        let (tx, mut rx) = tauri::async_runtime::channel(1);
        view.with_webview(move |platform| {
            let result = composition::apply(
                &platform.controller(),
                &bounds,
                &host,
                &clip,
                viewport.as_ref(),
                &overlays,
                scale,
                wry::dpi::PhysicalPosition::new(0.0, 0.0),
                1.0,
                interactive,
                commit,
            );
            let _ = tx.try_send(result);
        })
        .map_err(|e| e.to_string())?;
        rx.recv().await.ok_or("Browser layout callback closed")??;
    }
    Ok(cfg!(target_os = "linux"))
}

// Only clear the mask belonging to this child: another tab may already be visible.
#[cfg(target_os = "macos")]
#[tauri::command]
pub async fn browser_clear_layout(caller: Webview, label: String) -> Result<(), String> {
    parent_only(&caller)?;
    if !label.starts_with("search-") { return Err("Invalid browser label".into()); }
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    caller.with_webview(move |platform| {
        // SAFETY: Tauri supplies the live parent view on AppKit's main thread.
        let main = unsafe { &*platform.inner().cast::<wry::WryWebView>() };
        mac_mask::clear(main, &label);
        let _ = tx.try_send(());
    }).map_err(|e| e.to_string())?;
    rx.recv().await.ok_or_else(|| "Browser mask cleanup callback closed".into())
}

fn validate_browser_layout(
    bounds: &BrowserRect,
    host: &BrowserRect,
    clip: &BrowserRect,
    overlays: &[BrowserOverlay],
    viewport: Option<&BrowserViewport>,
    pixel_ratio: Option<f64>,
) -> Result<(), String> {
    let valid = |r: &BrowserRect| {
        [r.x, r.y, r.width, r.height]
            .iter()
            .all(|v| v.is_finite() && v.abs() <= 1_000_000.0)
            && r.width >= 0.0
            && r.height >= 0.0
    };
    if !valid(bounds)
        || !valid(host)
        || !valid(clip)
        || pixel_ratio.is_some_and(|ratio| !ratio.is_finite() || ratio <= 0.0 || ratio > 100.0)
        || viewport.as_ref().is_some_and(|viewport| {
            !valid(&viewport.rect)
                || viewport.radii.iter().any(|r| {
                    !r.x.is_finite()
                        || !r.y.is_finite()
                        || r.x < 0.0
                        || r.y < 0.0
                        || r.x > 1_000_000.0
                        || r.y > 1_000_000.0
                })
        })
        || overlays.len() > 128
        || !overlays.iter().all(|o| {
            valid(&o.rect)
                && o.round_radius.as_ref().is_none_or(|r| {
                    r.x.is_finite()
                        && r.y.is_finite()
                        && r.x >= 0.0
                        && r.y >= 0.0
                        && r.x <= 1_000_000.0
                        && r.y <= 1_000_000.0
                })
                && (o.points.is_empty() || (3..=128).contains(&o.points.len()))
                && o.points.iter().all(|p| {
                    p.x.is_finite()
                        && p.y.is_finite()
                        && p.x.abs() <= 1_000_000.0
                        && p.y.abs() <= 1_000_000.0
                })
        })
    {
        return Err("Invalid browser layout".into());
    }
    Ok(())
}

#[cfg(target_os = "linux")]
async fn layout_gtk(
    parent: &Webview,
    child: &Webview,
    bounds: BrowserRect,
    host: BrowserRect,
    clip: BrowserRect,
    overlays: Vec<BrowserOverlay>,
    interactive: bool,
) -> Result<(), String> {
    use gtk::prelude::*;
    use webkit2gtk::{WebView, WebViewExt};

    const INPUT_OWNER: &str = "browser-input-owner";
    const INPUT_REGION: &str = "browser-parent-input";
    fn set_input_region(main: &WebView, child: &WebView, region: &gtk::cairo::Region) {
        main.input_shape_combine_region(Some(region));
        // GTK object data belongs to this UI thread and always uses this type.
        unsafe { main.set_data(INPUT_OWNER, child.downgrade()) };
    }

    let (tx, mut rx) = tauri::async_runtime::channel(1);
    let child = child.clone();
    parent
        .with_webview(move |platform| {
            let main = gtk::glib::SendWeakRef::from(platform.inner().downgrade());
            let done = tx.clone();
            let scheduled = child.with_webview(move |platform| {
                let result = (|| {
                    let child = platform.inner();
                    let main = main.upgrade().ok_or("Main WebView was closed")?;
                    let main_container = main.parent().ok_or("Main WebView has no GTK parent")?;
                    let layout =
                        if let Some(overlay) = main_container.downcast_ref::<gtk::Overlay>() {
                            overlay
                                .children()
                                .into_iter()
                                .find_map(|widget| widget.downcast::<gtk::Layout>().ok())
                                .ok_or("Missing GTK WebView layout container")?
                        } else {
                            let vbox = main_container
                                .downcast::<gtk::Box>()
                                .map_err(|_| "Unexpected GTK parent for the main WebView")?;
                            let overlay = gtk::Overlay::new();
                            let layout = gtk::Layout::default();
                            layout.connect_size_allocate(|layout, allocation| {
                                layout.set_size(
                                    allocation.width().max(1) as u32,
                                    allocation.height().max(1) as u32,
                                );
                            });
                            let position = vbox.child_property::<i32>(&main, "position");
                            vbox.remove(&main);
                            // The browser is below the transparent React WebView.
                            overlay.add(&gtk::DrawingArea::new());
                            overlay.add_overlay(&layout);
                            overlay.set_overlay_pass_through(&layout, true);
                            main.set_hexpand(true);
                            main.set_vexpand(true);
                            main.set_halign(gtk::Align::Fill);
                            main.set_valign(gtk::Align::Fill);
                            main.set_background_color(&gtk::gdk::RGBA::new(0.0, 0.0, 0.0, 0.0));
                            overlay.add_overlay(&main);
                            // GtkOverlay wraps each layer in its own GdkWindow. Let
                            // hits outside main's input shape reach the browser below.
                            // Main's own window still handles React controls and menus.
                            overlay.set_overlay_pass_through(&main, true);
                            vbox.pack_start(&overlay, true, true, 0);
                            vbox.reorder_child(&overlay, position);
                            layout.show();
                            overlay.show();
                            layout
                        };

                    let container = child.parent().ok_or("Child WebView has no GTK parent")?;
                    let attach = container != layout;
                    if attach {
                        let container = container
                            .downcast::<gtk::Box>()
                            .map_err(|_| "Unexpected GTK parent for the child WebView")?;
                        container.remove(&child);
                    }
                    let zoom = main.zoom_level();
                    let width = (bounds.width * zoom).round().max(1.0) as i32;
                    let height = (bounds.height * zoom).round().max(1.0) as i32;
                    let x = (bounds.x * zoom).round() as i32;
                    let y = (bounds.y * zoom).round() as i32;
                    if child.size_request() != (width, height) {
                        child.set_size_request(width, height);
                    }
                    if attach {
                        layout.put(&child, x, y);
                    } else if layout.child_x(&child) != x || layout.child_y(&child) != y {
                        layout.move_(&child, x, y);
                    }
                    if attach {
                        let weak_main = main.downgrade();
                        child.connect_unmap(move |child| {
                            if let Some(main) = weak_main.upgrade() {
                                // A previous tab may unmap after the next one is shown.
                                let owner = unsafe {
                                    main.data::<gtk::glib::WeakRef<WebView>>(INPUT_OWNER)
                                        .and_then(|owner| owner.as_ref().upgrade())
                                };
                                if owner.as_ref() == Some(child) {
                                    main.input_shape_combine_region(None);
                                    unsafe { main.steal_data::<gtk::glib::WeakRef<WebView>>(INPUT_OWNER) };
                                }
                            }
                        });
                        let weak_main = main.downgrade();
                        child.connect_map(move |child| {
                            if let Some(main) = weak_main.upgrade() {
                                if let Some(region) = unsafe {
                                    child.data::<gtk::cairo::Region>(INPUT_REGION)
                                } {
                                    set_input_region(&main, child, unsafe { region.as_ref() });
                                }
                            }
                        });
                    }

                    let rectangle = |rect: &BrowserRect| {
                        let left = (rect.x * zoom).round() as i32;
                        let top = (rect.y * zoom).round() as i32;
                        let right = ((rect.x + rect.width) * zoom).round() as i32;
                        let bottom = ((rect.y + rect.height) * zoom).round() as i32;
                        gtk::cairo::RectangleInt::new(left, top, right - left, bottom - top)
                    };
                    // GTK clips the input region to the window. Cover future
                    // allocations too, since a resize can be pending here.
                    let region = gtk::cairo::Region::create_rectangle(
                        &gtk::cairo::RectangleInt::new(0, 0, 2_000_000, 2_000_000),
                    );
                    let left = (host.x + clip.x).max(bounds.x);
                    let top = (host.y + clip.y).max(bounds.y);
                    let browser_area = BrowserRect {
                        x: left,
                        y: top,
                        width: ((host.x + clip.x + clip.width)
                            .min(bounds.x + bounds.width)
                            - left)
                            .max(0.),
                        height: ((host.y + clip.y + clip.height)
                            .min(bounds.y + bounds.height)
                            - top)
                            .max(0.),
                    };
                    if interactive {
                        region
                            .subtract_rectangle(&rectangle(&browser_area))
                            .map_err(|_| "Could not create GTK browser input region")?;
                    }
                    for overlay in &overlays {
                        let rect = BrowserRect {
                            x: host.x + overlay.rect.x,
                            y: host.y + overlay.rect.y,
                            width: overlay.rect.width,
                            height: overlay.rect.height,
                        };
                        region
                            .union_rectangle(&rectangle(&rect))
                            .map_err(|_| "Could not create GTK overlay input region")?;
                    }
                    if child.is_mapped() {
                        set_input_region(&main, &child, &region);
                    }
                    // Owned by the child, accessed exclusively on the GTK thread.
                    unsafe { child.set_data(INPUT_REGION, region) };
                    Ok::<(), &'static str>(())
                })();
                let _ = done.try_send(result);
            });
            if scheduled.is_err() {
                let _ = tx.try_send(Err("Could not access the GTK child WebView"));
            }
        })
        .map_err(|err| err.to_string())?;
    rx.recv().await.ok_or("GTK layout callback closed")??;
    Ok(())
}
pub(crate) fn parent_only(caller: &Webview) -> Result<(), String> {
    if caller.label() != "main" {
        return Err("Only the parent UI may control the browser".into());
    }
    Ok(())
}
pub(crate) fn child(app: &AppHandle, label: &str) -> Result<Webview, String> {
    if !label.starts_with("search-") {
        return Err("Invalid browser label".into());
    }
    app.get_webview(label)
        .ok_or_else(|| "Browser is not ready".into())
}
#[cfg(all(test, windows))]
mod layout_tests {
    use super::{physical_rect, BrowserRect};

    #[test]
    fn offscreen_empty_clips_stay_empty_at_fractional_dpi() {
        for scale in [1.0, 1.25, 1.5, 2.0] {
            for origin in [-493.3, -0.3, 0.3, 493.3] {
                let vertical = physical_rect(
                    &BrowserRect {
                        x: origin,
                        y: 0.0,
                        width: 0.0,
                        height: 300.0,
                    },
                    scale,
                );
                assert_eq!(vertical.left, vertical.right);
                let horizontal = physical_rect(
                    &BrowserRect {
                        x: 0.0,
                        y: origin,
                        width: 500.0,
                        height: 0.0,
                    },
                    scale,
                );
                assert_eq!(horizontal.top, horizontal.bottom);
            }
        }
    }

    #[test]
    fn adjacent_regions_share_an_edge_without_a_pixel_gap_or_overlap() {
        for scale in [1.0, 1.25, 1.5, 2.0] {
            let first = physical_rect(
                &BrowserRect {
                    x: -23.7,
                    y: -23.7,
                    width: 100.2,
                    height: 100.2,
                },
                scale,
            );
            let second = physical_rect(
                &BrowserRect {
                    x: 76.5,
                    y: 76.5,
                    width: 100.2,
                    height: 100.2,
                },
                scale,
            );
            assert_eq!(first.right, second.left);
            assert_eq!(first.bottom, second.top);
        }
    }
}

#[cfg(test)]
mod overlay_tests {
    use super::*;

    #[test]
    fn viewport_excludes_bottom_strip_and_rounded_corners() {
        let viewport = BrowserViewport {
            rect: BrowserRect { x: 0., y: 0., width: 200., height: 100. },
            radii: [
                BrowserPoint { x: 0., y: 0. }, BrowserPoint { x: 0., y: 0. },
                BrowserPoint { x: 12., y: 12. }, BrowserPoint { x: 20., y: 20. },
            ],
            react_frame: true,
        };
        assert!(viewport.contains(0., 0.));
        assert!(viewport.contains(100., 99.));
        assert!(!viewport.contains(100., 100.));
        assert!(!viewport.contains(1., 99.));
        assert!(!viewport.contains(199., 99.));
        assert!(viewport.contains(20., 99.));
        assert!(viewport.contains(188., 99.));
    }

    #[test]
    fn foreground_hit_regions_use_host_coordinates() {
        let mut overlay = BrowserOverlay {
            rect: BrowserRect {
                x: 30.,
                y: 10.,
                width: 20.,
                height: 20.,
            },
            round_radius: Some(BrowserPoint { x: 5., y: 5. }),
            points: vec![],
        };
        assert!(overlay.contains(40., 10.));
        assert!(!overlay.contains(31., 11.));
        assert!(!overlay.contains(50., 20.));
        overlay.round_radius = None;
        assert!(overlay.contains(31., 11.));
        overlay.points = [(40., 10.), (50., 20.), (40., 30.), (30., 20.)]
            .map(|(x, y)| BrowserPoint { x, y })
            .into();
        assert!(overlay.contains(40., 20.));
        assert!(!overlay.contains(33., 13.));
    }
}
