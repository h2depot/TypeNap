// Copyright 2020-2023 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

//! DirectComposition hosting for native child panes. The HWND owns input only;
//! WebView2 contributes its visual tree through RootVisualTarget.
use super::composition_scene::Scene;
use super::composition_direct_manipulation::{DirectManipulation, ManipulationSample, DM_TIMER};
use super::composition_pinch::PinchZoom;
use super::composition_wheel_trace as wheel_trace;
use super::*;
use std::{
  cell::{Cell, RefCell},
  collections::HashMap,
  rc::{Rc, Weak},
};
use windows::Win32::{Graphics::DirectComposition::*, UI::Input::KeyboardAndMouse::*};
use windows::Win32::UI::Input::Pointer::GetPointerType;

const SUBCLASS_ID: usize = 0x57434f4d;
const WM_MOUSELEAVE: u32 = 0x02a3;
type WheelHandler = Box<dyn Fn(PhysicalPosition<i32>, PhysicalPosition<i32>, bool)>;

pub(super) struct CompositionHost {
  hwnd: HWND,
  state: Rc<State>,
}

pub(super) struct State {
  pub scene: Rc<Scene>,
  pub hwnd: HWND,
  pub is_main: bool,
  pub visible: Cell<bool>,
  pub interactive: Cell<bool>,
  pub layer: IDCompositionVisual,
  pub viewport_clip: IDCompositionRectangleClip,
  clip: IDCompositionRectangleClip,
  content: IDCompositionVisual,
  content_transform: IDCompositionScaleTransform,
  pub composition: ICoreWebView2CompositionController,
  pub controller: ICoreWebView2Controller,
  cursor_token: Option<i64>,
  pub layout: Cell<Option<CompositionLayout>>,
  overlays: RefCell<Vec<CompositionOverlay>>,
  hovering: Cell<bool>,
  wheel_handler: RefCell<Option<WheelHandler>>,
  pinch_zoom: Option<Rc<PinchZoom>>,
  direct_manipulation: Option<DirectManipulation>,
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
/// fixed to the viewport; the visual transform and clipping share one Commit.
pub fn set_composition_layout(
  controller: &ICoreWebView2Controller,
  layout: CompositionLayout,
) -> Result<()> {
  if !layout.valid() {
    return Err(windows::core::Error::from(E_INVALIDARG).into());
  }
  let (hwnd, state) = host_state(controller)?;
  let previous = state.layout.get();
  let transform_only = previous.is_some_and(|old| {
    CompositionLayout {
      content_offset: layout.content_offset,
      zoom_offset: layout.zoom_offset,
      content_scale: layout.content_scale,
      ..old
    } == layout
  });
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
    let bounds_changed = if transform_only {
      previous.is_none_or(|old| {
        old.content_size != layout.content_size
          || old.content_offset.x.round() != layout.content_offset.x.round()
          || old.content_offset.y.round() != layout.content_offset.y.round()
      })
    } else {
      let mut old = RECT::default();
      controller.Bounds(&mut old)?;
      old != desired
    };
    if bounds_changed {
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
    if !transform_only {
      // This aliased ancestor must include every pixel touched by the soft
      // rounded viewport; otherwise it can discard that pixel's partial coverage.
      let [clip_left, clip_top, clip_right, clip_bottom] = layout.raster_clip_bounds();
      state.clip.SetLeft2(clip_left)?;
      state.clip.SetTop2(clip_top)?;
      state.clip.SetRight2(clip_right)?;
      state.clip.SetBottom2(clip_bottom)?;
      state.viewport_clip.SetLeft2(layout.viewport_origin.x)?;
      state.viewport_clip.SetTop2(layout.viewport_origin.y)?;
      state
        .viewport_clip
        .SetRight2(layout.viewport_origin.x + layout.viewport_size.width)?;
      state
        .viewport_clip
        .SetBottom2(layout.viewport_origin.y + layout.viewport_size.height)?;
      state.layer.SetOffsetX2(layout.host_origin.x as f32)?;
      state.layer.SetOffsetY2(layout.host_origin.y as f32)?;
      state.scene.invalidate_clip();
    }
    if previous.is_none_or(|old| old.content_scale != layout.content_scale) {
      state.content_transform.SetScaleX2(layout.content_scale)?;
      state.content_transform.SetScaleY2(layout.content_scale)?;
    }
    // DirectComposition applies the visual's offset before its transform.
    let origin = layout.visual_origin();
    state.content.SetOffsetX2(origin.x / layout.content_scale)?;
    state.content.SetOffsetY2(origin.y / layout.content_scale)?;
  }
  state.layout.set(Some(layout));
  if let Some(dm) = &state.direct_manipulation {
    dm.resize(layout.host_size.width, layout.host_size.height)?;
  }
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

/// Transform an initialized page without changing its layout size or clips.
/// The position is in parent-client physical pixels, as in CompositionLayout.
pub fn set_composition_transform(
  controller: &ICoreWebView2Controller,
  position: PhysicalPosition<f64>,
  zoom_offset: PhysicalPosition<f32>,
  content_scale: f32,
) -> Result<()> {
  let (_, state) = host_state(controller)?;
  let mut layout = state
    .layout
    .get()
    .ok_or_else(|| windows::core::Error::from(E_INVALIDARG))?;
  layout.content_offset = PhysicalPosition::new(
    (position.x - layout.host_origin.x as f64) as f32,
    (position.y - layout.host_origin.y as f64) as f32,
  );
  layout.zoom_offset = zoom_offset;
  layout.content_scale = content_scale;
  set_composition_layout(controller, layout)
}

pub fn set_composition_wheel_handler(
  controller: &ICoreWebView2Controller,
  handler: impl Fn(PhysicalPosition<i32>, PhysicalPosition<i32>, bool) + 'static,
) -> Result<()> {
  let (_, state) = host_state(controller)?;
  unsafe {
    let settings = controller.CoreWebView2()?.Settings()?;
    if let Ok(settings) = settings.cast::<ICoreWebView2Settings5>() {
      settings.SetIsPinchZoomEnabled(false)?;
    }
  }
  state.wheel_handler.replace(Some(Box::new(handler)));
  Ok(())
}

pub fn set_composition_overlays(
  controller: &ICoreWebView2Controller,
  overlays: Vec<CompositionOverlay>,
  interactive: bool,
) -> Result<()> {
  let (_, state) = host_state(controller)?;
  state.overlays.replace(overlays);
  if state.interactive.replace(interactive) != interactive {
    if !interactive {
      if let Some(dm) = &state.direct_manipulation { dm.cancel(); }
      if let Some(zoom) = &state.pinch_zoom { zoom.cancel_pending(); }
    }
    state.scene.invalidate_clip();
  }
  Ok(())
}

pub fn set_composition_visibility(
  controller: &ICoreWebView2Controller,
  visible: bool,
) -> Result<()> {
  let (hwnd, state) = host_state(controller)?;
  if !visible {
    if let Some(dm) = &state.direct_manipulation { dm.cancel(); }
    if let Some(zoom) = &state.pinch_zoom { zoom.cancel_pending(); }
    unsafe { let _ = state.leave(); }
  }
  unsafe {
    controller.SetIsVisible(visible)?;
    let _ = ShowWindow(hwnd, if visible { SW_SHOW } else { SW_HIDE });
  }
  state.visible.set(visible);
  state.scene.commit()
}

pub fn commit_composition_scene(controller: &ICoreWebView2Controller) -> Result<()> {
  let (_, state) = host_state(controller)?;
  state.scene.commit()
}

pub fn begin_composition_scene(controller: &ICoreWebView2Controller) -> Result<()> {
  let (_, state) = host_state(controller)?;
  state.scene.begin();
  Ok(())
}

pub fn end_composition_scene(controller: &ICoreWebView2Controller) -> Result<()> {
  let (_, state) = host_state(controller)?;
  state.scene.end()
}

pub(super) fn resize_parent(
  controller: &ICoreWebView2Controller,
  size: PhysicalSize<i32>,
) -> Result<()> {
  if let Ok((_, state)) = host_state(controller) {
    if state.is_main {
      unsafe {
        state.clip.SetRight2(size.width as f32)?;
        state.clip.SetBottom2(size.height as f32)?;
      }
      state.scene.commit()?;
    }
  }
  Ok(())
}

/// Convert a WebView-local physical point (for example a context-menu anchor)
/// into host-client coordinates using the same transform as the visual.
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
  pub fn hit(&self, point: PhysicalPosition<i32>) -> bool {
    if !self.visible.get() || !self.interactive.get() {
      return false;
    }
    self.layout.get().is_some_and(|layout| {
      let local = PhysicalPosition::new(
        point.x - layout.host_origin.x,
        point.y - layout.host_origin.y,
      );
      layout.contains_host_point(local)
        && !self
          .overlays
          .borrow()
          .iter()
          .any(|o| o.contains(local.x as f32, local.y as f32))
    })
  }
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
    if let Some(dm) = &self.direct_manipulation { dm.close(); }
    // Also closes a controller when visual-tree construction fails midway.
    unsafe {
      self.scene.detach(self);
      if let Some(token) = self.cursor_token.take() {
        let _ = self.composition.remove_CursorChanged(token);
      }
      let _ = self.controller.Close();
    }
  }
}

impl CompositionHost {
  pub fn new(
    parent: HWND,
    hwnd: HWND,
    env: &ICoreWebView2Environment,
    incognito: bool,
    is_main: bool,
    visible: bool,
  ) -> Result<Self> {
    let scene = Scene::get(parent)?;
    let (tx, rx) = mpsc::channel();
    let handler = CreateCoreWebView2CompositionControllerCompletedHandler::create(Box::new(
      move |error, controller| {
        let result = error.and_then(|_| controller.ok_or_else(|| E_POINTER.into()));
        tx.send(result)
          .map_err(|_| windows::core::Error::from(E_UNEXPECTED))
      },
    ));
    unsafe {
      let env10: ICoreWebView2Environment10 = env.cast()?;
      let options = env10.CreateCoreWebView2ControllerOptions()?;
      options.SetIsInPrivateModeEnabled(incognito)?;
      env10.CreateCoreWebView2CompositionControllerWithOptions(hwnd, &options, &handler)?;
    }
    let composition = webview2_com::wait_with_pump(rx)??;
    let controller = composition.cast()?;
    unsafe {
      let layer = scene.device.CreateVisual()?;
      layer.SetBorderMode(DCOMPOSITION_BORDER_MODE_HARD)?;
      let clip = scene.device.CreateRectangleClip()?;
      layer.SetClip(&clip)?;
      let rounded = scene.device.CreateVisual()?;
      let viewport_clip = scene.device.CreateRectangleClip()?;
      if !is_main {
        rounded.SetClip(&viewport_clip)?;
      }
      rounded.SetBorderMode(DCOMPOSITION_BORDER_MODE_SOFT)?;
      layer.AddVisual(&rounded, false, None)?;
      let content = scene.device.CreateVisual()?;
      content.SetBorderMode(DCOMPOSITION_BORDER_MODE_HARD)?;
      let content_transform = scene.device.CreateScaleTransform()?;
      content.SetTransform(&content_transform)?;
      rounded.AddVisual(&content, false, None)?;
      composition.SetRootVisualTarget(&content)?;
      let pinch_zoom = if cfg!(feature = "composition-scene") && !is_main {
        Some(PinchZoom::new(&controller)?)
      } else {
        None
      };
      let mut state = Rc::new(State {
        scene,
        hwnd,
        is_main,
        visible: Cell::new(visible),
        interactive: Cell::new(is_main),
        layer,
        clip,
        viewport_clip,
        content,
        content_transform,
        composition,
        controller,
        cursor_token: None,
        layout: Cell::new(None),
        overlays: RefCell::new(Vec::new()),
        hovering: Cell::new(false),
        wheel_handler: RefCell::new(None),
        pinch_zoom,
        direct_manipulation: if cfg!(feature = "composition-scene") && !is_main {
          Some(DirectManipulation::new(hwnd)?)
        } else { None },
      });
      let mut token = 0;
      let cursor_scene = Rc::downgrade(&state.scene);
      state.composition.add_CursorChanged(
        &CursorChangedEventHandler::create(Box::new(move |sender, _| {
          let active = cursor_scene
            .upgrade()
            .and_then(|scene| scene.hover.borrow().upgrade())
            .is_some_and(|target| target.hwnd == hwnd);
          if active {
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
      SetWindowSubclass(
        hwnd,
        Some(input_proc),
        SUBCLASS_ID,
        Rc::as_ptr(&state) as usize,
      )
      .ok()?;
      HOSTS.with(|hosts| {
        hosts
          .borrow_mut()
          .insert(hwnd.0 as isize, Rc::downgrade(&state));
      });
      // From this point errors must also remove the installed HWND subclass.
      let host = Self { hwnd, state };
      host.state.scene.attach(&host.state)?;
      host.state.scene.commit()?;
      Ok(host)
    }
  }

  pub fn set_bounds(&self, size: PhysicalSize<i32>, position: PhysicalPosition<i32>) -> Result<()> {
    unsafe {
      self.state.clip.SetRight2(size.width as f32)?;
      self.state.clip.SetBottom2(size.height as f32)?;
      self.state.layer.SetOffsetX2(position.x as f32)?;
      self.state.layer.SetOffsetY2(position.y as f32)?;
    }
    self.state.scene.commit()
  }

  pub fn controller(&self) -> Result<ICoreWebView2Controller> {
    Ok(self.state.controller.clone())
  }
}

impl Drop for CompositionHost {
  fn drop(&mut self) {
    if let Some(dm) = &self.state.direct_manipulation { dm.close(); }
    if let Some(zoom) = &self.state.pinch_zoom { zoom.close(); }
    unsafe {
      let _ = RemoveWindowSubclass(self.hwnd, Some(input_proc), SUBCLASS_ID);
      let _ = HOSTS.try_with(|hosts| hosts.borrow_mut().remove(&(self.hwnd.0 as isize)));
      let _ = self.state.composition.SetRootVisualTarget(None);
      self.state.scene.detach(&self.state);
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
  let pointer = data as *const State;
  Rc::increment_strong_count(pointer);
  let source = Rc::from_raw(pointer);
  let wheel_trace_id = if matches!(msg, WM_MOUSEWHEEL | WM_MOUSEHWHEEL) {
    wheel_trace::raw(hwnd.0 as usize, msg, wparam.0, GetMessageTime())
  } else { 0 };
  if msg == WM_TIMER && wparam.0 == DM_TIMER {
    if let (Some(dm), Some(zoom)) = (&source.direct_manipulation, &source.pinch_zoom) {
      match dm.tick(zoom.generation()) {
        Ok(Some(ManipulationSample::Pinch(point, scale, id))) => zoom.scale(point, scale, id),
        Ok(Some(ManipulationSample::Scroll(point, delta, id))) => zoom.scroll(point, delta, id),
        Ok(None) => {},
        Err(error) => {
          wheel_trace::direct("dm_error", format_args!("stage=update error={error}"));
          eprintln!("Direct Manipulation update failed: {error}"); dm.cancel();
        }
      }
    }
    return LRESULT(0);
  }
  if msg == DM_POINTERHITTEST {
    wheel_trace::direct("dm_hittest", format_args!("hwnd={:#x} pointer={} visible={} interactive={}",
      hwnd.0 as usize, wparam.0 & 0xffff, source.visible.get(), source.interactive.get()));
    if let (Some(dm), Some(zoom), Some(layout)) = (&source.direct_manipulation, &source.pinch_zoom, source.layout.get()) {
      let id = (wparam.0 & 0xffff) as u32;
      let mut kind = PT_POINTER;
      let mut point = POINT::default();
      if GetPointerType(id, &mut kind).is_ok() && kind == PT_TOUCHPAD
        && GetCursorPos(&mut point).is_ok() && ScreenToClient(source.scene.hwnd, &mut point).as_bool()
        && source.hit(PhysicalPosition::new(point.x, point.y)) {
        let anchor = layout.webview_point(PhysicalPosition::new(point.x - layout.host_origin.x, point.y - layout.host_origin.y));
        if let Err(error) = dm.contact(id, anchor, zoom.generation()) {
          eprintln!("Direct Manipulation contact failed: {error}"); dm.cancel();
        }
        return LRESULT(0);
      }
    }
  }
  if msg == WM_SETFOCUS {
    let _ = source
      .controller
      .MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
    return LRESULT(0);
  }
  if msg == WM_NCHITTEST {
    if cfg!(feature = "composition-scene") && !source.is_main {
      let mut point = POINT {
        x: lparam.0 as i16 as i32,
        y: (lparam.0 >> 16) as i16 as i32,
      };
      // Let Windows route input to the shell outside the interactive page.
      if ScreenToClient(source.scene.hwnd, &mut point).as_bool()
        && !source.hit(PhysicalPosition::new(point.x, point.y))
      {
        return LRESULT(HTTRANSPARENT as isize);
      }
    }
    return LRESULT(HTCLIENT as isize);
  }
  if msg == WM_MOUSELEAVE {
    let previous = source.scene.hover.replace(Weak::new()).upgrade();
    if let Some(previous) = previous {
      let _ = previous.leave();
    }
    return LRESULT(0);
  }
  if msg == WM_CAPTURECHANGED {
    source.scene.captured.replace(Weak::new());
  }
  if msg == WM_SETCURSOR && (lparam.0 as u32 & 0xffff) == HTCLIENT {
    if let Some(target) = source.scene.hover.borrow().upgrade() {
      let mut cursor = HCURSOR::default();
      if target.composition.Cursor(&mut cursor).is_ok() {
        SetCursor(Some(cursor));
        return LRESULT(1);
      }
    }
  }
  if matches!(
    msg,
    WM_MOUSEMOVE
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
    if !matches!(msg, WM_MOUSEWHEEL | WM_MOUSEHWHEEL) {
      let _ = ClientToScreen(hwnd, &mut point);
    }
    let _ = ScreenToClient(source.scene.hwnd, &mut point);
    let Some(target) = source.scene.hit(PhysicalPosition::new(point.x, point.y)) else {
      wheel_trace::event(wheel_trace_id, "route_drop", format_args!("reason=no_interactive_target"));
      return LRESULT(0);
    };
    let keys = (wparam.0 & 0xffff) as i32;
    if msg == WM_MOUSEWHEEL && keys & COREWEBVIEW2_MOUSE_EVENT_VIRTUAL_KEYS_CONTROL.0 != 0
      && target.direct_manipulation.is_some() {
      wheel_trace::event(wheel_trace_id, "route_suppressed", format_args!("reason=direct_manipulation_is_pinch_source"));
      return LRESULT(0);
    }
    if matches!(msg, WM_MOUSEWHEEL | WM_MOUSEHWHEEL) {
      let pinch = msg == WM_MOUSEWHEEL && keys & COREWEBVIEW2_MOUSE_EVENT_VIRTUAL_KEYS_CONTROL.0 != 0;
      let zoomed = target.layout.get().is_some_and(|layout| layout.content_scale > 1.0);
      if let Some(handler) = target.wheel_handler.borrow().as_ref().filter(|_| pinch || zoomed) {
        wheel_trace::event(wheel_trace_id, "route_legacy", format_args!("pinch={pinch} zoomed={zoomed}"));
        // Preserve sub-detent Win32 deltas and use the DOM direction on both axes.
        let delta = i32::from((wparam.0 >> 16) as i16);
        let delta = if msg == WM_MOUSEHWHEEL {
          PhysicalPosition::new(delta, 0)
        } else {
          PhysicalPosition::new(0, -delta)
        };
        handler(
          PhysicalPosition::new(point.x, point.y),
          delta,
          pinch,
        );
        return LRESULT(0);
      }
    }
    if msg == WM_MOUSEMOVE {
      let previous = source.scene.hover.replace(Rc::downgrade(&target)).upgrade();
      if let Some(previous) = previous.filter(|old| !Rc::ptr_eq(old, &target)) {
        let _ = previous.leave();
      }
      target.hovering.set(true);
      let mut tracking = TRACKMOUSEEVENT {
        cbSize: std::mem::size_of::<TRACKMOUSEEVENT>() as u32,
        dwFlags: TME_LEAVE,
        hwndTrack: hwnd,
        dwHoverTime: 0,
      };
      let _ = TrackMouseEvent(&mut tracking);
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
      source.scene.captured.replace(Rc::downgrade(&target));
      let _ = SetFocus(Some(target.hwnd));
      SetCapture(hwnd);
    }
    if matches!(
      msg,
      WM_LBUTTONUP | WM_RBUTTONUP | WM_MBUTTONUP | WM_XBUTTONUP
    ) && keys & (1 | 2 | 16 | 32 | 64) == 0
    {
      source.scene.captured.replace(Weak::new());
      let _ = ReleaseCapture();
    }
    if let Some(layout) = target.layout.get() {
      let local = layout.webview_point(PhysicalPosition::new(
        point.x - layout.host_origin.x,
        point.y - layout.host_origin.y,
      ));
      point.x = local.x;
      point.y = local.y;
    }
    let mouse_data = if matches!(
      msg,
      WM_MOUSEWHEEL | WM_MOUSEHWHEEL | WM_XBUTTONDOWN | WM_XBUTTONUP | WM_XBUTTONDBLCLK
    ) {
      ((wparam.0 >> 16) as u16 as i16 as i32) as u32
    } else {
      0
    };
    wheel_trace::event(wheel_trace_id, "route_webview2", format_args!("mouse_data={mouse_data}"));
    let _ = target.composition.SendMouseInput(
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
