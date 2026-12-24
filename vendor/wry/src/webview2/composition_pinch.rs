// Copyright 2020-2023 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0 OR MIT

//! Apply touchpad Page Scale updates and align the anchor during viewport resize.
use super::*;
use super::composition_wheel_trace as wheel_trace;
use std::{
  cell::Cell,
  rc::Weak,
  time::{Duration, Instant},
};

#[derive(Clone, Copy)]
struct Pinch {
  point: PhysicalPosition<i32>,
  log_scale: f64,
  updated: Instant,
  first_id: u64,
  last_id: u64,
  count: usize,
}

#[derive(Clone, Copy)]
struct Scroll {
  point: PhysicalPosition<i32>,
  delta: PhysicalPosition<f64>,
  trace_id: u64,
}

#[derive(Clone, Copy)]
struct PageViewport {
  scale: f64,
  left: f64,
  top: f64,
}

impl PageViewport {
  fn parse(value: &str) -> windows::core::Result<Self> {
    let [scale, left, top] = parse_numbers::<3>(value)?;
    if scale <= 0.0 { return Err(E_UNEXPECTED.into()); }
    Ok(Self { scale, left, top })
  }
}

fn parse_numbers<const N: usize>(value: &str) -> windows::core::Result<[f64; N]> {
  let invalid = || windows::core::Error::from(E_UNEXPECTED);
  let array = value.strip_prefix('[').and_then(|v| v.strip_suffix(']')).ok_or_else(invalid)?;
  let mut parts = array.split(',');
  let mut values = [0.0; N];
  for value in &mut values {
    *value = parts.next().and_then(|p| p.trim().parse::<f64>().ok())
      .filter(|v| v.is_finite()).ok_or_else(invalid)?;
  }
  if parts.next().is_some() { return Err(invalid()); }
  Ok(values)
}

pub(super) struct PinchZoom {
  controller: ICoreWebView2Controller,
  core: ICoreWebView2,
  pending: Cell<Option<Pinch>>,
  pending_scroll: Cell<Option<Scroll>>,
  trace_scroll_in_flight: Cell<Option<Scroll>>,
  busy: Cell<bool>,
  generation: Cell<u64>,
  navigation: Cell<Option<u64>>,
  failed: Cell<bool>,
  closed: Cell<bool>,
  starting_token: Cell<Option<i64>>,
  completed_token: Cell<Option<i64>>,
  trace_in_flight: Cell<Option<Pinch>>,
}

impl PinchZoom {
  pub fn new(controller: &ICoreWebView2Controller) -> windows::core::Result<Rc<Self>> {
    let zoom = Rc::new(Self {
      controller: controller.clone(),
      core: unsafe { controller.CoreWebView2()? },
      pending: Cell::new(None),
      pending_scroll: Cell::new(None),
      trace_scroll_in_flight: Cell::new(None),
      busy: Cell::new(false),
      generation: Cell::new(0),
      navigation: Cell::new(None),
      failed: Cell::new(false),
      closed: Cell::new(false),
      starting_token: Cell::new(None),
      completed_token: Cell::new(None),
      trace_in_flight: Cell::new(None),
    });
    unsafe {
      let weak = Rc::downgrade(&zoom);
      let mut token = 0;
      zoom.core.add_NavigationStarting(
        &NavigationStartingEventHandler::create(Box::new(move |_, args| {
          if let (Some(zoom), Some(args)) = (weak.upgrade(), args) {
            let mut id = 0;
            args.NavigationId(&mut id)?;
            zoom.cancel_pending();
            zoom.navigation.set(Some(id));
            zoom.failed.set(false);
          }
          Ok(())
        })),
        &mut token,
      )?;
      zoom.starting_token.set(Some(token));
      let weak = Rc::downgrade(&zoom);
      zoom.core.add_NavigationCompleted(
        &NavigationCompletedEventHandler::create(Box::new(move |_, args| {
          if let (Some(zoom), Some(args)) = (weak.upgrade(), args) {
            let mut id = 0;
            args.NavigationId(&mut id)?;
            if zoom.navigation.get() == Some(id) {
              zoom.navigation.set(None);
            }
          }
          Ok(())
        })),
        &mut token,
      )?;
      zoom.completed_token.set(Some(token));
    }
    Ok(zoom)
  }

  pub fn cancel_pending(&self) {
    if let Some(scroll) = self.pending_scroll.take() {
      wheel_trace::event(scroll.trace_id, "scroll_drop", format_args!("reason=navigation_hide_or_close"));
    }
    if let Some(pinch) = self.pending.take() {
      trace_batch(pinch, "drop_cancel", "navigation_hide_or_close");
    }
    self.generation.set(self.generation.get().wrapping_add(1));
    wheel_trace::flush();
    // The running CDP call cannot be revoked. Wait for its callback before
    // sending anything else; its old generation cannot dispatch another pinch.
  }

  pub fn close(&self) {
    self.closed.set(true);
    self.cancel_pending();
    unsafe {
      if let Some(token) = self.starting_token.take() {
        let _ = self.core.remove_NavigationStarting(token);
      }
      if let Some(token) = self.completed_token.take() {
        let _ = self.core.remove_NavigationCompleted(token);
      }
    }
  }

  pub fn generation(&self) -> u64 { self.generation.get() }

  pub fn scroll(self: &Rc<Self>, point: PhysicalPosition<i32>, delta: PhysicalPosition<f64>, trace_id: u64) {
    if self.closed.get() || self.failed.get() || self.navigation.get().is_some()
      || !delta.x.is_finite() || !delta.y.is_finite() { return; }
    let previous = self.pending_scroll.take();
    let delta = previous.map_or(delta, |p| PhysicalPosition::new(p.delta.x + delta.x, p.delta.y + delta.y));
    self.pending_scroll.set(Some(Scroll { point, delta, trace_id }));
    self.drain();
  }

  pub fn scale(self: &Rc<Self>, point: PhysicalPosition<i32>, relative_scale: f64, trace_id: u64) {
    wheel_trace::event(trace_id, "pinch_input", format_args!("source=direct_manipulation relative_scale={relative_scale:.12} busy={} closed={} failed={} navigating={}",
      self.busy.get(), self.closed.get(), self.failed.get(), self.navigation.get().is_some()));
    if self.closed.get() || self.failed.get() || self.navigation.get().is_some()
      || !relative_scale.is_finite() || relative_scale <= 0.0 || relative_scale == 1.0 {
      wheel_trace::event(trace_id, "drop_input", format_args!("closed={} failed={} navigating={} relative_scale={relative_scale}",
        self.closed.get(), self.failed.get(), self.navigation.get().is_some()));
      return;
    }
    let now = Instant::now();
    let previous = self.pending.take();
    if let Some(p) = previous.filter(|p| now.duration_since(p.updated) >= Duration::from_millis(250)) {
      trace_batch(p, "drop_pending_age", "age_ge_250ms");
    }
    let previous = previous.filter(|p| now.duration_since(p.updated) < Duration::from_millis(250));
    // Direct Manipulation supplies a floating-point scale ratio. Accumulate
    // its logarithm directly, without detents, integer casts or sensitivity.
    let before = previous.map_or(0.0, |p| p.log_scale);
    let unclamped = before + relative_scale.ln();
    let log_scale = unclamped
      .clamp(-std::f64::consts::LN_2 * 2.0, std::f64::consts::LN_2 * 2.0);
    wheel_trace::event(trace_id, "accumulate", format_args!("before_log={before:.12} relative_scale={relative_scale:.12} unclamped_log={unclamped:.12} after_log={log_scale:.12} clamped={}", unclamped != log_scale));
    self.pending.set(Some(Pinch {
      point,
      log_scale,
      updated: now,
      first_id: previous.map_or(trace_id, |p| p.first_id),
      last_id: trace_id,
      count: previous.map_or(1, |p| p.count + 1),
    }));
    self.drain();
  }

  fn drain(self: &Rc<Self>) {
    if self.closed.get() || self.busy.get() || self.failed.get() || self.navigation.get().is_some()
    {
      return;
    }
    let Some(pinch) = self.pending.take() else {
      self.drain_scroll();
      return;
    };
    if pinch.updated.elapsed() > Duration::from_millis(250) || pinch.log_scale.abs() < 1e-6 {
      trace_batch(pinch, "drop_drain", "age_gt_250ms_or_near_zero");
      self.drain_scroll();
      return;
    }
    trace_batch(pinch, "query_scale", "begin");
    self.trace_in_flight.set(Some(pinch));
    self.busy.set(true);
    let generation = self.generation.get();
    let weak = Rc::downgrade(self);
    // The resize handler divides by the actual page scale itself.
    let (x, y, _) = match self.css_coordinates(pinch.point, 1.0) {
      Ok(anchor) => anchor,
      Err(error) => return self.finish(generation, Err(error)),
    };
    let script = anchor_script(x, y);
    let result = unsafe {
      self.core.ExecuteScript(
        &script,
        &ExecuteScriptCompletedHandler::create(Box::new(move |result, value| {
          if let Some(zoom) = weak.upgrade() {
            if zoom.closed.get()
              || zoom.generation.get() != generation
              || pinch.updated.elapsed() > Duration::from_millis(250)
            {
              trace_batch(pinch, "drop_query", "closed_generation_changed_or_age_gt_250ms");
              zoom.finish(generation, Ok(()));
              return Ok(());
            }
            let result = result.and_then(|_| {
              zoom.send(pinch, PageViewport::parse(&value)?, (x, y), generation)
            });
            if result.is_err() {
              zoom.finish(generation, result);
            }
          }
          Ok(())
        })),
      )
    };
    if result.is_err() {
      self.finish(generation, result);
    }
  }

  fn send(
    self: &Rc<Self>,
    pinch: Pinch,
    before: PageViewport,
    anchor: (f64, f64),
    generation: u64,
  ) -> windows::core::Result<()> {
    unsafe {
      let target_scale = before.scale * pinch.log_scale.exp();
      if !target_scale.is_finite() || target_scale <= 0.0 {
        return Err(E_INVALIDARG.into());
      }
      let params = HSTRING::from(format!(
        "{{\"pageScaleFactor\":{target_scale}}}",
      ));
      let weak: Weak<Self> = Rc::downgrade(self);
      trace_batch(pinch, "cdp_send", "Emulation.setPageScaleFactor");
      wheel_trace::event(pinch.last_id, "page_scale_target", format_args!(
        "before={} target={target_scale} page_left={} page_top={} anchor_x={} anchor_y={}",
        before.scale, before.left, before.top, anchor.0, anchor.1));
      self.core.CallDevToolsProtocolMethod(
        w!("Emulation.setPageScaleFactor"),
        &params,
        &CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |result, _| {
          if let Some(zoom) = weak.upgrade() {
            zoom.finish(generation, result);
          }
          Ok(())
        })),
      )
    }
  }

  fn css_coordinates(&self, point: PhysicalPosition<i32>, page_scale: f64) -> windows::core::Result<(f64, f64, f64)> {
    unsafe {
      let mut hwnd = HWND::default();
      self.controller.ParentWindow(&mut hwnd)?;
      let mut raster = util::dpi_to_scale_factor(util::hwnd_dpi(hwnd));
      if let Ok(controller) = self.controller.cast::<ICoreWebView2Controller3>() {
        controller.RasterizationScale(&mut raster)?;
      }
      let mut page_zoom = 1.0;
      self.controller.ZoomFactor(&mut page_zoom)?;
      let factor = raster * page_zoom * page_scale;
      if !factor.is_finite() || factor <= 0.0 {
        return Err(E_UNEXPECTED.into());
      }
      let mut bounds = RECT::default();
      self.controller.Bounds(&mut bounds)?;
      let width = bounds.right - bounds.left;
      let height = bounds.bottom - bounds.top;
      if width <= 0 || height <= 0 {
        return Err(E_INVALIDARG.into());
      }
      Ok((point.x.clamp(0, width - 1) as f64 / factor, point.y.clamp(0, height - 1) as f64 / factor, factor))
    }
  }

  fn drain_scroll(self: &Rc<Self>) {
    let Some(scroll) = self.pending_scroll.take() else { return };
    if scroll.delta.x == 0.0 && scroll.delta.y == 0.0 { return; }
    self.busy.set(true);
    self.trace_scroll_in_flight.set(Some(scroll));
    let generation = self.generation.get();
    let weak = Rc::downgrade(self);
    let result = unsafe {
      self.core.ExecuteScript(w!("window.visualViewport ? window.visualViewport.scale : 1"),
        &ExecuteScriptCompletedHandler::create(Box::new(move |result, value| {
          if let Some(zoom) = weak.upgrade() {
            if zoom.closed.get() || zoom.generation.get() != generation {
              zoom.finish(generation, Ok(()));
              return Ok(());
            }
            let result = result.and_then(|_| {
              let page_scale = value.parse::<f64>().ok().filter(|s| s.is_finite() && *s > 0.0)
                .ok_or_else(|| windows::core::Error::from(E_UNEXPECTED))?;
              zoom.send_scroll(scroll, page_scale, generation)
            });
            if result.is_err() { zoom.finish(generation, result); }
          }
          Ok(())
        })),
      )
    };
    if result.is_err() { self.finish(generation, result); }
  }

  fn send_scroll(self: &Rc<Self>, scroll: Scroll, page_scale: f64, generation: u64) -> windows::core::Result<()> {
    let (x, y, factor) = self.css_coordinates(scroll.point, page_scale)?;
    let dx = scroll.delta.x / factor;
    let dy = scroll.delta.y / factor;
    // CDP multiplies CSS wheel deltas by page zoom/scale and delivers precise
    // pixel scrolling. Never convert these values to Win32 wheel detents.
    let params = HSTRING::from(format!(
      "{{\"type\":\"mouseWheel\",\"x\":{x},\"y\":{y},\"deltaX\":{dx},\"deltaY\":{dy},\"modifiers\":0}}"
    ));
    wheel_trace::event(scroll.trace_id, "scroll_send", format_args!("delta_x={dx:.12} delta_y={dy:.12} x={x:.6} y={y:.6}"));
    let weak = Rc::downgrade(self);
    unsafe {
      self.core.CallDevToolsProtocolMethod(
        w!("Input.dispatchMouseEvent"),
        &params,
        &CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |result, _| {
          if let Some(zoom) = weak.upgrade() {
            zoom.finish(generation, result);
          }
          Ok(())
        })),
      )
    }
  }

  fn finish(self: &Rc<Self>, generation: u64, result: windows::core::Result<()>) {
    if let Some(scroll) = self.trace_scroll_in_flight.take() {
      wheel_trace::event(scroll.trace_id, "scroll_complete", format_args!("ok={} generation_current={} error={:?}",
        result.is_ok(), generation == self.generation.get(), result.as_ref().err()));
    }
    if let Some(pinch) = self.trace_in_flight.take() {
      wheel_trace::event(pinch.last_id, "complete", format_args!("first={} last={} count={} ok={} generation_current={} error={:?}",
        pinch.first_id, pinch.last_id, pinch.count, result.is_ok(), generation == self.generation.get(), result.as_ref().err()));
    }
    self.busy.set(false);
    if generation == self.generation.get() {
      if let Err(error) = result {
        // Avoid retry storms and silently falling back to layout-changing zoom.
        // A new navigation permits a retry on its new document.
        eprintln!("WebView2 CDP gesture input failed: {error}");
        self.failed.set(true);
        if let Some(scroll) = self.pending_scroll.take() {
          wheel_trace::event(scroll.trace_id, "scroll_drop", format_args!("reason=cdp_error"));
        }
        if let Some(pinch) = self.pending.take() { trace_batch(pinch, "drop_error", "cdp_or_scale_query_failed"); }
      }
    }
    self.drain();
  }
}

// Arm before setPageScaleFactor. Several CDP completions can precede one
// resize, so carry the uncommitted origin forward without scrolling early.
fn anchor_script(x: f64, y: f64) -> HSTRING {
  HSTRING::from(format!(r#"(() => {{
    const v = window.visualViewport;
    if (!v || !(v.scale > 0)) return null;
    const key = Symbol.for('typenap.pinchAnchor');
    const scale = v.scale;
    const left = v.pageLeft, top = v.pageTop;
    const prev = v[key];
    const originX = prev ? prev.pageX - prev.x / scale : left;
    const originY = prev ? prev.pageY - prev.y / scale : top;
    const state = {{
      x: {x}, y: {y},
      pageX: originX + {x} / scale,
      pageY: originY + {y} / scale,
      initialScale: prev ? prev.initialScale : scale
    }};
    if (prev) prev.cancel();
    function cancel() {{
      v.removeEventListener('resize', align);
      clearTimeout(state.timer);
      if (v[key] === state) delete v[key];
    }}
    function align() {{
      const actual = v.scale;
      if (v[key] !== state || !(actual > 0) || actual === state.initialScale) return;
      cancel();
      const desiredLeft = state.pageX - state.x / actual;
      window.scrollTo({{
        left: desiredLeft - v.offsetLeft,
        top: state.pageY - state.y / actual - v.offsetTop,
        behavior: 'instant'
      }});
      // A fixed target lets Blink pan the visual viewport even when the
      // layout viewport has no horizontal scroll range.
      const root = document.documentElement;
      if (!root || actual <= 1 || Math.abs(desiredLeft - v.pageLeft) * actual < 0.5) return;
      const maxX = Math.max(0, root.clientWidth - v.width);
      const offset = Math.min(maxX, Math.max(0, desiredLeft - window.scrollX));
      if (Math.abs(offset - v.offsetLeft) * actual < 0.5) return;
      const marker = document.createElement('div');
      marker.style.cssText = 'all:initial!important;position:fixed!important;' +
        'visibility:hidden!important;pointer-events:none!important;contain:strict!important;' +
        'width:1px!important;height:1px!important;direction:ltr!important;' +
        'left:' + offset + 'px!important;top:' + (v.offsetTop + v.height / 2) + 'px!important';
      try {{
        root.appendChild(marker);
        marker.scrollIntoView({{inline:'start', block:'nearest', behavior:'instant'}});
      }} finally {{
        marker.remove();
      }}
    }}
    state.cancel = cancel;
    v[key] = state;
    v.addEventListener('resize', align);
    // A clamped scale may produce no resize. Cleanup never moves the page.
    state.timer = setTimeout(cancel, 250);
    return [scale, left, top];
  }})()"#))
}

fn trace_batch(pinch: Pinch, stage: &str, reason: &str) {
  wheel_trace::event(pinch.last_id, stage, format_args!(
    "first={} last={} count={} log_scale={:.12} scale_factor={:.12} age_us={} reason={reason}",
    pinch.first_id, pinch.last_id, pinch.count,
    pinch.log_scale, pinch.log_scale.exp(), pinch.updated.elapsed().as_micros(),
  ));
}

impl Drop for PinchZoom {
  fn drop(&mut self) {
    self.close();
  }
}
