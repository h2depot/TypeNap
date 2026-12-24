// Copyright 2020-2023 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

use dpi::{PhysicalPosition, PhysicalSize};

/// Foreground UI regions in host-local physical pixels. They affect input,
/// never the page's visual clip: the transparent React layer draws above it.
#[derive(Clone, Debug)]
pub struct CompositionOverlay {
  pub origin: PhysicalPosition<f32>,
  pub size: PhysicalSize<f32>,
  pub radius: PhysicalPosition<f32>,
  pub points: Vec<PhysicalPosition<f32>>,
}

impl CompositionOverlay {
  pub fn contains(&self, x: f32, y: f32) -> bool {
    let (dx, dy) = (x - self.origin.x, y - self.origin.y);
    if dx < 0.0 || dy < 0.0 || dx >= self.size.width || dy >= self.size.height {
      return false;
    }
    if !self.points.is_empty() {
      let mut prev = self.points.last().unwrap();
      let mut inside = false;
      for next in &self.points {
        if (next.y > y) != (prev.y > y)
          && x < next.x + (y - next.y) * (prev.x - next.x) / (prev.y - next.y)
        {
          inside = !inside;
        }
        prev = next;
      }
      return inside;
    }
    let rx = self.radius.x.min(self.size.width / 2.0);
    let ry = self.radius.y.min(self.size.height / 2.0);
    if rx == 0.0 || ry == 0.0 {
      return true;
    }
    let cx = dx.clamp(rx, self.size.width - rx);
    let cy = dy.clamp(ry, self.size.height - ry);
    ((dx - cx) / rx).powi(2) + ((dy - cy) / ry).powi(2) <= 1.0
  }
}

/// Geometry for a composition-hosted child. All coordinates are physical pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CompositionLayout {
  /// Fixed host origin in its parent HWND's client area.
  pub host_origin: PhysicalPosition<i32>,
  /// Fixed host extent; this does not change while swiping.
  pub host_size: PhysicalSize<u32>,
  /// WebView layout origin relative to the host, retaining subpixel precision.
  pub content_offset: PhysicalPosition<f32>,
  /// WebView extent, independent of how much is currently visible.
  pub content_size: PhysicalSize<u32>,
  /// Additional visual displacement for zooming, independent of layout.
  pub zoom_offset: PhysicalPosition<f32>,
  /// Visual scale about the WebView origin, independent of its layout size.
  pub content_scale: f32,
  /// Viewport clip origin relative to the fixed host.
  pub clip_origin: PhysicalPosition<f32>,
  /// Viewport clip extent; zero in either axis hides the content.
  pub clip_size: PhysicalSize<f32>,
  /// The full stationary CSS padding box, independent of the browser toolbar
  /// and rectangular screen clip. It can extend above or outside the host.
  pub viewport_origin: PhysicalPosition<f32>,
  pub viewport_size: PhysicalSize<f32>,
  /// Elliptical inner radii, clockwise from top left.
  pub viewport_radii: [PhysicalPosition<f32>; 4],
  /// The foreground React frame owns the visible corners, independently of input.
  pub viewport_react_frame: bool,
}

impl CompositionLayout {
  pub(super) fn visual_origin(&self) -> PhysicalPosition<f32> {
    PhysicalPosition::new(
      self.content_offset.x + self.zoom_offset.x,
      self.content_offset.y + self.zoom_offset.y,
    )
  }

  /// React's stationary frame is the sole antialiased corner boundary when set.
  /// Keep corner_radii() unchanged so the input route still excludes corners.
  pub fn visual_corner_radii(&self) -> [PhysicalPosition<f32>; 4] {
    if self.viewport_react_frame {
      [PhysicalPosition::new(0.0, 0.0); 4]
    } else {
      self.corner_radii()
    }
  }

  pub fn covers_window_bottom(&self, size: PhysicalSize<f32>) -> bool {
    let left = self.host_origin.x as f32 + self.viewport_origin.x;
    let bottom = self.host_origin.y as f32 + self.viewport_origin.y + self.viewport_size.height;
    left.abs() < 0.01
      && (left + self.viewport_size.width - size.width).abs() < 0.01
      && (bottom - size.height).abs() < 0.01
  }
  pub(super) fn valid(&self) -> bool {
    let origin = self.visual_origin();
    let values = [
      self.content_offset.x,
      self.content_offset.y,
      origin.x,
      origin.y,
      self.clip_origin.x,
      self.clip_origin.y,
      self.clip_size.width,
      self.clip_size.height,
      self.viewport_origin.x,
      self.viewport_origin.y,
      self.viewport_size.width,
      self.viewport_size.height,
      self.viewport_origin.x + self.viewport_size.width,
      self.viewport_origin.y + self.viewport_size.height,
      origin.x + self.content_size.width as f32 * self.content_scale,
      origin.y + self.content_size.height as f32 * self.content_scale,
      self.clip_origin.x + self.clip_size.width,
      self.clip_origin.y + self.clip_size.height,
    ];
    values
      .iter()
      .all(|v| v.is_finite() && v.abs() < i32::MAX as f32)
      && (1.0..=3.0).contains(&self.content_scale)
      && self.host_size.width > 0
      && self.host_size.height > 0
      && self.content_size.width > 0
      && self.content_size.height > 0
      && self.host_size.width < i32::MAX as u32
      && self.host_size.height < i32::MAX as u32
      && self.content_size.width < i32::MAX as u32
      && self.content_size.height < i32::MAX as u32
      && self.clip_size.width >= 0.0
      && self.clip_size.height >= 0.0
      && self.viewport_size.width >= 0.0
      && self.viewport_size.height >= 0.0
      && self.viewport_radii.iter().all(|r| {
        r.x.is_finite()
          && r.y.is_finite()
          && r.x >= 0.0
          && r.y >= 0.0
          && r.x < i32::MAX as f32
          && r.y < i32::MAX as f32
      })
  }

  /// CSS scales all corner radii together when adjacent arcs would overlap.
  pub fn corner_radii(&self) -> [PhysicalPosition<f32>; 4] {
    let [tl, tr, br, bl] = self.viewport_radii;
    let ratio = |size: f32, sum: f32| if sum > 0.0 { size / sum } else { 1.0 };
    let factor = 1.0_f32
      .min(ratio(self.viewport_size.width, tl.x + tr.x))
      .min(ratio(self.viewport_size.width, bl.x + br.x))
      .min(ratio(self.viewport_size.height, tl.y + bl.y))
      .min(ratio(self.viewport_size.height, tr.y + br.y));
    self
      .viewport_radii
      .map(|r| PhysicalPosition::new(r.x * factor, r.y * factor))
  }

  /// Pixel-aligned covering rectangle for the outer, aliased visual clip.
  /// The inner soft viewport clip still defines the exact CSS silhouette.
  /// Keep empty axes empty rather than turning a fractional origin into a pixel.
  pub fn raster_clip_bounds(&self) -> [f32; 4] {
    let left = self.clip_origin.x.floor();
    let top = self.clip_origin.y.floor();
    let right = if self.clip_size.width == 0.0 {
      left
    } else {
      (self.clip_origin.x + self.clip_size.width).ceil()
    };
    let bottom = if self.clip_size.height == 0.0 {
      top
    } else {
      (self.clip_origin.y + self.clip_size.height).ceil()
    };
    [left, top, right, bottom]
  }

  /// Whether a host-client point belongs to the visible WebView, excluding its
  /// right/bottom edges. Parent DOM receives input outside this intersection.
  pub fn contains_host_point(&self, point: PhysicalPosition<i32>) -> bool {
    let origin = self.visual_origin();
    let x = point.x as f32;
    let y = point.y as f32;
    x >= 0.0
      && y >= 0.0
      && x < self.host_size.width as f32
      && y < self.host_size.height as f32
      && x >= self.clip_origin.x
      && y >= self.clip_origin.y
      && x < self.clip_origin.x + self.clip_size.width
      && y < self.clip_origin.y + self.clip_size.height
      && x >= origin.x
      && y >= origin.y
      && x < origin.x + self.content_size.width as f32 * self.content_scale
      && y < origin.y + self.content_size.height as f32 * self.content_scale
      && self.contains_viewport(x, y)
  }

  fn contains_viewport(&self, x: f32, y: f32) -> bool {
    let left = self.viewport_origin.x;
    let top = self.viewport_origin.y;
    let right = left + self.viewport_size.width;
    let bottom = top + self.viewport_size.height;
    if x < left || y < top || x >= right || y >= bottom {
      return false;
    }
    for (i, r) in self.corner_radii().iter().enumerate() {
      if r.x == 0.0 || r.y == 0.0 {
        continue;
      }
      let is_left = i == 0 || i == 3;
      let is_top = i < 2;
      let cx = if is_left { left + r.x } else { right - r.x };
      let cy = if is_top { top + r.y } else { bottom - r.y };
      if (if is_left { x < cx } else { x > cx }) && (if is_top { y < cy } else { y > cy }) {
        return ((x - cx) / r.x).powi(2) + ((y - cy) / r.y).powi(2) <= 1.0;
      }
    }
    true
  }

  /// Convert host-client input into WebView-client coordinates. Also works
  /// outside the visible intersection during a captured mouse drag.
  pub fn webview_point(&self, point: PhysicalPosition<i32>) -> PhysicalPosition<i32> {
    let origin = self.visual_origin();
    PhysicalPosition::new(
      ((point.x as f32 - origin.x) / self.content_scale).round() as i32,
      ((point.y as f32 - origin.y) / self.content_scale).round() as i32,
    )
  }

  /// Convert a WebView-client physical point into fixed host-client coordinates.
  pub fn host_point(&self, point: PhysicalPosition<i32>) -> PhysicalPosition<i32> {
    let origin = self.visual_origin();
    PhysicalPosition::new(
      (point.x as f32 * self.content_scale + origin.x).round() as i32,
      (point.y as f32 * self.content_scale + origin.y).round() as i32,
    )
  }
}
