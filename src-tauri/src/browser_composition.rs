use super::{physical_rect, BrowserOverlay, BrowserRect};
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller;
use windows::Win32::{Foundation::HWND, Graphics::Gdi::*};
use wry::{
    dpi::{PhysicalPosition, PhysicalSize},
    CompositionLayout,
};

struct Region(HRGN);

impl Region {
    fn new(handle: HRGN) -> Result<Self, String> {
        if handle.0.is_null() {
            Err("Cannot allocate browser region".into())
        } else {
            Ok(Self(handle))
        }
    }
}

impl Drop for Region {
    fn drop(&mut self) {
        unsafe {
            let _ = DeleteObject(self.0.into());
        }
    }
}

pub(super) fn apply(
    controller: &ICoreWebView2Controller,
    bounds: &BrowserRect,
    host: &BrowserRect,
    clip: &BrowserRect,
    overlays: &[BrowserOverlay],
    scale: f64,
) -> Result<(), String> {
    let size = |value: f64| (value.max(1.0) * scale).round().max(1.0) as u32;
    let layout = CompositionLayout {
        host_origin: PhysicalPosition::new(
            (host.x * scale).round() as i32,
            (host.y * scale).round() as i32,
        ),
        host_size: PhysicalSize::new(size(host.width), size(host.height)),
        content_offset: PhysicalPosition::new(
            ((bounds.x - host.x) * scale) as f32,
            ((bounds.y - host.y) * scale) as f32,
        ),
        content_size: PhysicalSize::new(size(bounds.width), size(bounds.height)),
        clip_origin: PhysicalPosition::new((clip.x * scale) as f32, (clip.y * scale) as f32),
        clip_size: PhysicalSize::new((clip.width * scale) as f32, (clip.height * scale) as f32),
    };
    unsafe {
        let mut hwnd = HWND::default();
        controller
            .ParentWindow(&mut hwnd)
            .map_err(|e| e.to_string())?;
        // The HWND region contains only stationary overlay holes. Content
        // movement and viewport clipping belong exclusively to DirectComposition.
        let region = Region::new(CreateRectRgn(
            0,
            0,
            layout.host_size.width as i32,
            layout.host_size.height as i32,
        ))?;
        for overlay in overlays {
            let rect = physical_rect(&overlay.rect, scale);
            let hole = Region::new(if let Some(radius) = &overlay.round_radius {
                if radius.x <= 0.0 || radius.y <= 0.0 {
                    CreateRectRgn(rect.left, rect.top, rect.right, rect.bottom)
                } else if radius.x * 2.0 >= overlay.rect.width
                    && radius.y * 2.0 >= overlay.rect.height
                {
                    CreateEllipticRgn(rect.left, rect.top, rect.right, rect.bottom)
                } else {
                    // GDI's rounded rectangle excludes its right/bottom pixel.
                    CreateRoundRectRgn(
                        rect.left,
                        rect.top,
                        rect.right + 1,
                        rect.bottom + 1,
                        (radius.x * 2.0 * scale).round() as i32,
                        (radius.y * 2.0 * scale).round() as i32,
                    )
                }
            } else if overlay.points.is_empty() {
                CreateRectRgn(rect.left, rect.top, rect.right, rect.bottom)
            } else {
                let points: Vec<_> = overlay
                    .points
                    .iter()
                    .map(|p| windows::Win32::Foundation::POINT {
                        x: (p.x * scale).round() as i32,
                        y: (p.y * scale).round() as i32,
                    })
                    .collect();
                CreatePolygonRgn(&points, WINDING)
            })?;
            if CombineRgn(Some(region.0), Some(region.0), Some(hole.0), RGN_DIFF).0 == ERROR {
                return Err("Cannot combine browser overlay region".into());
            }
        }
        let previous = Region::new(CreateRectRgn(0, 0, 0, 0))?;
        let unchanged =
            GetWindowRgn(hwnd, previous.0).0 != ERROR && EqualRgn(previous.0, region.0).as_bool();
        if !unchanged {
            if SetWindowRgn(hwnd, Some(region.0), true) == 0 {
                return Err("Cannot apply browser overlay region".into());
            }
            // SetWindowRgn transfers ownership only on success.
            std::mem::forget(region);
        }
    }
    wry::set_composition_layout(controller, layout).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn layout() -> CompositionLayout {
        CompositionLayout {
            host_origin: PhysicalPosition::new(40, 60),
            host_size: PhysicalSize::new(1000, 600),
            content_offset: PhysicalPosition::new(-250.5, 0.0),
            content_size: PhysicalSize::new(1000, 600),
            clip_origin: PhysicalPosition::new(0.0, 0.0),
            clip_size: PhysicalSize::new(1000.0, 600.0),
        }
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
}
