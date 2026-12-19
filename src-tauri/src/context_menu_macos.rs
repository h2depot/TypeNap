// WKMenuTarget is shared by WebKit. Never dispatch an old item's action
// against a newer proposal. All Cocoa objects stay on the main thread.
use block2::{Block, RcBlock};
use dispatch2::{DispatchQueue, DispatchTime};
use objc2::{rc::Retained, Message};
use objc2_app_kit::NSMenu;
use serde_json::json;
use std::{
    cell::RefCell,
    rc::Rc,
    sync::atomic::{AtomicU64, Ordering},
    time::Duration,
};
use tauri::{AppHandle, Emitter};

type Reply = dyn Fn(*const NSMenu);
static NEXT: AtomicU64 = AtomicU64::new(1);
thread_local! {
    static ACTIVE: RefCell<Option<Pending>> = const { RefCell::new(None) };
}

#[path = "mac_menu_items.rs"]
mod items;
use items::{collect, Action};

struct Pending {
    label: String,
    id: String,
    app: AppHandle,
    root: Retained<NSMenu>,
    _detached: Option<Retained<NSMenu>>,
    actions: Vec<Action>,
    reply: Option<RcBlock<Reply>>,
}

impl Drop for Pending {
    fn drop(&mut self) {
        if let Some(reply) = self.reply.take() {
            reply.call((std::ptr::null(),));
        }
    }
}

fn take(label: Option<&str>, id: Option<&str>) -> Option<Pending> {
    ACTIVE.with_borrow_mut(|slot| {
        slot.take_if(|p| label.is_none_or(|v| v == p.label) && id.is_none_or(|v| v == p.id))
    })
}

fn dismiss(label: Option<&str>, id: Option<&str>) {
    if let Some(p) = take(label, id) {
        let _ = p.app.emit_to(
            "main",
            "browser-context-menu-dismiss",
            json!({"label": p.label, "requestId": p.id}),
        );
    }
}

fn propose(
    app: &AppHandle,
    label: &str,
    x: f64,
    y: f64,
    menu: &NSMenu,
    reply: Option<&Block<Reply>>,
) {
    dismiss(None, None);
    let mut rows = Vec::new();
    let mut actions = Vec::new();
    collect(menu, "", false, &mut rows, &mut actions);
    crate::page_output::append(&mut rows);
    let id = NEXT.fetch_add(1, Ordering::Relaxed).to_string();
    let timeout_id = id.clone();
    let deadline = DispatchTime::try_from(Duration::from_secs(60)).unwrap();
    let payload = json!({
        "label": label, "requestId": id, "x": x, "y": y, "items": rows, "platform": "macos"
    });
    if DispatchQueue::main()
        .after(deadline, move || {
            dismiss(None, Some(&timeout_id));
        })
        .is_err()
        || app
            .emit_to("main", "browser-context-menu", payload)
            .is_err()
    {
        if let Some(reply) = reply {
            reply.call((menu,));
        }
        return;
    }
    // Leave the system menu intact on every fallback path above.
    let detached = reply
        .is_none()
        .then(|| items::detach_items(menu, &mut actions));
    ACTIVE.set(Some(Pending {
        _detached: detached,
        label: label.to_owned(),
        id: id.clone(),
        app: app.clone(),
        root: menu.retain(),
        actions,
        reply: reply.map(Block::copy),
    }));
    if reply.is_none() {
        items::cancel_native_tracking(move || {
            ACTIVE.with_borrow(|slot| slot.as_ref().filter(|p| p.id == id).map(|p| p.root.clone()))
        });
    }
}

pub fn install(view: &wry::WryWebView, app: AppHandle, label: String) {
    view.set_context_handler(Some(Rc::new(move |event| match event {
        Some((x, y, menu, reply)) => propose(&app, &label, x, y, menu, reply),
        None => dismiss(Some(&label), None),
    })));
}

pub fn finish(
    view: &wry::WryWebView,
    label: &str,
    id: &str,
    command: Option<i32>,
) -> Result<(), String> {
    let Some(p) = take(Some(label), Some(id)) else {
        return Ok(());
    };
    if let Some(command) = command {
        if let Some(output) = crate::page_output::command(command) {
            drop(p);
            crate::page_output::run(view, output);
            return Ok(());
        }
        let action = usize::try_from(command)
            .ok()
            .and_then(|n| n.checked_sub(1))
            .and_then(|i| p.actions.get(i))
            .ok_or("Unknown menu command")?;
        let window = view.window().ok_or("Browser window closed")?;
        window.makeFirstResponder(Some(view));
        // Public mode dispatches retained items after native tracking ends.
        action.perform()?;
    }
    Ok(())
}
