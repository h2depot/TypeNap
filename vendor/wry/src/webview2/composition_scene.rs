//! One device/target per application window. Controllers contribute visuals;
//! their HWNDs remain input/focus hosts and never own independent render targets.
use super::composition::State;
use super::*;
use std::{
  cell::{Cell, RefCell},
  collections::HashMap,
  rc::{Rc, Weak},
};
use windows::Win32::Graphics::DirectComposition::*;

thread_local! {
  static SCENES: RefCell<HashMap<isize, Weak<Scene>>> = RefCell::new(HashMap::new());
}

pub(super) struct Scene {
  pub hwnd: HWND,
  pub device: IDCompositionDevice,
  _target: IDCompositionTarget,
  _root: IDCompositionVisual,
  clip: IDCompositionRectangleClip,
  pages: IDCompositionVisual,
  shell: IDCompositionVisual,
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
      let device: IDCompositionDevice = DCompositionCreateDevice2(None)?;
      // The standard shell WebView is a child HWND above the page visuals.
      let target = device.CreateTargetForHwnd(hwnd, !cfg!(feature = "composition-scene"))?;
      let root = device.CreateVisual()?;
      let clip = device.CreateRectangleClip()?;
      root.SetClip(&clip)?;
      root.SetBorderMode(DCOMPOSITION_BORDER_MODE_SOFT)?;
      let pages = device.CreateVisual()?;
      let shell = device.CreateVisual()?;
      root.AddVisual(&pages, false, None)?;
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
        states: RefCell::new(Vec::new()),
        hover: RefCell::new(Weak::new()),
        captured: RefCell::new(Weak::new()),
        batch_depth: Cell::new(0),
        clip_dirty: Cell::new(true),
      })
    };
    scene.refresh_clip()?;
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
