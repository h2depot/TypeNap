// Copyright 2020-2023 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

//! DirectComposition hosting for native child panes. The HWND owns input only;
//! WebView2 contributes its visual tree through RootVisualTarget.
use super::*;
use std::{
  cell::{Cell, OnceCell},
  collections::HashMap,
  rc::{Rc, Weak},
};
use windows::Win32::{
  Graphics::{Direct2D::Common::D2D_RECT_F, DirectComposition::*},
  UI::Input::KeyboardAndMouse::*,
};

const SUBCLASS_ID: usize = 0x57434f4d;
const WM_MOUSELEAVE: u32 = 0x02a3;

pub(super) struct CompositionHost {
  hwnd: HWND,
  state: Rc<State>,
}

struct VisualTree {
  device: IDCompositionDevice,
  _target: IDCompositionTarget,
  viewport: IDCompositionVisual,
  content: IDCompositionVisual,
}

struct State {
  composition: ICoreWebView2CompositionController,
  controller: ICoreWebView2Controller,
  cursor_token: Option<i64>,
  tree: OnceCell<VisualTree>,
  layout: Cell<Option<CompositionLayout>>,
  hovering: Cell<bool>,
}

thread_local! {
  // Weak entries never extend the lifetime of a WebView or its COM objects.
  static HOSTS: RefCell<HashMap<isize, Weak<State>>> = RefCell::new(HashMap::new());
}

fn host_state(controller: &ICoreWebView2Controller) -> Result<(HWND, Rc<State>)> {
  let mut hwnd = HWND::default();
  unsafe { controller.ParentWindow(&mut hwnd)? };
  let state = HOSTS.with(|hosts| {
    hosts
      .borrow()
      .get(&(hwnd.0 as isize))
      .and_then(Weak::upgrade)
  });
  Ok((
    hwnd,
    state.ok_or_else(|| windows::core::Error::from(E_INVALIDARG))?,
  ))
}

/// Apply a layout to a composition child on its owning UI thread. The host is
/// fixed to the viewport; translation and viewport clipping share one Commit.
pub fn set_composition_layout(
  controller: &ICoreWebView2Controller,
  layout: CompositionLayout,
) -> Result<()> {
  if !layout.valid() {
    return Err(windows::core::Error::from(E_INVALIDARG).into());
  }
  let (hwnd, state) = host_state(controller)?;
  let tree = state
    .tree
    .get()
    .ok_or_else(|| windows::core::Error::from(E_UNEXPECTED))?;
  let previous = state.layout.get();
  unsafe {
    let left = layout.content_offset.x.round() as i32;
    let top = layout.content_offset.y.round() as i32;
    let desired = RECT {
      left,
      top,
      right: left
        .checked_add(layout.content_size.width as i32)
        .ok_or_else(|| windows::core::Error::from(E_INVALIDARG))?,
      bottom: top
        .checked_add(layout.content_size.height as i32)
        .ok_or_else(|| windows::core::Error::from(E_INVALIDARG))?,
    };
    let mut old = RECT::default();
    controller.Bounds(&mut old)?;
    if old != desired {
      // Position is also metadata for accessibility/native popups. The actual
      // pixels are positioned by the content visual, as in WebView2's sample.
      controller.SetBounds(desired)?;
    }
    if previous
      .is_none_or(|old| old.host_origin != layout.host_origin || old.host_size != layout.host_size)
    {
      SetWindowPos(
        hwnd,
        None,
        layout.host_origin.x,
        layout.host_origin.y,
        layout.host_size.width as i32,
        layout.host_size.height as i32,
        SWP_NOACTIVATE | SWP_NOZORDER,
      )?;
      controller.NotifyParentWindowPositionChanged()?;
    }
    tree.viewport.SetClip2(&D2D_RECT_F {
      left: layout.clip_origin.x,
      top: layout.clip_origin.y,
      right: layout.clip_origin.x + layout.clip_size.width,
      bottom: layout.clip_origin.y + layout.clip_size.height,
    })?;
    tree.content.SetOffsetX2(layout.content_offset.x)?;
    tree.content.SetOffsetY2(layout.content_offset.y)?;
    tree.device.Commit()?;
  }
  state.layout.set(Some(layout));
  unsafe {
    // The visual can leave a stationary pointer while the HWND stays fixed.
    let mut point = POINT::default();
    if GetCursorPos(&mut point).is_ok()
      && ScreenToClient(hwnd, &mut point).as_bool()
      && !layout.contains_host_point(PhysicalPosition::new(point.x, point.y))
    {
      let _ = state.leave();
    }
  }
  Ok(())
}

/// Convert a WebView-local physical point (for example a context-menu anchor)
/// into host-client coordinates using the same translation as the visual.
pub fn webview_to_host_point(
  controller: &ICoreWebView2Controller,
  point: PhysicalPosition<i32>,
) -> Result<PhysicalPosition<i32>> {
  let (_, state) = host_state(controller)?;
  Ok(
    state
      .layout
      .get()
      .map_or(point, |layout| layout.host_point(point)),
  )
}

impl State {
  unsafe fn leave(&self) -> windows::core::Result<()> {
    if self.hovering.replace(false) {
      self.composition.SendMouseInput(
        COREWEBVIEW2_MOUSE_EVENT_KIND_LEAVE,
        COREWEBVIEW2_MOUSE_EVENT_VIRTUAL_KEYS_NONE,
        0,
        POINT::default(),
      )?;
    }
    Ok(())
  }
}

impl Drop for State {
  fn drop(&mut self) {
    // Also closes a controller when visual-tree construction fails midway.
    unsafe {
      if let Some(token) = self.cursor_token.take() {
        let _ = self.composition.remove_CursorChanged(token);
      }
      let _ = self.controller.Close();
    }
  }
}

impl CompositionHost {
  pub fn new(hwnd: HWND, env: &ICoreWebView2Environment, incognito: bool) -> Result<Self> {
    let (tx, rx) = mpsc::channel();
    let handler = CreateCoreWebView2CompositionControllerCompletedHandler::create(Box::new(
      move |error, controller| {
        let result = error.and_then(|_| controller.ok_or_else(|| E_POINTER.into()));
        tx.send(result)
          .map_err(|_| windows::core::Error::from(E_UNEXPECTED))
      },
    ));
    unsafe {
      // Use options to preserve the profile/privacy semantics of the standard host.
      let env10: ICoreWebView2Environment10 = env.cast()?;
      let options = env10.CreateCoreWebView2ControllerOptions()?;
      options.SetIsInPrivateModeEnabled(incognito)?;
      env10.CreateCoreWebView2CompositionControllerWithOptions(hwnd, &options, &handler)?;
    }
    let composition = webview2_com::wait_with_pump(rx)??;
    let controller = composition.cast()?;
    let mut state = Rc::new(State {
      composition,
      controller,
      cursor_token: None,
      tree: OnceCell::new(),
      layout: Cell::new(None),
      hovering: Cell::new(false),
    });
    unsafe {
      let device: IDCompositionDevice = DCompositionCreateDevice2(None)?;
      let target = device.CreateTargetForHwnd(hwnd, true)?;
      let viewport = device.CreateVisual()?;
      let visual = device.CreateVisual()?;
      viewport.AddVisual(&visual, false, None)?;
      target.SetRoot(&viewport)?;
      state.composition.SetRootVisualTarget(&visual)?;
      device.Commit()?;
      let _ = state.tree.set(VisualTree {
        device,
        _target: target,
        viewport,
        content: visual,
      });
      let mut token = 0;
      state.composition.add_CursorChanged(
        &CursorChangedEventHandler::create(Box::new(move |sender, _| {
          // Do not replace the parent's cursor when it is over a clipped React overlay.
          let mut point = POINT::default();
          if GetCursorPos(&mut point).is_ok() && WindowFromPoint(point) == hwnd {
            if let Some(sender) = sender {
              let mut cursor = HCURSOR::default();
              sender.Cursor(&mut cursor)?;
              SetCursor(Some(cursor));
            }
          }
          Ok(())
        })),
        &mut token,
      )?;
      Rc::get_mut(&mut state).unwrap().cursor_token = Some(token);
      if !SetWindowSubclass(
        hwnd,
        Some(input_proc),
        SUBCLASS_ID,
        Rc::as_ptr(&state) as usize,
      )
      .as_bool()
      {
        return Err(windows::core::Error::from_win32().into());
      }
      HOSTS.with(|hosts| {
        hosts
          .borrow_mut()
          .insert(hwnd.0 as isize, Rc::downgrade(&state));
      });
      Ok(Self { hwnd, state })
    }
  }

  pub fn controller(&self) -> Result<ICoreWebView2Controller> {
    Ok(self.state.controller.clone())
  }
}

impl Drop for CompositionHost {
  fn drop(&mut self) {
    unsafe {
      let _ = RemoveWindowSubclass(self.hwnd, Some(input_proc), SUBCLASS_ID);
      let _ = HOSTS.try_with(|hosts| hosts.borrow_mut().remove(&(self.hwnd.0 as isize)));
      let _ = self.state.composition.SetRootVisualTarget(None);
      if let Some(tree) = self.state.tree.get() {
        let _ = tree.device.Commit();
      }
    }
  }
}

unsafe extern "system" fn input_proc(
  hwnd: HWND,
  msg: u32,
  wparam: WPARAM,
  lparam: LPARAM,
  _id: usize,
  data: usize,
) -> LRESULT {
  // Sending input can reenter application code and close the host. Keep the
  // state alive until this invocation returns, even if the subclass is removed.
  let pointer = data as *const State;
  Rc::increment_strong_count(pointer);
  let state = Rc::from_raw(pointer);
  if msg == WM_NCHITTEST {
    let mut point = POINT {
      x: lparam.0 as i16 as i32,
      y: (lparam.0 >> 16) as i16 as i32,
    };
    if ScreenToClient(hwnd, &mut point).as_bool()
      && state
        .layout
        .get()
        .is_some_and(|layout| !layout.contains_host_point(PhysicalPosition::new(point.x, point.y)))
    {
      let _ = state.leave();
      return LRESULT(HTTRANSPARENT as isize);
    }
  }
  if msg == WM_SETFOCUS {
    let _ = state
      .controller
      .MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
    return LRESULT(0);
  }
  if msg == WM_SETCURSOR && (lparam.0 as u32 & 0xffff) == HTCLIENT {
    let mut cursor = HCURSOR::default();
    if state.composition.Cursor(&mut cursor).is_ok() {
      SetCursor(Some(cursor));
      return LRESULT(1);
    }
  }
  if matches!(
    msg,
    WM_MOUSEMOVE
      | WM_MOUSELEAVE
      | WM_LBUTTONDOWN
      | WM_LBUTTONUP
      | WM_LBUTTONDBLCLK
      | WM_RBUTTONDOWN
      | WM_RBUTTONUP
      | WM_RBUTTONDBLCLK
      | WM_MBUTTONDOWN
      | WM_MBUTTONUP
      | WM_MBUTTONDBLCLK
      | WM_XBUTTONDOWN
      | WM_XBUTTONUP
      | WM_XBUTTONDBLCLK
      | WM_MOUSEWHEEL
      | WM_MOUSEHWHEEL
  ) {
    let mut point = POINT {
      x: lparam.0 as i16 as i32,
      y: (lparam.0 >> 16) as i16 as i32,
    };
    if msg == WM_MOUSEWHEEL || msg == WM_MOUSEHWHEEL {
      let _ = ScreenToClient(hwnd, &mut point);
    }
    if msg != WM_MOUSELEAVE {
      if let Some(layout) = state.layout.get() {
        let local = layout.webview_point(PhysicalPosition::new(point.x, point.y));
        point = POINT {
          x: local.x,
          y: local.y,
        };
      }
    }
    if msg == WM_MOUSEMOVE {
      state.hovering.set(true);
      let mut tracking = TRACKMOUSEEVENT {
        cbSize: std::mem::size_of::<TRACKMOUSEEVENT>() as u32,
        dwFlags: TME_LEAVE,
        hwndTrack: hwnd,
        dwHoverTime: 0,
      };
      let _ = TrackMouseEvent(&mut tracking);
    }
    if msg == WM_MOUSELEAVE {
      state.hovering.set(false);
    }
    if matches!(
      msg,
      WM_LBUTTONDOWN
        | WM_RBUTTONDOWN
        | WM_MBUTTONDOWN
        | WM_XBUTTONDOWN
        | WM_LBUTTONDBLCLK
        | WM_RBUTTONDBLCLK
        | WM_MBUTTONDBLCLK
        | WM_XBUTTONDBLCLK
    ) {
      let _ = SetFocus(Some(hwnd));
      SetCapture(hwnd);
    }
    let keys = if msg == WM_MOUSELEAVE {
      0
    } else {
      (wparam.0 & 0xffff) as i32
    };
    if matches!(
      msg,
      WM_LBUTTONUP | WM_RBUTTONUP | WM_MBUTTONUP | WM_XBUTTONUP
    ) && keys & (1 | 2 | 16 | 32 | 64) == 0
    {
      let _ = ReleaseCapture();
    }
    let mouse_data = if matches!(
      msg,
      WM_MOUSEWHEEL | WM_MOUSEHWHEEL | WM_XBUTTONDOWN | WM_XBUTTONUP | WM_XBUTTONDBLCLK
    ) {
      ((wparam.0 >> 16) as u16 as i16 as i32) as u32
    } else {
      0
    };
    let _ = state.composition.SendMouseInput(
      COREWEBVIEW2_MOUSE_EVENT_KIND(msg as i32),
      COREWEBVIEW2_MOUSE_EVENT_VIRTUAL_KEYS(keys),
      mouse_data,
      point,
    );
    return LRESULT(
      if matches!(msg, WM_XBUTTONDOWN | WM_XBUTTONUP | WM_XBUTTONDBLCLK) {
        1
      } else {
        0
      },
    );
  }
  DefSubclassProc(hwnd, msg, wparam, lparam)
}
