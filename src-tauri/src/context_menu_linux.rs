use gtk::{glib, prelude::*};
use std::{
    cell::RefCell,
    collections::HashMap,
    sync::atomic::{AtomicU64, Ordering},
};
use tauri::{AppHandle, Emitter};
use webkit2gtk::{
    ContextMenuAction as Action, ContextMenuExt, ContextMenuItemExt, DownloadExt, HitTestResultExt,
    PrintOperationExt, WebView, WebViewExt,
};

enum Command {
    Edit(&'static str),
    CopyUri(String),
    Print,
    SavePage,
    Download(String),
    Back,
    Forward,
    Reload,
    Stop,
}

struct Pending {
    id: String,
    commands: Vec<Command>,
}

struct Binding {
    view: glib::WeakRef<WebView>,
    signals: Vec<glib::SignalHandlerId>,
    window_signal: Option<(glib::WeakRef<gtk::Window>, glib::SignalHandlerId)>,
    pending: Option<Pending>,
}

thread_local! {
    static VIEWS: RefCell<HashMap<String, Binding>> = RefCell::new(HashMap::new());
}
static NEXT: AtomicU64 = AtomicU64::new(1);

pub fn uninstall(label: &str) {
    if let Some(binding) = VIEWS.with(|views| views.borrow_mut().remove(label)) {
        if let Some((window, signal)) = binding.window_signal {
            if let Some(window) = window.upgrade() {
                window.disconnect(signal);
            }
        }
        if let Some(view) = binding.view.upgrade() {
            for signal in binding.signals {
                view.disconnect(signal);
            }
        }
    }
}

pub fn finish(label: &str, id: &str, command: Option<i32>) -> Result<(), String> {
    let current = VIEWS.with(|views| {
        let mut views = views.borrow_mut();
        let binding = views.get_mut(label)?;
        if binding.pending.as_ref()?.id != id {
            return None;
        }
        Some((binding.view.upgrade()?, binding.pending.take()?))
    });
    let (Some((view, pending)), Some(index)) = (current, command) else {
        return Ok(());
    };
    let action = pending
        .commands
        .get(index as usize)
        .ok_or("Invalid context menu command")?;
    view.grab_focus();
    match action {
        Command::Edit(name) => view.execute_editing_command(name),
        Command::CopyUri(uri) => view.clipboard(&gtk::gdk::SELECTION_CLIPBOARD).set_text(uri),
        Command::Print => {
            let operation = webkit2gtk::PrintOperation::new(&view);
            operation.connect_failed(|_, err| show_error("印刷できませんでした", err));
            operation.run_dialog(parent(&view).as_ref());
        }
        Command::SavePage => {
            if let Some(file) = destination(&view, "ページを保存（MHTML）", "page.mhtml") {
                view.save_to_file(
                    &file,
                    webkit2gtk::SaveMode::Mhtml,
                    None::<&gtk::gio::Cancellable>,
                    |result| {
                        if let Err(err) = result {
                            show_error("ページを保存できませんでした", &err);
                        }
                    },
                );
            }
        }
        Command::Download(uri) => {
            let download = view
                .download_uri(uri)
                .ok_or("ダウンロードを開始できませんでした")?;
            let weak = view.downgrade();
            download.connect_decide_destination(move |download, name| {
                let file = weak
                    .upgrade()
                    .and_then(|view| destination(&view, "名前を付けて保存", name));
                if let Some(file) = file {
                    download.set_allow_overwrite(true);
                    download.set_destination(&file.uri());
                } else {
                    download.cancel();
                }
                true
            });
            download.connect_failed(|_, err| {
                if !err.matches(webkit2gtk::DownloadError::CancelledByUser) {
                    show_error("ダウンロードできませんでした", err);
                }
            });
        }
        Command::Back => view.go_back(),
        Command::Forward => view.go_forward(),
        Command::Reload => view.reload(),
        Command::Stop => view.stop_loading(),
    }
    Ok(())
}

fn parent(view: &WebView) -> Option<gtk::Window> {
    view.toplevel()?.downcast().ok()
}

fn destination(view: &WebView, title: &str, name: &str) -> Option<gtk::gio::File> {
    let window = parent(view)?;
    let dialog = gtk::FileChooserDialog::with_buttons(
        Some(title),
        Some(&window),
        gtk::FileChooserAction::Save,
        &[
            ("キャンセル", gtk::ResponseType::Cancel),
            ("保存", gtk::ResponseType::Accept),
        ],
    );
    dialog.set_do_overwrite_confirmation(true);
    dialog.set_current_name(
        std::path::Path::new(name)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("download"),
    );
    let file = (dialog.run() == gtk::ResponseType::Accept)
        .then(|| dialog.file())
        .flatten();
    dialog.close();
    file
}

fn show_error(title: &str, error: &glib::Error) {
    let dialog = gtk::MessageDialog::new(
        None::<&gtk::Window>,
        gtk::DialogFlags::MODAL,
        gtk::MessageType::Error,
        gtk::ButtonsType::Close,
        title,
    );
    dialog.set_secondary_text(Some(error.message()));
    dialog.connect_response(|dialog, _| dialog.close());
    dialog.show();
}

fn dismiss(app: &AppHandle, label: &str) -> bool {
    let pending = VIEWS.with(|views| views.borrow_mut().get_mut(label)?.pending.take());
    if let Some(pending) = pending {
        let _ = app.emit_to(
            "main",
            "browser-context-menu-dismiss",
            serde_json::json!({"label": label, "requestId": pending.id}),
        );
        return true;
    }
    false
}

// WebKit's proposed menu expires when the signal returns. Keep only owned
// command data, and never accept an editing command or URI from JavaScript.
fn command(action: Action, hit: &webkit2gtk::HitTestResult) -> Option<(&'static str, Command)> {
    Some(match action {
        Action::Copy => ("コピー", Command::Edit("Copy")),
        Action::Cut => ("切り取り", Command::Edit("Cut")),
        Action::Paste => ("貼り付け", Command::Edit("Paste")),
        Action::Delete => ("削除", Command::Edit("Delete")),
        Action::SelectAll => ("すべて選択", Command::Edit("SelectAll")),
        Action::CopyLinkToClipboard => (
            "リンク先をコピー",
            Command::CopyUri(hit.link_uri()?.to_string()),
        ),
        Action::CopyImageUrlToClipboard => (
            "画像のアドレスをコピー",
            Command::CopyUri(hit.image_uri()?.to_string()),
        ),
        Action::DownloadLinkToDisk => (
            "リンク先を保存…",
            Command::Download(hit.link_uri()?.to_string()),
        ),
        Action::DownloadImageToDisk => (
            "画像を保存…",
            Command::Download(hit.image_uri()?.to_string()),
        ),
        Action::DownloadVideoToDisk => (
            "動画を保存…",
            Command::Download(hit.media_uri()?.to_string()),
        ),
        Action::DownloadAudioToDisk => (
            "音声を保存…",
            Command::Download(hit.media_uri()?.to_string()),
        ),
        Action::GoBack => ("戻る", Command::Back),
        Action::GoForward => ("進む", Command::Forward),
        Action::Reload => ("再読み込み", Command::Reload),
        Action::Stop => ("読み込みを停止", Command::Stop),
        _ => return None,
    })
}

pub fn install(view: WebView, main: glib::SendWeakRef<WebView>, app: AppHandle, label: String) {
    uninstall(&label);
    let cancel = {
        let app = app.clone();
        let label = label.clone();
        move || dismiss(&app, &label)
    };
    // A transfer between WebViews blurs the React document while the GTK
    // window stays active. Only a real window deactivation should dismiss it.
    let window_signal = view
        .toplevel()
        .and_then(|w| w.downcast::<gtk::Window>().ok())
        .map(|window| {
            let deactivate = cancel.clone();
            let signal = window.connect_is_active_notify(move |window| {
                if !window.is_active() {
                    deactivate();
                }
            });
            (window.downgrade(), signal)
        });
    let keyboard = cancel.clone();
    let key = view.connect_key_press_event(move |_, event| {
        use gtk::gdk::keys::constants::{Escape, ISO_Left_Tab, Tab};
        if [Escape, Tab, ISO_Left_Tab].contains(&event.keyval()) && keyboard() {
            return glib::Propagation::Stop;
        }
        glib::Propagation::Proceed
    });
    let click = cancel.clone();
    let press = view.connect_button_press_event(move |_, _| {
        click();
        glib::Propagation::Proceed
    });
    let hide = cancel.clone();
    let unmap = view.connect_unmap(move |_| {
        hide();
    });
    let navigation = view.connect_load_changed(move |_, event| {
        if event == webkit2gtk::LoadEvent::Started {
            cancel();
        }
    });
    let native_window_dismiss = window_signal.is_some();
    let source = label.clone();
    let menu = view.connect_context_menu(move |child, menu, event, hit| {
        let Some(main) = main.upgrade() else {
            return false;
        };
        let Some((dx, dy)) = menu.event().as_ref().unwrap_or(event).coords() else {
            return false;
        };
        // GTK translates the actual allocation into parent coordinates.
        // React expects physical pixels in the parent, independent of child zoom.
        let Some((x, y)) = child.translate_coordinates(&main, 0, 0) else {
            return false;
        };
        let scale = f64::from(main.scale_factor());
        let mut commands = Vec::new();
        let mut items = Vec::new();
        let mut separator = false;
        for item in menu.items() {
            if item.is_separator() {
                separator = !items.is_empty();
                continue;
            }
            let Some((title, action)) = command(item.stock_action(), hit) else {
                continue;
            };
            if separator {
                items.push(serde_json::json!({"label":"","isSeparator":true}));
                separator = false;
            }
            let disabled = item.gaction().is_some_and(|a| !a.is_enabled());
            let index = (!disabled).then(|| {
                commands.push(action);
                commands.len() - 1
            });
            items.push(serde_json::json!({"label":title, "commandId":index, "disabled":disabled}));
        }
        if !items.is_empty() {
            items.push(serde_json::json!({"label":"","isSeparator":true}));
        }
        for (title, action) in [
            ("ページを保存…", Command::SavePage),
            ("印刷…", Command::Print),
        ] {
            items.push(
                serde_json::json!({"label":title, "commandId":commands.len(), "disabled":false, "pageOutput":true}),
            );
            commands.push(action);
        }
        dismiss(&app, &source);
        let id = NEXT.fetch_add(1, Ordering::Relaxed).to_string();
        VIEWS.with(|views| {
            if let Some(binding) = views.borrow_mut().get_mut(&source) {
                binding.pending = Some(Pending {
                    id: id.clone(),
                    commands,
                });
            }
        });
        if app
            .emit_to(
                "main",
                "browser-context-menu",
                serde_json::json!({
                    "label":source,"requestId":id,"items":items,"platform":"linux",
                    "nativeWindowDismiss": native_window_dismiss,
                    "x":(f64::from(x)+dx)*scale,"y":(f64::from(y)+dy)*scale
                }),
            )
            .is_err()
        {
            dismiss(&app, &source);
            return false;
        }
        true
    });
    VIEWS.with(|views| {
        views.borrow_mut().insert(
            label,
            Binding {
                view: view.downgrade(),
                signals: vec![press, key, unmap, navigation, menu],
                window_signal,
                pending: None,
            },
        );
    });
}
