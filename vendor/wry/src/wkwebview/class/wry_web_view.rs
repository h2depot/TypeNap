// Copyright 2020-2024 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

use std::{collections::HashMap, sync::Mutex};

#[cfg(target_os = "macos")]
use objc2::runtime::ProtocolObject;
use objc2::{define_class, rc::Retained, runtime::Bool, DeclaredClass};
#[cfg(target_os = "macos")]
use objc2_app_kit::{NSDraggingDestination, NSEvent};
use objc2_foundation::{NSObjectProtocol, NSUUID};

#[cfg(target_os = "ios")]
use crate::wkwebview::ios::WKWebView::WKWebView;
#[cfg(target_os = "macos")]
use crate::{
  wkwebview::{drag_drop, synthetic_mouse_events},
  DragDropEvent,
};
#[cfg(target_os = "ios")]
use objc2_ui_kit::UIEvent as NSEvent;
#[cfg(target_os = "macos")]
use objc2_web_kit::WKWebView;

#[cfg(target_os = "macos")]
type Passthrough = Box<dyn Fn(f64, f64) -> bool>;

#[cfg(target_os = "macos")]
use objc2_app_kit::NSMenu;

#[cfg(target_os = "macos")]
pub type ContextReply = block2::Block<dyn Fn(*const NSMenu)>;
#[cfg(target_os = "macos")]
type ContextHandler = std::rc::Rc<dyn Fn(Option<(f64, f64, &NSMenu, Option<&ContextReply>)>)>;

pub struct WryWebViewIvars {
  #[cfg(target_os = "macos")]
  pub(crate) context_handler: std::cell::RefCell<Option<ContextHandler>>,
  #[cfg(target_os = "macos")]
  pub(crate) context_point: std::cell::Cell<Option<(f64, f64)>>,
  #[cfg(target_os = "macos")]
  pub(crate) passthrough: std::cell::RefCell<Option<Passthrough>>,
  pub(crate) is_child: bool,
  #[cfg(target_os = "macos")]
  pub(crate) drag_drop_handler: Box<dyn Fn(DragDropEvent) -> bool>,
  #[cfg(target_os = "macos")]
  pub(crate) accept_first_mouse: objc2::runtime::Bool,
  #[cfg(target_os = "ios")]
  pub(crate) input_accessory_view_builder: Option<Box<crate::InputAccessoryViewBuilder>>,
  pub(crate) custom_protocol_task_ids: Mutex<HashMap<usize, Retained<NSUUID>>>,
}

define_class!(
  #[unsafe(super(WKWebView))]
  #[ivars = WryWebViewIvars]
  pub struct WryWebView;

  /// Overridden NSView methods.
  impl WryWebView {
    #[cfg(all(target_os = "macos", not(feature = "private-context-menu")))]
    #[unsafe(method(willOpenMenu:withEvent:))]
    fn context_will_open(&self, menu: &NSMenu, event: &NSEvent) {
      let _: () = unsafe { objc2::msg_send![super(self), willOpenMenu: menu, withEvent: event] };
      let handler = self.ivars().context_handler.borrow().clone();
      if let Some(handler) = handler {
        if let Some((x, y)) = self
          .ivars()
          .context_point
          .take()
          .or_else(|| self.context_position(event))
        {
          handler(Some((x, y, menu, None)));
        }
      }
    }

    #[cfg(target_os = "macos")]
    #[unsafe(method(rightMouseDown:))]
    fn context_right_down(&self, event: &NSEvent) {
      self.record_context_event(event);
      unsafe { objc2::msg_send![super(self), rightMouseDown: event] }
    }

    #[cfg(target_os = "macos")]
    #[unsafe(method(mouseDown:))]
    fn context_mouse_down(&self, event: &NSEvent) {
      self.record_context_event(event);
      unsafe { objc2::msg_send![super(self), mouseDown: event] }
    }

    #[cfg(target_os = "macos")]
    #[unsafe(method(hitTest:))]
    fn overlay_hit_test(&self, point: objc2_foundation::NSPoint) -> *mut objc2_app_kit::NSView {
      if let Some(pass) = self.ivars().passthrough.borrow().as_ref() {
        if let Some(container) = unsafe { self.superview() } {
          // AppKit supplies superview coordinates. CSS starts at the top left.
          let local = self.convertPoint_fromView(point, Some(&container));
          let y = if self.isFlipped() {
            local.y
          } else {
            self.bounds().size.height - local.y
          };
          if pass(local.x, y)
            && container.subviews().iter().any(|view| {
              view.downcast_ref::<WryWebView>().is_some_and(|v| {
                let frame = v.frame();
                let x = point.x - frame.origin.x;
                let y = point.y - frame.origin.y;
                v.ivars().is_child
                  && !v.isHidden()
                  && x >= 0.
                  && y >= 0.
                  && x < frame.size.width
                  && y < frame.size.height
              })
            })
          {
            return std::ptr::null_mut();
          }
        }
      }
      unsafe { objc2::msg_send![super(self), hitTest: point] }
    }

    #[unsafe(method(performKeyEquivalent:))]
    fn perform_key_equivalent(&self, event: &NSEvent) -> Bool {
      // This is a temporary workaround for https://github.com/tauri-apps/tauri/issues/9426
      // FIXME: When the webview is a child webview, performKeyEquivalent always return YES
      // and stop propagating the event to the window, hence the menu shortcut won't be
      // triggered. However, overriding this method also means the cmd+key event won't be
      // handled in webview, which means the key cannot be listened by JavaScript.
      if self.ivars().is_child {
        Bool::NO
      } else {
        unsafe { objc2::msg_send![super(self), performKeyEquivalent: event] }
      }
    }

    #[cfg(target_os = "macos")]
    #[unsafe(method(acceptsFirstMouse:))]
    fn accept_first_mouse(&self, _event: &NSEvent) -> Bool {
      self.ivars().accept_first_mouse
    }

    #[cfg(target_os = "ios")]
    #[unsafe(method_id(inputAccessoryView))]
    fn input_accessory_view(&self) -> Option<Retained<objc2_ui_kit::UIView>> {
      if let Some(builder) = &self.ivars().input_accessory_view_builder {
        builder(self)
      } else {
        unsafe { objc2::msg_send![super(self), inputAccessoryView] }
      }
    }
  }
  unsafe impl NSObjectProtocol for WryWebView {}

  // Drag & Drop
  #[cfg(target_os = "macos")]
  unsafe impl NSDraggingDestination for WryWebView {
    #[unsafe(method(draggingEntered:))]
    fn dragging_entered(
      &self,
      drag_info: &ProtocolObject<dyn objc2_app_kit::NSDraggingInfo>,
    ) -> objc2_app_kit::NSDragOperation {
      drag_drop::dragging_entered(self, drag_info)
    }

    #[unsafe(method(draggingUpdated:))]
    fn dragging_updated(
      &self,
      drag_info: &ProtocolObject<dyn objc2_app_kit::NSDraggingInfo>,
    ) -> objc2_app_kit::NSDragOperation {
      drag_drop::dragging_updated(self, drag_info)
    }

    #[unsafe(method(performDragOperation:))]
    fn perform_drag_operation(
      &self,
      drag_info: &ProtocolObject<dyn objc2_app_kit::NSDraggingInfo>,
    ) -> Bool {
      drag_drop::perform_drag_operation(self, drag_info)
    }

    #[unsafe(method(draggingExited:))]
    fn dragging_exited(&self, drag_info: &ProtocolObject<dyn objc2_app_kit::NSDraggingInfo>) {
      drag_drop::dragging_exited(self, drag_info)
    }
  }

  // Synthetic mouse events
  #[cfg(target_os = "macos")]
  impl WryWebView {
    #[unsafe(method(otherMouseDown:))]
    fn other_mouse_down(&self, event: &NSEvent) {
      synthetic_mouse_events::other_mouse_down(self, event)
    }

    #[unsafe(method(otherMouseUp:))]
    fn other_mouse_up(&self, event: &NSEvent) {
      synthetic_mouse_events::other_mouse_up(self, event)
    }
  }
);

// Custom Protocol Task Checker
impl WryWebView {
  pub(crate) fn add_custom_task_key(&self, task_id: usize) -> Retained<NSUUID> {
    let task_uuid = NSUUID::new();
    self
      .ivars()
      .custom_protocol_task_ids
      .lock()
      .unwrap()
      .insert(task_id, task_uuid.clone());
    task_uuid
  }
  pub(crate) fn remove_custom_task_key(&self, task_id: usize) {
    self
      .ivars()
      .custom_protocol_task_ids
      .lock()
      .unwrap()
      .remove(&task_id);
  }
  pub(crate) fn get_custom_task_uuid(&self, task_id: usize) -> Option<Retained<NSUUID>> {
    self
      .ivars()
      .custom_protocol_task_ids
      .lock()
      .unwrap()
      .get(&task_id)
      .cloned()
  }
}

#[cfg(target_os = "macos")]
impl WryWebView {
  /// Route points in the transparent foreground to a visible child behind it.
  pub fn set_overlay_passthrough(&self, pass: impl Fn(f64, f64) -> bool + 'static) {
    self.ivars().passthrough.replace(Some(Box::new(pass)));
  }
}

#[cfg(target_os = "macos")]
impl WryWebView {
  /// None as handler restores WebKit. None as event cancels a pending menu.
  pub fn set_context_handler(&self, handler: Option<ContextHandler>) {
    self.cancel_context();
    self.ivars().context_handler.replace(handler);
  }

  pub(crate) fn cancel_context(&self) {
    self.ivars().context_point.set(None);
    let handler = self.ivars().context_handler.borrow().clone();
    if let Some(handler) = handler {
      handler(None);
    }
  }

  fn record_context_event(&self, event: &NSEvent) {
    if self.ivars().context_handler.borrow().is_none() {
      return;
    }
    self.cancel_context();
    self.ivars().context_point.set(self.context_position(event));
  }

  fn context_position(&self, event: &NSEvent) -> Option<(f64, f64)> {
    let window = self.window()?;
    let content = window.contentView()?;
    let p = content.convertPoint_fromView(event.locationInWindow(), None);
    let scale = window.backingScaleFactor();
    let y = if content.isFlipped() {
      p.y
    } else {
      content.bounds().size.height - p.y
    };
    Some((p.x * scale, y * scale))
  }

  #[cfg(feature = "private-context-menu")]
  pub(crate) fn propose_context(&self, menu: &NSMenu, reply: &ContextReply) {
    let handler = self.ivars().context_handler.borrow().clone();
    if let (Some(handler), Some((x, y))) = (handler, self.ivars().context_point.take()) {
      handler(Some((x, y, menu, Some(reply))));
    } else {
      reply.call((menu,));
    }
  }
}
