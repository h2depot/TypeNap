#[cfg(target_os = "macos")]
#[path = "mac_trackpad.rs"]
mod mac_trackpad;

use tauri::{AppHandle, Manager, Webview};

#[path = "trackpad_payload.rs"]
mod trackpad_payload;

#[cfg(target_os = "macos")]
#[path = "mac_mask.rs"]
mod mac_mask;

#[cfg(windows)]
#[path = "browser_composition.rs"]
mod composition;

fn forward_trackpad(app: &AppHandle, label: &str, text: &str) {
    use tauri::Emitter;
    let Some(payload) = trackpad_payload::parse(text, label) else {
        return;
    };
    let _ = app.emit_to("main", "browser-trackpad", payload);
}

#[tauri::command]
pub async fn browser_install_trackpad(
    caller: Webview,
    app: AppHandle,
    label: String,
) -> Result<(), String> {
    parent_only(&caller)?;
    let view = child(&app, &label)?;
    #[cfg(target_os = "macos")]
    mac_trackpad::install(&view, app.clone(), label.clone()).await?;
    #[cfg(windows)]
    {
        use webview2_com::{
            AddScriptToExecuteOnDocumentCreatedCompletedHandler, WebMessageReceivedEventHandler,
        };
        use windows::core::{HSTRING, PWSTR};
        let (tx, mut rx) = tauri::async_runtime::channel(1);
        let source = label.clone();
        view.with_webview(move |platform| {
            let result = (|| unsafe {
                let webview = platform.controller().CoreWebView2()?;
                let mut token = 0;
                webview.add_WebMessageReceived(
                    &WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
                        let Some(args) = args else {
                            return Ok(());
                        };
                        let mut text = PWSTR::null();
                        if args.TryGetWebMessageAsString(&mut text).is_err() {
                            return Ok(());
                        }
                        let text = webview2_com::take_pwstr(text);
                        forward_trackpad(&app, &source, &text);
                        Ok(())
                    })),
                    &mut token,
                )?;
                let current = webview.clone();
                let done = tx.clone();
                webview.AddScriptToExecuteOnDocumentCreated(
                    &HSTRING::from(include_str!("trackpad.js")),
                    &AddScriptToExecuteOnDocumentCreatedCompletedHandler::create(Box::new(
                        move |error, _| {
                            let result = error.and_then(|_| {
                                current.ExecuteScript(
                                    &HSTRING::from(include_str!("trackpad.js")),
                                    None,
                                )
                            });
                            let _ = done.try_send(result.map_err(|e| e.to_string()));
                            Ok(())
                        },
                    )),
                )?;
                Ok::<_, windows::core::Error>(())
            })();
            if let Err(error) = result {
                let _ = tx.try_send(Err(error.to_string()));
            }
        })
        .map_err(|e| e.to_string())?;
        rx.recv().await.ok_or("Trackpad setup callback closed")??;
    }
    #[cfg(target_os = "linux")]
    {
        use javascriptcore::ValueExt;
        use webkit2gtk::{
            UserContentInjectedFrames, UserContentManagerExt, UserScript, UserScriptInjectionTime,
            WebViewExt,
        };
        let (tx, mut rx) = tauri::async_runtime::channel(1);
        view.with_webview(move |platform| {
            let webview = platform.inner();
            let Some(manager) = webview.user_content_manager() else {
                let _ = tx.try_send(Err("Missing WebKit user content manager"));
                return;
            };
            let signal =
                manager.connect_script_message_received(Some("napTrackpad"), move |_, msg| {
                    if let Some(value) = msg.js_value().filter(|v| v.is_string()) {
                        forward_trackpad(&app, &label, &value.to_string());
                    }
                });
            if !manager.register_script_message_handler("napTrackpad") {
                use gtk::prelude::ObjectExt;
                manager.disconnect(signal);
                let _ = tx.try_send(Err("Cannot register WebKit trackpad handler"));
                return;
            }
            manager.add_script(&UserScript::new(
                include_str!("trackpad.js"),
                UserContentInjectedFrames::TopFrame,
                UserScriptInjectionTime::Start,
                &[],
                &[],
            ));
            let _ = tx.try_send(Ok(()));
        })
        .map_err(|e| e.to_string())?;
        rx.recv().await.ok_or("Trackpad setup callback closed")??;
        view.eval(include_str!("trackpad.js"))
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

include!("browser_geometry.rs");

#[cfg(windows)]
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
) -> Result<bool, String> {
    parent_only(&caller)?;
    let valid = |r: &BrowserRect| {
        [r.x, r.y, r.width, r.height]
            .iter()
            .all(|v| v.is_finite() && v.abs() <= 1_000_000.0)
            && r.width >= 0.0
            && r.height >= 0.0
    };
    if !valid(&bounds)
        || !valid(&host)
        || !valid(&clip)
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
    let view = child(&app, &label)?;
    #[cfg(target_os = "linux")]
    layout_gtk(&caller, &view, bounds, host, clip, overlays).await?;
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
                let result = mac_mask::apply(main, &bounds, &host, &clip, &overlays);
                if result.is_ok() {
                    main.set_overlay_passthrough(move |x, y| {
                        if !bounds.contains(x, y) {
                            return false;
                        }
                        let (x, y) = (x - host.x, y - host.y);
                        clip.contains(x, y) && !overlays.iter().any(|o| o.contains(x, y))
                    });
                }
                let _ = tx.try_send(result);
            })
            .map_err(|e| e.to_string())?;
        rx.recv().await.ok_or("Browser mask callback closed")??;
    }
    #[cfg(windows)]
    {
        let scale = view.window().scale_factor().map_err(|e| e.to_string())?;
        let (tx, mut rx) = tauri::async_runtime::channel(1);
        view.with_webview(move |platform| {
            let result = composition::apply(
                &platform.controller(),
                &bounds,
                &host,
                &clip,
                &overlays,
                scale,
            );
            if result.is_ok() {
                unsafe {
                    let mut hwnd = windows::Win32::Foundation::HWND::default();
                    if platform.controller().ParentWindow(&mut hwnd).is_ok() {
                        let _ = windows::Win32::UI::Input::KeyboardAndMouse::EnableWindow(
                            hwnd,
                            interactive,
                        );
                    }
                }
            }
            let _ = tx.try_send(result);
        })
        .map_err(|e| e.to_string())?;
        rx.recv().await.ok_or("Browser layout callback closed")??;
    }
    Ok(cfg!(target_os = "linux"))
}

#[cfg(target_os = "linux")]
#[path = "swipe_layout.rs"]
mod swipe_layout;

#[cfg(target_os = "linux")]
async fn layout_gtk(
    parent: &Webview,
    child: &Webview,
    bounds: BrowserRect,
    host: BrowserRect,
    clip: BrowserRect,
    overlays: Vec<BrowserOverlay>,
) -> Result<(), String> {
    use gtk::prelude::*;
    use webkit2gtk::WebViewExt;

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
                            let layout = swipe_layout::create();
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
                    swipe_layout::apply(&layout, &child, &host, &bounds, attach)?;
                    if attach {
                        let weak_main = main.downgrade();
                        child.connect_unmap(move |_| {
                            if let Some(main) = weak_main.upgrade() {
                                main.input_shape_combine_region(None);
                            }
                        });
                        let weak_main = main.downgrade();
                        child.connect_map(move |child| {
                            if let Some(main) = weak_main.upgrade() {
                                if let Some(region) = unsafe {
                                    child.data::<gtk::cairo::Region>("browser-parent-input")
                                } {
                                    main.input_shape_combine_region(Some(unsafe {
                                        region.as_ref()
                                    }));
                                }
                            }
                        });
                    }

                    let rectangle = |rect: &BrowserRect| {
                        let left = rect.x.floor() as i32;
                        let top = rect.y.floor() as i32;
                        let right = (rect.x + rect.width).ceil() as i32;
                        let bottom = (rect.y + rect.height).ceil() as i32;
                        gtk::cairo::RectangleInt::new(left, top, right - left, bottom - top)
                    };
                    // GTK clips the input region to the window. Cover future
                    // allocations too, since a resize can be pending here.
                    let region = gtk::cairo::Region::create_rectangle(
                        &gtk::cairo::RectangleInt::new(0, 0, 2_000_000, 2_000_000),
                    );
                    // Cache the stationary viewport and overlay holes at zero offset.
                    let left = (host.x + clip.x).max(host.x.round());
                    let top = (host.y + clip.y).max(bounds.y.round());
                    let browser_area = BrowserRect {
                        x: left,
                        y: top,
                        width: ((host.x + clip.x + clip.width)
                            .min(host.x.round() + bounds.width.round())
                            - left)
                            .max(0.),
                        height: ((host.y + clip.y + clip.height)
                            .min(bounds.y.round() + bounds.height.round())
                            - top)
                            .max(0.),
                    };
                    region
                        .subtract_rectangle(&rectangle(&browser_area))
                        .map_err(|_| "Could not create GTK browser input region")?;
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
                    swipe_layout::cache(&child, &main, &layout, region, &host, &bounds)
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
#[cfg(target_os = "linux")]
#[tauri::command]
pub async fn browser_swipe_offset(
    caller: Webview,
    app: AppHandle,
    label: String,
    offset: i32,
) -> Result<f64, String> {
    parent_only(&caller)?;
    let view = child(&app, &label)?;
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    view.with_webview(move |platform| {
        let start = std::time::Instant::now();
        let result = swipe_layout::update(&platform.inner(), offset)
            .map(|_| start.elapsed().as_secs_f64() * 1000.);
        let _ = tx.try_send(result);
    })
    .map_err(|err| err.to_string())?;
    Ok(rx.recv().await.ok_or("GTK swipe callback closed")??)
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
