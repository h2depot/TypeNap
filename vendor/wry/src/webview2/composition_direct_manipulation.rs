//! Read precision touchpad scale before Windows promotes it to wheel detents.
//! The fake viewport has no compositor binding; only CDP changes page pixels.
use super::composition_wheel_trace as trace;
use super::*;
use std::{
  cell::Cell,
  time::{Duration, Instant},
};
use windows::Win32::Graphics::DirectManipulation::*;

pub(super) const DM_TIMER: usize = 0x57444d50;
const PINCH_START_RATIO: f64 = 1.002;
const REVERSAL_RATIO: f64 = 1.03;

pub(super) enum ManipulationSample {
  Pinch(PhysicalPosition<i32>, f64, u64),
  Scroll(PhysicalPosition<i32>, PhysicalPosition<f64>, u64),
}

pub(super) struct DirectManipulation {
  manager: IDirectManipulationManager,
  update: IDirectManipulationUpdateManager,
  viewport: IDirectManipulationViewport,
  content: IDirectManipulationContent,
  hwnd: HWND,
  rect: Cell<RECT>,
  tracking: Cell<bool>,
  seen_running: Cell<bool>,
  started: Cell<Instant>,
  last_scale: Cell<f64>,
  accepted_scale: Cell<f64>,
  scale_direction: Cell<i8>,
  initial_scale: Cell<f64>,
  last_translation: Cell<[f64; 2]>,
  pinching: Cell<bool>,
  anchor: Cell<PhysicalPosition<i32>>,
  generation: Cell<u64>,
  closed: Cell<bool>,
}

impl DirectManipulation {
  pub fn new(hwnd: HWND) -> windows::core::Result<Self> {
    unsafe {
      let manager: IDirectManipulationManager =
        CoCreateInstance(&DirectManipulationManager, None, CLSCTX_INPROC_SERVER)?;
      let update = manager.GetUpdateManager()?;
      let viewport: IDirectManipulationViewport =
        manager.CreateViewport(None::<&IDirectManipulationFrameInfoProvider>, hwnd)?;
      let content = match viewport.GetPrimaryContent() {
        Ok(content) => content,
        Err(error) => {
          let _ = viewport.Abandon();
          return Err(error);
        }
      };
      let dm = Self {
        manager,
        update,
        viewport,
        content,
        hwnd,
        rect: Cell::new(RECT {
          left: 0,
          top: 0,
          right: 1000,
          bottom: 1000,
        }),
        tracking: Cell::new(false),
        seen_running: Cell::new(false),
        started: Cell::new(Instant::now()),
        last_scale: Cell::new(1.0),
        accepted_scale: Cell::new(1.0),
        scale_direction: Cell::new(0),
        initial_scale: Cell::new(1.0),
        last_translation: Cell::new([0.0; 2]),
        pinching: Cell::new(false),
        anchor: Cell::new(PhysicalPosition::new(0, 0)),
        generation: Cell::new(0),
        closed: Cell::new(false),
      };
      // SetContact transfers the touchpad sequence to DM, including panning.
      // Forward both translation axes explicitly; retain translation inertia
      // but do not enable scale inertia for a live pinch.
      dm.viewport.ActivateConfiguration(
        DIRECTMANIPULATION_CONFIGURATION_INTERACTION
          | DIRECTMANIPULATION_CONFIGURATION_TRANSLATION_X
          | DIRECTMANIPULATION_CONFIGURATION_TRANSLATION_Y
          | DIRECTMANIPULATION_CONFIGURATION_TRANSLATION_INERTIA
          | DIRECTMANIPULATION_CONFIGURATION_SCALING,
      )?;
      dm.viewport
        .SetViewportOptions(DIRECTMANIPULATION_VIEWPORT_OPTIONS_MANUALUPDATE)?;
      dm.viewport.SetViewportRect(&dm.rect.get())?;
      let primary: IDirectManipulationPrimaryContent = dm.viewport.GetPrimaryContent()?;
      // This sensor's transform starts at 1 for each gesture. It must be able
      // to move below 1 even when the web page is already magnified.
      primary.SetZoomBoundaries(0.1, 100.0)?;
      dm.manager.Activate(hwnd)?;
      dm.viewport.Enable()?;
      dm.update
        .Update(None::<&IDirectManipulationFrameInfoProvider>)?;
      trace::direct("dm_ready", format_args!("hwnd={:#x}", hwnd.0 as usize));
      Ok(dm)
    }
  }

  pub fn resize(&self, width: u32, height: u32) -> windows::core::Result<()> {
    let rect = RECT {
      left: 0,
      top: 0,
      right: width.max(1) as i32,
      bottom: height.max(1) as i32,
    };
    if rect == self.rect.get() {
      return Ok(());
    }
    self.cancel();
    unsafe {
      self.viewport.SetViewportRect(&rect)?;
    }
    self.rect.set(rect);
    self.reset_transform()
  }

  pub fn contact(
    &self,
    pointer: u32,
    anchor: PhysicalPosition<i32>,
    generation: u64,
  ) -> windows::core::Result<()> {
    if self.closed.get() {
      return Err(E_UNEXPECTED.into());
    }
    if !self.tracking.get() {
      self.reset_transform()?;
      self.anchor.set(anchor);
      self.generation.set(generation);
      self.seen_running.set(false);
      self.started.set(Instant::now());
    }
    unsafe {
      self.viewport.SetContact(pointer)?;
      if SetTimer(Some(self.hwnd), DM_TIMER, 16, None) == 0 {
        self.cancel();
        return Err(windows::core::Error::from_win32());
      }
    }
    self.tracking.set(true);
    trace::direct(
      "dm_contact",
      format_args!(
        "hwnd={:#x} pointer={pointer} generation={generation}",
        self.hwnd.0 as usize
      ),
    );
    Ok(())
  }

  pub fn tick(&self, generation: u64) -> windows::core::Result<Option<ManipulationSample>> {
    if !self.tracking.get() || self.closed.get() {
      return Ok(None);
    }
    if generation != self.generation.get() {
      self.cancel();
      return Ok(None);
    }
    unsafe {
      // MANUALUPDATE keeps all COM operations and samples on the host UI
      // thread; no delegate-thread callback can touch an Rc<WebView>.
      self
        .update
        .Update(None::<&IDirectManipulationFrameInfoProvider>)?;
      let status = self.viewport.GetStatus()?;
      let mut transform = [0.0_f32; 6];
      self.content.GetContentTransform(&mut transform)?;
      let scale = f64::from(transform[0]);
      if !scale.is_finite() || scale <= 0.0 {
        return Err(E_UNEXPECTED.into());
      }
      let previous = self.last_scale.replace(scale);
      let ratio = scale / previous;
      let translation = [f64::from(transform[4]), f64::from(transform[5])];
      if !translation.into_iter().all(f64::is_finite) {
        return Err(E_UNEXPECTED.into());
      }
      let previous_translation = self.last_translation.replace(translation);
      let scroll = PhysicalPosition::new(
        previous_translation[0] - translation[0],
        previous_translation[1] - translation[1],
      );
      // Scaling about an anchor also translates the content. Once a gesture
      // scales, do not mistake any later anchor drift for two-finger scrolling.
      let start_ratio = scale / self.initial_scale.get();
      if start_ratio >= PINCH_START_RATIO || start_ratio <= 1.0 / PINCH_START_RATIO {
        self.pinching.set(true);
      }
      if status == DIRECTMANIPULATION_RUNNING
        || status == DIRECTMANIPULATION_INERTIA
        || scale != previous
        || translation != previous_translation
      {
        self.seen_running.set(true);
      }
      let sample = if self.pinching.get() && scale != previous {
        let id = trace::direct("dm_scale", format_args!(
          "hwnd={:#x} absolute_scale={scale:.12} previous_scale={previous:.12} relative_scale={ratio:.12} log_scale={:.12} status={}",
          self.hwnd.0 as usize, ratio.ln(), status.0,
        ));
        // Hold small reversals, then forward only movement beyond the margin.
        let mut ratio = scale / self.accepted_scale.get();
        let direction = self.scale_direction.get();
        if ratio == 1.0
          || (direction > 0 && ratio < 1.0 && ratio > 1.0 / REVERSAL_RATIO)
          || (direction < 0 && ratio > 1.0 && ratio < REVERSAL_RATIO)
        {
          None
        } else {
          let next_direction = if ratio > 1.0 { 1 } else { -1 };
          if direction != 0 && direction != next_direction {
            ratio = if next_direction > 0 { ratio / REVERSAL_RATIO } else { ratio * REVERSAL_RATIO };
          }
          self.accepted_scale.set(scale);
          self.scale_direction.set(next_direction);
          Some(ManipulationSample::Pinch(self.anchor.get(), ratio, id))
        }
      } else if !self.pinching.get() && (scroll.x != 0.0 || scroll.y != 0.0) {
        let id = trace::direct(
          "dm_scroll",
          format_args!(
            "hwnd={:#x} delta_x={:.12} delta_y={:.12} status={}",
            self.hwnd.0 as usize, scroll.x, scroll.y, status.0,
          ),
        );
        Some(ManipulationSample::Scroll(self.anchor.get(), scroll, id))
      } else {
        None
      };
      // Sample the final transform before resetting; never send the reset to
      // CDP as a reverse pinch. A non-scaling contact times out without zoom.
      if (self.seen_running.get() && status == DIRECTMANIPULATION_READY)
        || (!self.seen_running.get() && self.started.get().elapsed() > Duration::from_secs(2))
      {
        self.cancel();
      }
      Ok(sample)
    }
  }

  fn reset_transform(&self) -> windows::core::Result<()> {
    let rect = self.rect.get();
    unsafe {
      self.viewport.ZoomToRect(
        rect.left as f32,
        rect.top as f32,
        rect.right as f32,
        rect.bottom as f32,
        false,
      )?;
      self
        .update
        .Update(None::<&IDirectManipulationFrameInfoProvider>)?;
      let mut transform = [0.0; 6];
      self.content.GetContentTransform(&mut transform)?;
      let scale = f64::from(transform[0]);
      if !scale.is_finite() || scale <= 0.0 {
        return Err(E_UNEXPECTED.into());
      }
      self.last_scale.set(scale);
      self.accepted_scale.set(scale);
      self.scale_direction.set(0);
      self.initial_scale.set(scale);
      self
        .last_translation
        .set([f64::from(transform[4]), f64::from(transform[5])]);
      self.pinching.set(false);
    }
    Ok(())
  }

  pub fn cancel(&self) {
    let was_tracking = self.tracking.replace(false);
    unsafe {
      let _ = KillTimer(Some(self.hwnd), DM_TIMER);
      let _ = self.viewport.Stop();
      let _ = self.viewport.ReleaseAllContacts();
    }
    if let Err(error) = self.reset_transform() {
      eprintln!("Direct Manipulation reset failed: {error}");
    }
    if was_tracking {
      trace::direct("dm_end", format_args!("hwnd={:#x}", self.hwnd.0 as usize));
    }
  }

  pub fn close(&self) {
    if self.closed.replace(true) {
      return;
    }
    self.cancel();
    unsafe {
      let _ = self.viewport.Abandon();
      let _ = self.manager.Deactivate(self.hwnd);
    }
  }
}

impl Drop for DirectManipulation {
  fn drop(&mut self) {
    self.close();
  }
}
