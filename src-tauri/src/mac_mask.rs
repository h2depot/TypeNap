// Mask the foreground WKWebView, using the same CSS points as hitTest.
use super::{BrowserOverlay, BrowserRect};
use objc2::{class, msg_send, rc::Retained, runtime::AnyObject};
use objc2_app_kit::NSView;
use objc2_core_graphics::{CGMutablePath, CGPath};
use objc2_foundation::{ns_string, NSPoint, NSRect, NSSize};
use std::ptr::null;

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

pub(super) fn apply(
    view: &NSView,
    bounds: &BrowserRect,
    host: &BrowserRect,
    clip: &BrowserRect,
    overlays: &[BrowserOverlay],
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
    Ok(())
}
