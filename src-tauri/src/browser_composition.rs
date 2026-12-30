use super::{BrowserOverlay, BrowserRect, BrowserViewport};
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller;
use windows::Win32::{
    Foundation::{HWND, POINT},
    Graphics::Gdi::{
        CombineRgn, CreateEllipticRgn, CreatePolygonRgn, CreateRectRgn, CreateRoundRectRgn,
        DeleteObject, EqualRgn, GetWindowRgn, SetWindowRgn, ALTERNATE, ERROR, HRGN, RGN_DIFF,
    },
};
use wry::{
    dpi::{PhysicalPosition, PhysicalSize},
    CompositionLayout, CompositionOverlay,
};

struct Region(HRGN);

impl Region {
    fn new(handle: HRGN) -> Result<Self, String> {
        if handle.0.is_null() {
            return Err("Cannot allocate browser input region".into());
        }
        Ok(Self(handle))
    }
}

impl Drop for Region {
    fn drop(&mut self) {
        unsafe {
            let _ = DeleteObject(self.0.into());
        }
    }
}

fn overlay_region(overlay: &CompositionOverlay) -> Result<Region, String> {
    let left = overlay.origin.x.ceil() as i32;
    let top = overlay.origin.y.ceil() as i32;
    let right = (overlay.origin.x + overlay.size.width).ceil() as i32;
    let bottom = (overlay.origin.y + overlay.size.height).ceil() as i32;
    let arc_width = (overlay.radius.x * 2.0).min(overlay.size.width).round() as i32;
    let arc_height = (overlay.radius.y * 2.0).min(overlay.size.height).round() as i32;
    let handle = unsafe {
        if left >= right || top >= bottom {
            CreateRectRgn(0, 0, 0, 0)
        } else if !overlay.points.is_empty() {
            let points: Vec<_> = overlay
                .points
                .iter()
                .map(|point| POINT {
                    x: point.x.round() as i32,
                    y: point.y.round() as i32,
                })
                .collect();
            CreatePolygonRgn(&points, ALTERNATE)
        } else if arc_width <= 0 || arc_height <= 0 {
            CreateRectRgn(left, top, right, bottom)
        } else if arc_width >= right - left && arc_height >= bottom - top {
            CreateEllipticRgn(left, top, right, bottom)
        } else {
            // GDI's rounded rectangle leaves out the last row and column.
            CreateRoundRectRgn(left, top, right + 1, bottom + 1, arc_width, arc_height)
        }
    };
    Region::new(handle)
}

fn update_input_region(
    hwnd: HWND,
    host_size: PhysicalSize<u32>,
    overlays: &[CompositionOverlay],
) -> Result<(), String> {
    // The page visual is attached to the top-level window. Its child HWND
    // only needs to receive input where the shell has no foreground UI.
    let previous = Region::new(unsafe { CreateRectRgn(0, 0, 0, 0) })?;
    let has_region = unsafe { GetWindowRgn(hwnd, previous.0).0 != ERROR };
    if overlays.is_empty() {
        if has_region && unsafe { SetWindowRgn(hwnd, None, false) } == 0 {
            return Err("Cannot clear browser input region".into());
        }
        return Ok(());
    }

    let region = Region::new(unsafe {
        CreateRectRgn(0, 0, host_size.width as i32, host_size.height as i32)
    })?;
    for overlay in overlays {
        let hole = overlay_region(overlay)?;
        let result = unsafe { CombineRgn(Some(region.0), Some(region.0), Some(hole.0), RGN_DIFF) };
        if result.0 == ERROR {
            return Err("Cannot subtract browser overlay from input region".into());
        }
    }
    if has_region && unsafe { EqualRgn(previous.0, region.0).as_bool() } {
        return Ok(());
    }
    if unsafe { SetWindowRgn(hwnd, Some(region.0), false) } == 0 {
        return Err("Cannot apply browser input region".into());
    }
    // Windows owns the handle after SetWindowRgn succeeds.
    std::mem::forget(region);
    Ok(())
}

fn composition_layout(
    bounds: &BrowserRect,
    host: &BrowserRect,
    clip: &BrowserRect,
    viewport: Option<&BrowserViewport>,
    scale: f64,
) -> CompositionLayout {
    // The HWND must cover the entire fractional CSS box. Only the visual clips
    // define its visible edge; retain fractional CSS edges and content offsets.
    let origin_x = (host.x * scale).floor();
    let origin_y = (host.y * scale).floor();
    let relative = |x: f64, y: f64| {
        PhysicalPosition::new(
            ((host.x + x) * scale - origin_x) as f32,
            ((host.y + y) * scale - origin_y) as f32,
        )
    };
    let viewport_rect = viewport.map_or(clip, |v| &v.rect);
    CompositionLayout {
        host_origin: PhysicalPosition::new(origin_x as i32, origin_y as i32),
        host_size: PhysicalSize::new(
            (((host.x + host.width) * scale).ceil() - origin_x).max(1.0) as u32,
            (((host.y + host.height) * scale).ceil() - origin_y).max(1.0) as u32,
        ),
        content_offset: PhysicalPosition::new(
            (bounds.x * scale - origin_x) as f32,
            (bounds.y * scale - origin_y) as f32,
        ),
        content_size: PhysicalSize::new(
            (bounds.width * scale).ceil().max(1.0) as u32,
            (bounds.height * scale).ceil().max(1.0) as u32,
        ),
        zoom_offset: PhysicalPosition::new(0.0, 0.0),
        content_scale: 1.0,
        clip_origin: relative(clip.x, clip.y),
        clip_size: PhysicalSize::new((clip.width * scale) as f32, (clip.height * scale) as f32),
        viewport_origin: relative(viewport_rect.x, viewport_rect.y),
        viewport_size: PhysicalSize::new(
            (viewport_rect.width * scale) as f32,
            (viewport_rect.height * scale) as f32,
        ),
        viewport_radii: std::array::from_fn(|i| {
            viewport.map_or(PhysicalPosition::new(0.0, 0.0), |v| {
                PhysicalPosition::new((v.radii[i].x * scale) as f32, (v.radii[i].y * scale) as f32)
            })
        }),
        viewport_react_frame: viewport.is_some_and(|v| v.react_frame),
    }
}

pub(super) fn apply(
    controller: &ICoreWebView2Controller,
    bounds: &BrowserRect,
    host: &BrowserRect,
    clip: &BrowserRect,
    viewport: Option<&BrowserViewport>,
    overlays: &[BrowserOverlay],
    scale: f64,
    zoom_offset: PhysicalPosition<f32>,
    content_scale: f32,
    interactive: bool,
    commit: bool,
) -> Result<(), String> {
    let mut layout = composition_layout(bounds, host, clip, viewport, scale);
    layout.zoom_offset = zoom_offset;
    layout.content_scale = content_scale;
    let dx = host.x * scale - layout.host_origin.x as f64;
    let dy = host.y * scale - layout.host_origin.y as f64;
    let overlays: Vec<_> = overlays
        .iter()
        .map(|overlay| CompositionOverlay {
            origin: PhysicalPosition::new(
                (overlay.rect.x * scale + dx) as f32,
                (overlay.rect.y * scale + dy) as f32,
            ),
            size: PhysicalSize::new(
                (overlay.rect.width * scale) as f32,
                (overlay.rect.height * scale) as f32,
            ),
            radius: overlay
                .round_radius
                .as_ref()
                .map_or(PhysicalPosition::new(0.0, 0.0), |r| {
                    PhysicalPosition::new((r.x * scale) as f32, (r.y * scale) as f32)
                }),
            points: overlay
                .points
                .iter()
                .map(|p| {
                    PhysicalPosition::new((p.x * scale + dx) as f32, (p.y * scale + dy) as f32)
                })
                .collect(),
        })
        .collect();
    wry::set_composition_layout(controller, layout).map_err(|e| e.to_string())?;
    let mut hwnd = HWND::default();
    unsafe { controller.ParentWindow(&mut hwnd) }.map_err(|e| e.to_string())?;
    update_input_region(hwnd, layout.host_size, &overlays)?;
    wry::set_composition_overlays(controller, overlays, interactive).map_err(|e| e.to_string())?;
    if commit {
        wry::commit_composition_scene(controller).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::{
        core::w,
        Win32::{
            Graphics::Gdi::PtInRegion,
            UI::WindowsAndMessaging::{CreateWindowExW, DestroyWindow, WINDOW_EX_STYLE, WS_POPUP},
        },
    };

    fn layout() -> CompositionLayout {
        CompositionLayout {
            host_origin: PhysicalPosition::new(40, 60),
            host_size: PhysicalSize::new(1000, 600),
            content_offset: PhysicalPosition::new(-250.5, 0.0),
            content_size: PhysicalSize::new(1000, 600),
            zoom_offset: PhysicalPosition::new(0.0, 0.0),
            content_scale: 1.0,
            clip_origin: PhysicalPosition::new(0.0, 0.0),
            clip_size: PhysicalSize::new(1000.0, 600.0),
            viewport_origin: PhysicalPosition::new(0.0, 0.0),
            viewport_size: PhysicalSize::new(1000.0, 600.0),
            viewport_radii: [PhysicalPosition::new(0.0, 0.0); 4],
            viewport_react_frame: false,
        }
    }

    #[test]
    fn react_frame_owns_visual_corners_without_squaring_the_input_shape() {
        let mut geometry = layout();
        geometry.content_offset.x = 0.0;
        geometry.viewport_radii[2..].fill(PhysicalPosition::new(7.0, 7.0));
        geometry.viewport_react_frame = true;
        assert_eq!(
            geometry.visual_corner_radii(),
            [PhysicalPosition::new(0.0, 0.0); 4]
        );
        assert!(!geometry.contains_host_point(PhysicalPosition::new(0, 599)));
        assert!(geometry.contains_host_point(PhysicalPosition::new(8, 599)));
        geometry.viewport_react_frame = false;
        assert_eq!(geometry.visual_corner_radii()[2].x, 7.0);
    }

    #[test]
    fn fixed_host_routes_only_the_visible_content_intersection() {
        let mut geometry = layout();
        assert!(geometry.contains_host_point(PhysicalPosition::new(0, 0)));
        assert!(geometry.contains_host_point(PhysicalPosition::new(749, 599)));
        assert!(!geometry.contains_host_point(PhysicalPosition::new(750, 100)));
        assert!(!geometry.contains_host_point(PhysicalPosition::new(100, 600)));
        geometry.content_offset.x = -1000.0;
        assert!(!geometry.contains_host_point(PhysicalPosition::new(0, 100)));
        geometry.content_offset.x = 100.0;
        assert!(!geometry.contains_host_point(PhysicalPosition::new(99, 100)));
        assert!(geometry.contains_host_point(PhysicalPosition::new(100, 100)));
    }

    #[test]
    fn viewport_clipping_and_empty_clips_also_limit_input() {
        let mut geometry = layout();
        geometry.clip_origin.y = 40.0;
        geometry.clip_size.height = 300.0;
        assert!(!geometry.contains_host_point(PhysicalPosition::new(10, 39)));
        assert!(geometry.contains_host_point(PhysicalPosition::new(10, 40)));
        assert!(!geometry.contains_host_point(PhysicalPosition::new(10, 340)));
        geometry.clip_size.width = 0.0;
        assert!(!geometry.contains_host_point(PhysicalPosition::new(10, 40)));
    }

    #[test]
    fn captured_input_is_translated_even_outside_the_visible_webview() {
        let geometry = layout();
        assert_eq!(
            geometry.webview_point(PhysicalPosition::new(100, 60)),
            PhysicalPosition::new(351, 60)
        );
        assert_eq!(
            geometry.webview_point(PhysicalPosition::new(-400, 60)),
            PhysicalPosition::new(-150, 60)
        );
    }

    #[test]
    fn menu_anchor_uses_the_visual_translation_inside_the_fixed_host() {
        let mut geometry = layout();
        geometry.content_offset = PhysicalPosition::new(-250.0, 20.0);
        let anchor = PhysicalPosition::new(600, 80);
        let host_point = geometry.host_point(anchor);
        assert_eq!(host_point, PhysicalPosition::new(350, 100));
        assert_eq!(geometry.webview_point(host_point), anchor);
    }

    #[test]
    fn zoomed_input_and_menu_anchors_follow_the_visual_inside_the_same_clip() {
        let mut geometry = layout();
        geometry.content_offset = PhysicalPosition::new(-25.0, 20.0);
        geometry.zoom_offset = PhysicalPosition::new(-400.0, -50.0);
        geometry.content_scale = 2.0;
        let page_point = PhysicalPosition::new(710, 290);
        let host_point = PhysicalPosition::new(995, 550);
        assert!(geometry.contains_host_point(host_point));
        assert!(!geometry.contains_host_point(PhysicalPosition::new(1000, 550)));
        assert_eq!(geometry.webview_point(host_point), page_point);
        assert_eq!(geometry.host_point(page_point), host_point);
    }

    #[test]
    fn only_bottom_corners_are_cut_at_each_display_scale() {
        let bounds = BrowserRect {
            x: 40.0,
            y: 60.0,
            width: 100.0,
            height: 80.0,
        };
        let clip = BrowserRect {
            x: 0.0,
            y: 0.0,
            width: 100.0,
            height: 80.0,
        };
        for scale in [1.0, 1.25, 1.5, 2.0] {
            let viewport = BrowserViewport {
                react_frame: false,
                rect: BrowserRect {
                    x: 0.0,
                    y: 0.0,
                    width: 100.0,
                    height: 80.0,
                },
                radii: [
                    super::super::BrowserPoint { x: 0.0, y: 0.0 },
                    super::super::BrowserPoint { x: 0.0, y: 0.0 },
                    super::super::BrowserPoint { x: 7.0, y: 7.0 },
                    super::super::BrowserPoint { x: 7.0, y: 7.0 },
                ],
            };
            let geometry = composition_layout(&bounds, &bounds, &clip, Some(&viewport), scale);
            let width = geometry.host_size.width as i32;
            let height = geometry.host_size.height as i32;
            let radius = geometry.corner_radii()[2].x.ceil() as i32;
            assert_eq!(geometry.corner_radii()[2].x, (7.0 * scale) as f32);
            for x in [0, width - 1] {
                assert!(geometry.contains_host_point(PhysicalPosition::new(x, 0)));
                assert!(!geometry.contains_host_point(PhysicalPosition::new(x, height - 1)));
            }
            assert!(geometry.contains_host_point(PhysicalPosition::new(0, height - radius)));
            assert!(geometry.contains_host_point(PhysicalPosition::new(radius, height - 1)));
            assert!(geometry.contains_host_point(PhysicalPosition::new(width - radius, height - 1)));
            assert!(geometry.contains_host_point(PhysicalPosition::new(width / 2, height - 1)));
        }
    }

    #[test]
    fn rounded_viewport_stays_fixed_with_content_offsets_and_recomputes_on_resize() {
        let mut geometry = layout();
        geometry.viewport_radii[2..].fill(PhysicalPosition::new(7.0, 7.0));
        for offset in [-250.5, 0.0, 250.5] {
            geometry.content_offset.x = offset;
            assert!(!geometry.contains_host_point(PhysicalPosition::new(0, 599)));
            assert!(!geometry.contains_host_point(PhysicalPosition::new(999, 599)));
            assert!(geometry.contains_host_point(PhysicalPosition::new(500, 599)));
        }
        geometry.content_offset.x = 0.0;
        geometry.host_size = PhysicalSize::new(800, 400);
        geometry.clip_size = PhysicalSize::new(800.0, 400.0);
        geometry.viewport_size = geometry.clip_size;
        assert!(!geometry.contains_host_point(PhysicalPosition::new(799, 399)));
        assert!(geometry.contains_host_point(PhysicalPosition::new(799, 300)));
        assert!(geometry.contains_host_point(PhysicalPosition::new(792, 399)));
    }

    #[test]
    fn rounded_clip_handles_offsets_empty_and_tiny_viewports() {
        let mut geometry = layout();
        geometry.content_offset.x = 0.0;
        geometry.clip_origin = PhysicalPosition::new(10.0, 20.0);
        geometry.clip_size = PhysicalSize::new(100.0, 80.0);
        geometry.viewport_origin = geometry.clip_origin;
        geometry.viewport_size = geometry.clip_size;
        geometry.viewport_radii[2..].fill(PhysicalPosition::new(7.0, 7.0));
        assert!(geometry.contains_host_point(PhysicalPosition::new(10, 20)));
        assert!(!geometry.contains_host_point(PhysicalPosition::new(10, 99)));
        assert!(!geometry.contains_host_point(PhysicalPosition::new(109, 99)));
        assert!(geometry.contains_host_point(PhysicalPosition::new(18, 99)));
        geometry.clip_size = PhysicalSize::new(4.0, 1.0);
        geometry.viewport_size = geometry.clip_size;
        assert_eq!(geometry.corner_radii()[2].x, 1.0);
        assert!(geometry.contains_host_point(PhysicalPosition::new(10, 20)));
        geometry.clip_size.width = 0.0;
        geometry.viewport_size = geometry.clip_size;
        assert_eq!(geometry.corner_radii()[2].x, 0.0);
        assert!(!geometry.contains_host_point(PhysicalPosition::new(10, 20)));
    }

    #[test]
    fn fractional_css_edges_are_not_rounded_with_the_host_window() {
        let bounds = BrowserRect {
            x: 3.2,
            y: 90.2,
            width: 1000.4,
            height: 700.4,
        };
        let clip = BrowserRect {
            x: 0.0,
            y: 0.0,
            width: bounds.width,
            height: bounds.height,
        };
        for scale in [1.0, 1.25, 1.5, 2.0, 1.875] {
            let geometry = composition_layout(&bounds, &bounds, &clip, None, scale);
            let left = geometry.host_origin.x as f64 + geometry.clip_origin.x as f64;
            let right = left + geometry.clip_size.width as f64;
            assert!((left - bounds.x * scale).abs() < 0.001);
            assert!((right - (bounds.x + bounds.width) * scale).abs() < 0.001);
            assert!(geometry.host_origin.x as f64 <= left);
            assert!((geometry.host_origin.x as f64 + geometry.host_size.width as f64) >= right);
            assert!(geometry.content_size.width as f64 >= bounds.width * scale);
        }
    }

    #[test]
    fn outer_clip_preserves_pixels_partially_covered_by_the_css_viewport() {
        let bounds = BrowserRect {
            x: 3.0,
            y: 90.0,
            width: 994.0,
            height: 707.0,
        };
        let clip = BrowserRect {
            x: 0.0,
            y: 0.0,
            width: bounds.width,
            height: bounds.height,
        };
        for scale in [1.0, 1.25, 1.5, 1.75, 2.0] {
            let geometry = composition_layout(&bounds, &bounds, &clip, None, scale);
            let [left, top, right, bottom] = geometry.raster_clip_bounds();
            let exact_right = geometry.clip_origin.x + geometry.clip_size.width;
            let exact_bottom = geometry.clip_origin.y + geometry.clip_size.height;
            for edge in [left, top, right, bottom] {
                assert_eq!(edge.fract(), 0.0);
            }
            // A pixel intersecting the exact viewport must survive the ancestor,
            // even when its center lies just outside the exact fractional edge.
            assert!(left <= geometry.viewport_origin.x);
            assert!(top <= geometry.viewport_origin.y);
            assert!(right >= exact_right);
            assert!(bottom >= exact_bottom);
            assert!(geometry.clip_origin.x - left < 1.0);
            assert!(geometry.clip_origin.y - top < 1.0);
            assert!(right - exact_right < 1.0);
            assert!(bottom - exact_bottom < 1.0);
            // Coverage allocation must not round the actual silhouette/input.
            assert!(
                (geometry.host_origin.x as f64 + geometry.viewport_origin.x as f64
                    - bounds.x * scale)
                    .abs()
                    < 0.001
            );
        }
        let geometry = composition_layout(&bounds, &bounds, &clip, None, 1.25);
        assert_eq!(geometry.clip_origin.x, 0.75);
        assert_eq!(geometry.raster_clip_bounds()[0], 0.0);
        assert!(
            geometry.raster_clip_bounds()[3] > geometry.clip_origin.y + geometry.clip_size.height
        );
    }

    #[test]
    fn covering_clip_keeps_fractional_empty_axes_empty() {
        let mut geometry = layout();
        geometry.clip_origin = PhysicalPosition::new(0.75, 0.25);
        for size in [(0.0, 300.5), (500.5, 0.0), (0.0, 0.0)] {
            geometry.clip_size = PhysicalSize::new(size.0, size.1);
            let [left, top, right, bottom] = geometry.raster_clip_bounds();
            if size.0 == 0.0 {
                assert_eq!(left, right);
            }
            if size.1 == 0.0 {
                assert_eq!(top, bottom);
            }
            assert!(!geometry.contains_host_point(PhysicalPosition::new(1, 1)));
        }
    }

    #[test]
    fn toolbar_and_screen_intersections_do_not_create_new_rounded_corners() {
        let mut geometry = layout();
        geometry.content_offset.x = 0.0;
        geometry.viewport_origin.y = -50.0;
        geometry.viewport_size.height = 650.0;
        geometry
            .viewport_radii
            .fill(PhysicalPosition::new(7.0, 7.0));
        assert!(geometry.contains_host_point(PhysicalPosition::new(0, 0)));
        assert!(!geometry.contains_host_point(PhysicalPosition::new(0, 599)));
        // A rectangular screen clip cuts across the shape, keeping its centers.
        geometry.clip_origin.x = 100.0;
        geometry.clip_size.width = 900.0;
        assert!(geometry.contains_host_point(PhysicalPosition::new(100, 599)));
    }

    #[test]
    fn asymmetric_elliptical_corners_also_limit_input() {
        let mut geometry = layout();
        geometry.content_offset.x = 0.0;
        geometry.viewport_radii = [
            PhysicalPosition::new(20.0, 5.0),
            PhysicalPosition::new(0.0, 0.0),
            PhysicalPosition::new(5.0, 20.0),
            PhysicalPosition::new(7.0, 7.0),
        ];
        assert!(!geometry.contains_host_point(PhysicalPosition::new(0, 0)));
        assert!(geometry.contains_host_point(PhysicalPosition::new(0, 5)));
        assert!(geometry.contains_host_point(PhysicalPosition::new(999, 0)));
        assert!(!geometry.contains_host_point(PhysicalPosition::new(999, 599)));
        assert!(geometry.contains_host_point(PhysicalPosition::new(995, 599)));
    }

    #[test]
    fn scene_overlays_reserve_only_their_actual_rounded_or_polygon_shapes() {
        let mut overlay = CompositionOverlay {
            origin: PhysicalPosition::new(10.0, 20.0),
            size: PhysicalSize::new(40.0, 40.0),
            radius: PhysicalPosition::new(8.0, 8.0),
            points: vec![],
        };
        assert!(!overlay.contains(10.0, 20.0));
        assert!(overlay.contains(18.0, 20.0));
        assert!(overlay.contains(30.0, 40.0));
        let rounded = overlay_region(&overlay).unwrap();
        assert!(!unsafe { PtInRegion(rounded.0, 10, 20).as_bool() });
        assert!(unsafe { PtInRegion(rounded.0, 30, 40).as_bool() });
        overlay.points = vec![
            PhysicalPosition::new(30.0, 20.0),
            PhysicalPosition::new(50.0, 40.0),
            PhysicalPosition::new(30.0, 60.0),
            PhysicalPosition::new(10.0, 40.0),
        ];
        assert!(!overlay.contains(12.0, 22.0));
        assert!(overlay.contains(30.0, 40.0));
        let polygon = overlay_region(&overlay).unwrap();
        assert!(!unsafe { PtInRegion(polygon.0, 12, 22).as_bool() });
        assert!(unsafe { PtInRegion(polygon.0, 30, 40).as_bool() });
    }

    #[test]
    fn browser_input_window_region_tracks_overlay_lifetime() {
        struct TestWindow(HWND);
        impl Drop for TestWindow {
            fn drop(&mut self) {
                let _ = unsafe { DestroyWindow(self.0) };
            }
        }

        let hwnd = TestWindow(unsafe {
            CreateWindowExW(
                WINDOW_EX_STYLE::default(),
                w!("STATIC"),
                w!(""),
                WS_POPUP,
                0,
                0,
                100,
                100,
                None,
                None,
                None,
                None,
            )
            .unwrap()
        });
        let host_size = PhysicalSize::new(100, 100);
        let overlay = CompositionOverlay {
            origin: PhysicalPosition::new(10.25, 20.25),
            size: PhysicalSize::new(40.0, 40.0),
            radius: PhysicalPosition::new(0.0, 0.0),
            points: vec![],
        };
        let region = Region::new(unsafe { CreateRectRgn(0, 0, 0, 0) }).unwrap();
        update_input_region(hwnd.0, host_size, &[overlay]).unwrap();
        assert_ne!(unsafe { GetWindowRgn(hwnd.0, region.0) }.0, ERROR);
        assert!(unsafe { PtInRegion(region.0, 10, 21).as_bool() });
        assert!(!unsafe { PtInRegion(region.0, 11, 21).as_bool() });
        assert!(!unsafe { PtInRegion(region.0, 50, 60).as_bool() });
        assert!(unsafe { PtInRegion(region.0, 51, 60).as_bool() });

        update_input_region(hwnd.0, host_size, &[]).unwrap();
        assert_eq!(unsafe { GetWindowRgn(hwnd.0, region.0) }.0, ERROR);
    }

    #[test]
    fn only_full_bleed_viewports_can_share_the_shell_bottom_mask() {
        let mut geometry = layout();
        let window = PhysicalSize::new(1000.0, 660.0);
        geometry.host_origin.x = 0;
        assert!(geometry.covers_window_bottom(window));
        geometry.viewport_size.width = 998.0;
        assert!(!geometry.covers_window_bottom(window));
        geometry.viewport_size.width = 1000.0;
        geometry.viewport_size.height = 598.0;
        assert!(!geometry.covers_window_bottom(window));
    }
}
