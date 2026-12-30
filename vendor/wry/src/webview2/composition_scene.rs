//! One device/target per application window. Controllers contribute visuals;
//! their HWNDs remain input/focus hosts and never own independent render targets.
use super::composition::State;
use super::*;
use std::{
  cell::{Cell, RefCell},
  collections::HashMap,
  rc::{Rc, Weak},
};
use windows::Win32::Graphics::{
  Direct2D::{
    Common::{D2D1_COLOR_F, D2D_RECT_F},
    D2D1CreateDevice, ID2D1DeviceContext, D2D1_ANTIALIAS_MODE_ALIASED,
  },
  Direct3D::{D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP},
  Direct3D11::{D3D11CreateDevice, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_SDK_VERSION},
  DirectComposition::*,
  Dxgi::{
    Common::{DXGI_ALPHA_MODE_IGNORE, DXGI_FORMAT_B8G8R8A8_UNORM},
    IDXGIDevice,
  },
};

// Keep opaque pixels below both WebViews while either producer changes frames.
// A single solid pixel covers the workspace without a window-sized texture.
fn backdrop_device() -> Result<(IDCompositionDevice, IDCompositionSurface)> {
  unsafe {
    let mut d3d = None;
    let mut create = |driver| {
      D3D11CreateDevice(
        None,
        driver,
        HMODULE::default(),
        D3D11_CREATE_DEVICE_BGRA_SUPPORT,
        None,
        D3D11_SDK_VERSION,
        Some(&mut d3d),
        None,
        None,
      )
    };
    create(D3D_DRIVER_TYPE_HARDWARE).or_else(|_| create(D3D_DRIVER_TYPE_WARP))?;
    let dxgi: IDXGIDevice = d3d.ok_or_else(windows::core::Error::empty)?.cast()?;
    let d2d = D2D1CreateDevice(&dxgi, None)?;
    let device: IDCompositionDevice = DCompositionCreateDevice2(&d2d)?;
    let surface = device.CreateSurface(1, 1, DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_ALPHA_MODE_IGNORE)?;
    let mut offset = POINT::default();
    let context: ID2D1DeviceContext = surface.BeginDraw(None, &mut offset)?;
    context.SetDpi(96.0, 96.0);
    let bounds = D2D_RECT_F {
      left: offset.x as f32,
      top: offset.y as f32,
      right: offset.x as f32 + 1.0,
      bottom: offset.y as f32 + 1.0,
    };
    let neutral = 26.0 / 255.0;
    context.PushAxisAlignedClip(&bounds, D2D1_ANTIALIAS_MODE_ALIASED);
    context.Clear(Some(&D2D1_COLOR_F { r: neutral, g: neutral, b: neutral, a: 1.0 }));
    context.PopAxisAlignedClip();
    surface.EndDraw()?;
    Ok((device, surface))
  }
}

thread_local! {
  static SCENES: RefCell<HashMap<isize, Weak<Scene>>> = RefCell::new(HashMap::new());
  // The transparent native shell has no CompositionHost of its own. Keep the
  // backdrop alive across the gap between the last page and the next shell paint.
  static WINDOW_SCENES: RefCell<HashMap<isize, Rc<Scene>>> = RefCell::new(HashMap::new());
}

const SCENE_SUBCLASS: usize = 0x544e53;

unsafe extern "system" fn scene_proc(
  hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM, id: usize, _: usize,
) -> LRESULT {
  let key = hwnd.0 as isize;
  match msg {
    WM_SIZE | WM_DPICHANGED => {
      let scene = WINDOW_SCENES.try_with(|scenes| scenes.borrow().get(&key).cloned());
      if let Ok(Some(scene)) = scene {
        let _ = scene.commit();
      }
    }
    WM_NCDESTROY => {
      let _ = RemoveWindowSubclass(hwnd, Some(scene_proc), id);
      let _ = SCENES.try_with(|scenes| scenes.borrow_mut().remove(&key));
      // Release COM objects outside the registry borrow, even on reentry.
      let _ = WINDOW_SCENES.try_with(|scenes| scenes.borrow_mut().remove(&key));
    }
    _ => {}
  }
  DefSubclassProc(hwnd, msg, wp, lp)
}

pub(super) struct Scene {
  pub hwnd: HWND,
  pub device: IDCompositionDevice,
  _target: IDCompositionTarget,
  _root: IDCompositionVisual,
  clip: IDCompositionRectangleClip,
  pages: IDCompositionVisual,
  shell: IDCompositionVisual,
  backdrop: Option<(IDCompositionVisual, IDCompositionScaleTransform)>,
  backdrop_size: Cell<(u32, u32, u32)>,
  states: RefCell<Vec<Weak<State>>>,
  pub hover: RefCell<Weak<State>>,
  pub captured: RefCell<Weak<State>>,
  batch_depth: Cell<usize>,
  clip_dirty: Cell<bool>,
}

impl Scene {
  pub fn get(parent: HWND) -> Result<Rc<Self>> {
    let hwnd = unsafe { GetAncestor(parent, GA_ROOT) };
    let hwnd = if hwnd.0.is_null() { parent } else { hwnd };
    if let Some(scene) = SCENES.with(|scenes| {
      scenes
        .borrow()
        .get(&(hwnd.0 as isize))
        .and_then(Weak::upgrade)
    }) {
      return Ok(scene);
    }
    let scene = unsafe {
      let (device, backdrop) = if cfg!(feature = "composition-scene") {
        match backdrop_device() {
          Ok((device, surface)) => (device, Some(surface)),
          Err(error) => {
            #[cfg(debug_assertions)]
            eprintln!("WebView composition backdrop unavailable: {error}");
            let _ = error;
            (DCompositionCreateDevice2(None)?, None)
          }
        }
      } else {
        (DCompositionCreateDevice2(None)?, None)
      };
      // The standard shell WebView is a child HWND above the page visuals.
      let target = device.CreateTargetForHwnd(hwnd, !cfg!(feature = "composition-scene"))?;
      let root = device.CreateVisual()?;
      let clip = device.CreateRectangleClip()?;
      root.SetClip(&clip)?;
      root.SetBorderMode(DCOMPOSITION_BORDER_MODE_SOFT)?;
      let pages = device.CreateVisual()?;
      let shell = device.CreateVisual()?;
      root.AddVisual(&pages, false, None)?;
      let backdrop = if let Some(surface) = backdrop {
        let visual = device.CreateVisual()?;
        let scale = device.CreateScaleTransform()?;
        visual.SetContent(&surface)?;
        visual.SetTransform(&scale)?;
        root.AddVisual(&visual, false, &pages)?;
        Some((visual, scale))
      } else {
        None
      };
      // With a null reference, AddVisual(TRUE) inserts at the back. Use an
      // explicit sibling so the foreground shell always stays above pages.
      root.AddVisual(&shell, true, &pages)?;
      target.SetRoot(&root)?;
      Rc::new(Self {
        hwnd,
        device,
        _target: target,
        _root: root,
        clip,
        pages,
        shell,
        backdrop,
        backdrop_size: Cell::new((0, 0, 0)),
        states: RefCell::new(Vec::new()),
        hover: RefCell::new(Weak::new()),
        captured: RefCell::new(Weak::new()),
        batch_depth: Cell::new(0),
        clip_dirty: Cell::new(true),
      })
    };
    scene.refresh_clip()?;
    if scene.backdrop.is_some() {
      unsafe { SetWindowSubclass(hwnd, Some(scene_proc), SCENE_SUBCLASS, 0).ok()? };
      WINDOW_SCENES.with(|scenes| {
        scenes.borrow_mut().insert(hwnd.0 as isize, scene.clone());
      });
    }
    SCENES.with(|scenes| {
      scenes
        .borrow_mut()
        .insert(hwnd.0 as isize, Rc::downgrade(&scene));
    });
    Ok(scene)
  }

  fn live(&self) -> Vec<Rc<State>> {
    let mut states = self.states.borrow_mut();
    states.retain(|state| state.strong_count() > 0);
    states.iter().filter_map(Weak::upgrade).collect()
  }

  pub fn attach(&self, state: &Rc<State>) -> Result<()> {
    unsafe {
      (if state.is_main {
        &self.shell
      } else {
        &self.pages
      })
      .AddVisual(&state.layer, false, None)?;
    }
    self.states.borrow_mut().push(Rc::downgrade(state));
    Ok(())
  }

  pub fn detach(&self, state: &State) {
    let removed = {
      let mut states = self.states.borrow_mut();
      let before = states.len();
      states.retain(|entry| entry.as_ptr() != state as *const State);
      states.len() != before
    };
    if !removed {
      return;
    }
    unsafe {
      let _ = (if state.is_main {
        &self.shell
      } else {
        &self.pages
      })
      .RemoveVisual(&state.layer);
    }
    let _ = self.commit();
  }

  pub fn main(&self) -> Option<Rc<State>> {
    self
      .live()
      .into_iter()
      .find(|state| state.is_main && state.visible.get())
  }

  pub fn hit(&self, point: PhysicalPosition<i32>) -> Option<Rc<State>> {
    if let Some(target) = self
      .captured
      .borrow()
      .upgrade()
      .filter(|state| state.visible.get())
    {
      return Some(target);
    }
    self
      .live()
      .into_iter()
      .rev()
      .find(|state| !state.is_main && state.hit(point))
      .or_else(|| self.main())
  }

  pub fn refresh_clip(&self) -> Result<()> {
    let mut rect = RECT::default();
    unsafe {
      GetClientRect(self.hwnd, &mut rect)?;
    }
    let size = PhysicalSize::new(rect.right as f32, rect.bottom as f32);
    if let Some((visual, scale)) = &self.backdrop {
      let dpi = unsafe { util::hwnd_dpi(self.hwnd) };
      let geometry = (rect.right as u32, rect.bottom as u32, dpi);
      if self.backdrop_size.get() != geometry && rect.right > 0 && rect.bottom > 0 {
        // Keep the shell's 10px rounded edge and transparent frame untouched.
        // Stay just inside its 6px workspace padding, with a pixel of overlap
        // for fractional DPI. Only inset the backdrop, never the page visuals.
        let inset = (6.0 * util::dpi_to_scale_factor(dpi)).floor() as f32 - 1.0;
        let inset = inset.max(0.0).min(size.width.min(size.height) / 2.0);
        unsafe {
          visual.SetOffsetX2(inset)?;
          visual.SetOffsetY2(inset)?;
          scale.SetScaleX2(size.width - 2.0 * inset)?;
          scale.SetScaleY2(size.height - 2.0 * inset)?;
        }
        self.backdrop_size.set(geometry);
      }
    }
    // Full-bleed search pages share the final bottom silhouette with the shell.
    // A fixed header stays inside the same root without a second React runtime.
    let candidate = self.live().into_iter().rev().find_map(|state| {
      let layout = state.layout.get()?;
      (state.visible.get()
        && state.interactive.get()
        && !layout.viewport_react_frame
        && layout.covers_window_bottom(size))
      .then_some(layout)
    });
    let [br, bl] = candidate.map_or([PhysicalPosition::new(0.0, 0.0); 2], |layout| {
      let radii = layout.corner_radii();
      [radii[2], radii[3]]
    });
    unsafe {
      self.clip.SetLeft2(0.0)?;
      self.clip.SetTop2(0.0)?;
      self.clip.SetRight2(size.width)?;
      self.clip.SetBottom2(size.height)?;
      self.clip.SetBottomRightRadiusX2(br.x)?;
      self.clip.SetBottomRightRadiusY2(br.y)?;
      self.clip.SetBottomLeftRadiusX2(bl.x)?;
      self.clip.SetBottomLeftRadiusY2(bl.y)?;
    }
    for state in self.live() {
      if let Some(layout) = state.layout.get() {
        // A transparent React layout paints the frame above a rectangular page.
        // Do not antialias the same silhouette independently on both layers.
        let [tl, tr, mut br, mut bl] = layout.visual_corner_radii();
        if candidate.is_some() && layout.covers_window_bottom(size) {
          br = PhysicalPosition::new(0.0, 0.0);
          bl = br;
        }
        unsafe {
          state.viewport_clip.SetTopLeftRadiusX2(tl.x)?;
          state.viewport_clip.SetTopLeftRadiusY2(tl.y)?;
          state.viewport_clip.SetTopRightRadiusX2(tr.x)?;
          state.viewport_clip.SetTopRightRadiusY2(tr.y)?;
          state.viewport_clip.SetBottomRightRadiusX2(br.x)?;
          state.viewport_clip.SetBottomRightRadiusY2(br.y)?;
          state.viewport_clip.SetBottomLeftRadiusX2(bl.x)?;
          state.viewport_clip.SetBottomLeftRadiusY2(bl.y)?;
        }
      }
    }
    Ok(())
  }

  pub fn commit(&self) -> Result<()> {
    self.invalidate_clip();
    self.commit_pending()
  }

  pub fn invalidate_clip(&self) {
    self.clip_dirty.set(true);
  }

  fn commit_pending(&self) -> Result<()> {
    if self.batch_depth.get() == 0 {
      if self.clip_dirty.get() {
        self.refresh_clip()?;
        self.clip_dirty.set(false);
      }
      unsafe {
        self.device.Commit()?;
      }
    }
    Ok(())
  }

  pub fn begin(&self) {
    self.batch_depth.set(self.batch_depth.get() + 1);
  }
  pub fn end(&self) -> Result<()> {
    self
      .batch_depth
      .set(self.batch_depth.get().saturating_sub(1));
    self.commit_pending()
  }
}

impl Drop for Scene {
  fn drop(&mut self) {
    let _ = SCENES.try_with(|scenes| {
      let mut scenes = scenes.borrow_mut();
      if scenes
        .get(&(self.hwnd.0 as isize))
        .is_some_and(|entry| std::ptr::eq(entry.as_ptr(), self))
      {
        scenes.remove(&(self.hwnd.0 as isize));
      }
    });
  }
}
