// Mask the foreground WKWebView, using the same CSS points as hitTest.
use super::{BrowserOverlay, BrowserRect, BrowserViewport};
use objc2::{class, msg_send, rc::Retained, runtime::AnyObject};
use objc2_app_kit::NSView;
use objc2_core_graphics::{CGMutablePath, CGPath};
use objc2_foundation::{ns_string, NSPoint, NSRect, NSSize};
use std::ptr::null;

thread_local! {
    static OWNER: std::cell::RefCell<Option<String>> = const { std::cell::RefCell::new(None) };
}

pub(super) fn clear(view: &wry::WryWebView, label: &str) {
    OWNER.with_borrow_mut(|owner| {
        if owner.as_deref() != Some(label) {
            return;
        }
        unsafe {
            let layer: *mut AnyObject = msg_send![view, layer];
            if !layer.is_null() {
                let _: () = msg_send![layer, setMask:std::ptr::null::<AnyObject>()];
            }
        }
        view.set_overlay_passthrough(|_, _| false);
        *owner = None;
    });
}

#[link(name = "QuartzCore", kind = "framework")]
extern "C" {}

fn aperture(bounds: &BrowserRect, host: &BrowserRect, clip: &BrowserRect) -> BrowserRect {
    let x = bounds.x.max(host.x + clip.x);
    let y = bounds.y.max(host.y + clip.y);
    BrowserRect {
        x,
        y,
        width: ((bounds.x + bounds.width).min(host.x + clip.x + clip.width) - x).max(0.),
        height: ((bounds.y + bounds.height).min(host.y + clip.y + clip.height) - y).max(0.),
    }
}

struct Space {
    height: f64,
    flipped: bool,
}

impl Space {
    fn y(&self, top: f64, height: f64) -> f64 {
        if self.flipped {
            top
        } else {
            self.height - top - height
        }
    }

    fn rect(&self, r: &BrowserRect, x: f64, y: f64) -> NSRect {
        NSRect::new(
            NSPoint::new(x + r.x, self.y(y + r.y, r.height)),
            NSSize::new(r.width, r.height),
        )
    }

    fn add_viewport(&self, path: &CGMutablePath, viewport: &BrowserViewport, x: f64, y: f64) {
        let r = &viewport.rect;
        let point = |px, py| NSPoint::new(x + px, self.y(y + py, 0.));
        // Match CSS's independent elliptical corners with quarter-ellipse cubics.
        let k = 4. * (std::f64::consts::FRAC_PI_8).tan() / 3.;
        for (i, radius) in viewport.radii.iter().enumerate() {
            let rx = radius.x.min(r.width / 2.);
            let ry = radius.y.min(r.height / 2.);
            let cx = if i == 0 || i == 3 { r.x + rx } else { r.x + r.width - rx };
            let cy = if i < 2 { r.y + ry } else { r.y + r.height - ry };
            let a = std::f64::consts::PI + i as f64 * std::f64::consts::FRAC_PI_2;
            let b = a + std::f64::consts::FRAC_PI_2;
            let start = point(cx + rx * a.cos(), cy + ry * a.sin());
            let end = point(cx + rx * b.cos(), cy + ry * b.sin());
            let c1 = point(cx + rx * (a.cos() - k * a.sin()), cy + ry * (a.sin() + k * a.cos()));
            let c2 = point(cx + rx * (b.cos() + k * b.sin()), cy + ry * (b.sin() - k * b.cos()));
            unsafe {
                if i == 0 { CGMutablePath::move_to_point(Some(path), null(), start.x, start.y); }
                else { CGMutablePath::add_line_to_point(Some(path), null(), start.x, start.y); }
                CGMutablePath::add_curve_to_point(Some(path), null(), c1.x, c1.y, c2.x, c2.y, end.x, end.y);
            }
        }
        unsafe { CGMutablePath::close_subpath(Some(path)); }
    }

    fn add_overlay(&self, path: &CGMutablePath, host: &BrowserRect, item: &BrowserOverlay) {
        let rect = self.rect(&item.rect, host.x, host.y);
        // Core Graphics copies the point array and accepts a null transform.
        unsafe {
            if let Some(r) = &item.round_radius {
                let rx = r.x.min(rect.size.width / 2.);
                let ry = r.y.min(rect.size.height / 2.);
                if rx > 0. && ry > 0. {
                    CGMutablePath::add_rounded_rect(Some(path), null(), rect, rx, ry);
                    return;
                }
            } else if !item.points.is_empty() {
                let points: Vec<_> = item
                    .points
                    .iter()
                    .map(|p| NSPoint::new(host.x + p.x, self.y(host.y + p.y, 0.)))
                    .collect();
                CGMutablePath::add_lines(Some(path), null(), points.as_ptr(), points.len());
                CGMutablePath::close_subpath(Some(path));
                return;
            }
            CGMutablePath::add_rect(Some(path), null(), rect);
        }
    }
}

// Public CALayer/CAShapeLayer selectors, called only on AppKit's main thread.
fn shape(frame: NSRect, scale: f64, path: &CGPath) -> Retained<AnyObject> {
    unsafe {
        let layer: Retained<AnyObject> = msg_send![class!(CAShapeLayer), new];
        let _: () = msg_send![&*layer, setFrame:frame];
        let _: () = msg_send![&*layer, setContentsScale:scale];
        let _: () = msg_send![&*layer, setPath:path];
        layer
    }
}

// Clip the browser itself as well as punching a hole in the React parent.
// The parent can be transparent, so its mask alone cannot hide overflow.
pub(super) fn clip_child(
    view: &NSView,
    bounds: &BrowserRect,
    host: &BrowserRect,
    clip: &BrowserRect,
    viewport: Option<&BrowserViewport>,
) -> Result<(), String> {
    view.setWantsLayer(true);
    let layer: *mut AnyObject = unsafe { msg_send![view, layer] };
    if layer.is_null() {
        return Err("No backing layer for browser WebView".into());
    }
    let frame = view.bounds();
    let local = NSRect::new(NSPoint::new(0., 0.), frame.size);
    let space = Space { height: frame.size.height, flipped: view.isFlipped() };
    let hole = aperture(bounds, host, clip);
    let path = CGMutablePath::new();
    if hole.width > 0. && hole.height > 0. {
        unsafe {
            CGMutablePath::add_rect(Some(&path), null(), space.rect(&hole, -bounds.x, -bounds.y));
        }
    }
    let scale = view.window().map_or(1., |w| w.backingScaleFactor());
    let mask = shape(local, scale, &path);
    if let Some(viewport) = viewport {
        let path = CGMutablePath::new();
        space.add_viewport(&path, viewport, host.x - bounds.x, host.y - bounds.y);
        let rounded = shape(local, scale, &path);
        unsafe { let _: () = msg_send![&*mask, setMask:&*rounded]; }
    }
    unsafe {
        let _: () = msg_send![class!(CATransaction), begin];
        let _: () = msg_send![class!(CATransaction), setDisableActions:true];
        let _: () = msg_send![layer, setMask:&*mask];
        let _: () = msg_send![class!(CATransaction), commit];
    }
    Ok(())
}

pub(super) fn apply(
    view: &NSView,
    label: &str,
    bounds: &BrowserRect,
    host: &BrowserRect,
    clip: &BrowserRect,
    overlays: &[BrowserOverlay],
    viewport: Option<&BrowserViewport>,
) -> Result<(), String> {
    view.setWantsLayer(true);
    let layer: *mut AnyObject = unsafe { msg_send![view, layer] };
    if layer.is_null() {
        return Err("No backing layer for parent WebView".into());
    }
    let frame = view.bounds();
    let space = Space {
        height: frame.size.height,
        flipped: view.isFlipped(),
    };
    let scale = view.window().map_or(1., |w| w.backingScaleFactor());
    let hole = aperture(bounds, host, clip);
    let mask = if hole.width > 0. && hole.height > 0. {
        let path = CGMutablePath::new();
        let local = NSRect::new(NSPoint::new(0., 0.), frame.size);
        unsafe {
            CGMutablePath::add_rect(Some(&path), null(), local);
            CGMutablePath::add_rect(Some(&path), null(), space.rect(&hole, 0., 0.));
        }
        let mask = shape(frame, scale, &path);
        unsafe {
            let _: () = msg_send![&*mask, setFillRule:ns_string!("even-odd")];
        }
        // Restore the React frame outside the rounded viewport, including its
        // bottom strip. The parent hole is the intersection of both masks.
        if let Some(viewport) = viewport {
            let path = CGMutablePath::new();
            unsafe { CGMutablePath::add_rect(Some(&path), null(), local); }
            space.add_viewport(&path, viewport, host.x, host.y);
            let cover = shape(local, scale, &path);
            unsafe {
                let _: () = msg_send![&*cover, setFillRule:ns_string!("even-odd")];
                let _: () = msg_send![&*mask, addSublayer:&*cover];
            }
        }
        // Alpha-composite each island separately: overlapping menus must not XOR.
        for item in overlays {
            let path = CGMutablePath::new();
            space.add_overlay(&path, host, item);
            let island = shape(local, scale, &path);
            unsafe {
                let _: () = msg_send![&*mask, addSublayer:&*island];
            }
        }
        Some(mask)
    } else {
        None
    };
    unsafe {
        let _: () = msg_send![class!(CATransaction), begin];
        let _: () = msg_send![class!(CATransaction), setDisableActions:true];
        let _: () = msg_send![layer, setMask:mask.as_deref()];
        let _: () = msg_send![class!(CATransaction), commit];
    }
    OWNER.set(Some(label.to_owned()));
    Ok(())
}
