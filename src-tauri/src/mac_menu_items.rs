use objc2::{rc::Retained, MainThreadOnly, Message};
use objc2_app_kit::{NSMenu, NSMenuItem, NSUserInterfaceItemIdentification};
use serde_json::{json, Value};

pub(super) struct Action {
    menu: Retained<NSMenu>,
    item: Retained<NSMenuItem>,
}

pub(super) fn collect(
    menu: &NSMenu,
    prefix: &str,
    disabled: bool,
    rows: &mut Vec<Value>,
    actions: &mut Vec<Action>,
) {
    let mut separator = false;
    for item in menu.itemArray().iter() {
        if item.isHidden() || item.isAlternate() {
            continue;
        }
        if item.isSeparatorItem() {
            separator = !rows.is_empty();
            continue;
        }
        if item.identifier().is_some_and(|id| {
            matches!(
                id.to_string().as_str(),
                "WKMenuItemIdentifierInspectElement" | "WKMenuItemIdentifierShareMenu"
            )
        }) {
            continue;
        }
        let title = item.title().to_string();
        if title.is_empty() {
            continue;
        }
        let label = format!("{prefix}{title}");
        let inactive = disabled || !item.isEnabled();
        let start = rows.len();
        if let Some(sub) = item.submenu() {
            collect(&sub, &format!("{label} › "), inactive, rows, actions);
        } else {
            let command = if inactive || item.action().is_none() {
                None
            } else {
                actions.push(Action {
                    menu: menu.retain(),
                    item: item.retain(),
                });
                Some(actions.len())
            };
            rows.push(json!({"label":label, "commandId":command,
                "checked":item.state() == 1, "disabled":command.is_none()}));
        }
        if rows.len() > start {
            if separator && !rows[start]["isSeparator"].as_bool().unwrap_or(false) {
                rows.insert(start, json!({"label":"", "isSeparator":true}));
            }
            separator = false;
        }
    }
}

// Eliminate the displayable rows synchronously, before willOpenMenu returns.
// Move the original items so WebKit's target, action and represented object survive.
pub(super) fn detach_items(menu: &NSMenu, actions: &mut [Action]) -> Retained<NSMenu> {
    let retained = NSMenu::new(menu.mtm());
    retained.setAutoenablesItems(false);
    let items: Vec<_> = menu.itemArray().iter().collect();
    menu.removeAllItems();
    for item in items {
        retained.addItem(&item);
    }
    for action in actions {
        if std::ptr::eq(&*action.menu, menu) {
            action.menu = retained.clone();
        }
    }
    retained
}

impl Action {
    pub(super) fn perform(&self) -> Result<(), String> {
        let index = self.menu.indexOfItem(&self.item);
        if index < 0 || !self.item.isEnabled() || self.item.isHiddenOrHasHiddenAncestor() {
            return Err("Menu item unavailable".into());
        }
        self.menu.performActionForItemAtIndex(index);
        Ok(())
    }
}

// willOpenMenu can run before AppKit enters its nested tracking loop.
// Only cancel the menu that React accepted, never a later menu.
pub(super) fn cancel_native_tracking(
    current: impl Fn() -> Option<Retained<NSMenu>> + Send + 'static,
) {
    use objc2_app_kit::NSEventTrackingRunLoopMode;
    use objc2_foundation::{NSArray, NSDefaultRunLoopMode, NSRunLoop};
    let cancel = block2::RcBlock::new(move || {
        if let Some(menu) = current() {
            menu.cancelTrackingWithoutAnimation();
        }
    });
    // Only the request ID crosses into the block. AppKit objects stay on main.
    unsafe {
        let modes = NSArray::from_slice(&[NSEventTrackingRunLoopMode, NSDefaultRunLoopMode]);
        NSRunLoop::mainRunLoop().performInModes_block(&modes, &cancel);
    }
}
