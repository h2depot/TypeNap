// Copyright 2020-2023 Tauri Programme within The Commons Conservancy
// SPDX-License-Identifier: Apache-2.0
// SPDX-License-Identifier: MIT

use dpi::{PhysicalPosition, PhysicalSize};

/// Geometry for a composition-hosted child. All coordinates are physical pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CompositionLayout {
  /// Fixed host origin in its parent HWND's client area.
  pub host_origin: PhysicalPosition<i32>,
  /// Fixed host extent; this does not change while swiping.
  pub host_size: PhysicalSize<u32>,
  /// WebView visual translation relative to the host, retaining subpixel precision.
  pub content_offset: PhysicalPosition<f32>,
  /// WebView extent, independent of how much is currently visible.
  pub content_size: PhysicalSize<u32>,
  /// Viewport clip origin relative to the fixed host.
  pub clip_origin: PhysicalPosition<f32>,
  /// Viewport clip extent; zero in either axis hides the content.
  pub clip_size: PhysicalSize<f32>,
}

impl CompositionLayout {
  pub(super) fn valid(&self) -> bool {
    let values = [
      self.content_offset.x,
      self.content_offset.y,
      self.clip_origin.x,
      self.clip_origin.y,
      self.clip_size.width,
      self.clip_size.height,
      self.content_offset.x + self.content_size.width as f32,
      self.content_offset.y + self.content_size.height as f32,
      self.clip_origin.x + self.clip_size.width,
      self.clip_origin.y + self.clip_size.height,
    ];
    values
      .iter()
      .all(|v| v.is_finite() && v.abs() < i32::MAX as f32)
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
  }

  /// Whether a host-client point belongs to the visible WebView, excluding its
  /// right/bottom edges. Parent DOM receives input outside this intersection.
  pub fn contains_host_point(&self, point: PhysicalPosition<i32>) -> bool {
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
      && x >= self.content_offset.x
      && y >= self.content_offset.y
      && x < self.content_offset.x + self.content_size.width as f32
      && y < self.content_offset.y + self.content_size.height as f32
  }

  /// Convert host-client input into WebView-client coordinates. Also works
  /// outside the visible intersection during a captured mouse drag.
  pub fn webview_point(&self, point: PhysicalPosition<i32>) -> PhysicalPosition<i32> {
    PhysicalPosition::new(
      (point.x as f32 - self.content_offset.x).round() as i32,
      (point.y as f32 - self.content_offset.y).round() as i32,
    )
  }

  /// Convert a WebView-client physical point into fixed host-client coordinates.
  pub fn host_point(&self, point: PhysicalPosition<i32>) -> PhysicalPosition<i32> {
    PhysicalPosition::new(
      (point.x as f32 + self.content_offset.x).round() as i32,
      (point.y as f32 + self.content_offset.y).round() as i32,
    )
  }
}
