use super::BrowserRect;
use gtk::prelude::*;

// The overlay fills the window, including the React toolbar and margins.
// Reserve one extra page so the entire browser can scroll out to the left.
fn resize_canvas(layout: &gtk::Layout, page_width: i32) {
    let size = (
        (layout.allocated_width() + page_width) as u32,
        layout.allocated_height().max(1) as u32,
    );
    if layout.size() != size {
        layout.set_size(size.0, size.1);
    }
}

pub(super) fn create() -> gtk::Layout {
    let layout = gtk::Layout::default();
    // Paint the adjacent page in the same GTK layer as the live browser.
    // The parent DOM supplies B's text and controls, without a second edge.
    layout.connect_draw(|_, cr| {
        // Cairo clips to GTK's damaged area. Children draw over this fill.
        if cr.save().is_ok() {
            cr.set_source_rgb(246. / 255., 223. / 255., 184. / 255.);
            let _ = cr.paint();
            let _ = cr.restore();
        }
        gtk::glib::Propagation::Proceed
    });
    layout.connect_size_allocate(|layout, _| {
        if let Some(child) = layout.children().first() {
            resize_canvas(layout, child.width_request().max(1));
        }
    });
    layout
}

pub(super) fn apply(
    layout: &gtk::Layout,
    child: &impl IsA<gtk::Widget>,
    host: &BrowserRect,
    bounds: &BrowserRect,
    attach: bool,
) -> Result<(), &'static str> {
    let width = bounds.width.round().max(1.0) as i32;
    let height = bounds.height.round().max(1.0) as i32;
    let x = host.x.round() as i32;
    let y = bounds.y.round() as i32;
    if child.size_request() != (width, height) {
        child.set_size_request(width, height);
    }
    if attach {
        layout.put(child, x, y);
    } else if layout.child_x(child) != x || layout.child_y(child) != y {
        // Only the host moving (e.g. vertical page scroll) changes placement.
        layout.move_(child, x, y);
    }
    resize_canvas(layout, width);
    let scroll = layout
        .hadjustment()
        .ok_or("Missing GTK horizontal adjustment")?;
    let offset = (x - bounds.x.round() as i32).clamp(0, width) as f64;
    if scroll.value() != offset {
        scroll.set_value(offset);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "requires a GTK display"]
    fn swipe_scrolls_bin_without_moving_child() {
        gtk::init().unwrap();
        let window = gtk::OffscreenWindow::new();
        window.set_default_size(800, 600);
        let layout = create();
        window.add(&layout);
        let child = gtk::DrawingArea::new();
        child.connect_draw(|_, cr| {
            cr.set_source_rgb(0., 0., 0.);
            cr.paint().unwrap();
            gtk::glib::Propagation::Stop
        });
        let host = BrowserRect {
            x: 20.,
            y: 100.,
            width: 760.,
            height: 480.,
        };
        apply(&layout, &child, &host, &host, true).unwrap();
        window.show_all();
        let bin = layout.bin_window().unwrap();
        let allocation = child.allocation();
        assert_eq!(allocation.x(), 20);
        for offset in [1, 380, 760, 300, 0] {
            let bounds = BrowserRect {
                x: host.x - offset as f64,
                ..host
            };
            apply(&layout, &child, &host, &bounds, false).unwrap();
            let loop_ = gtk::glib::MainLoop::new(None, false);
            let done = loop_.clone();
            gtk::glib::timeout_add_local_once(std::time::Duration::from_millis(100), move || {
                done.quit()
            });
            loop_.run();
            let frame = window.pixbuf().unwrap();
            let pixels = frame.read_pixel_bytes();
            for x in 20..780 {
                let i = (200 * frame.rowstride() + frame.n_channels() * x) as usize;
                let rgb = u32::from_be_bytes([0, pixels[i], pixels[i + 1], pixels[i + 2]]);
                let expected = if (x as i32) < 780 - offset {
                    0
                } else {
                    0xf6dfb8
                };
                assert_eq!(rgb, expected, "x={x}, offset={offset}");
            }
            assert_eq!(layout.child_x(&child), 20);
            assert_eq!(child.allocation(), allocation);
            assert_eq!(bin.position(), (-offset, 0));
            assert_eq!(
                child.translate_coordinates(&window, 0, 0),
                Some((20 - offset, 100))
            );
        }
    }
}

use gtk::cairo::{RectangleInt, Region};
use webkit2gtk::WebView;

struct SwipeState {
    main: gtk::glib::WeakRef<WebView>,
    scroll: gtk::Adjustment,
    base: Region,
    right: i32,
    width: i32,
}

pub(super) fn cache(
    child: &WebView,
    main: &WebView,
    layout: &gtk::Layout,
    base: Region,
    host: &BrowserRect,
    bounds: &BrowserRect,
) -> Result<(), &'static str> {
    let width = bounds.width.round().max(1.) as i32;
    let state = SwipeState {
        main: main.downgrade(),
        scroll: layout
            .hadjustment()
            .ok_or("Missing GTK horizontal adjustment")?,
        base,
        right: host.x.round() as i32 + width,
        width,
    };
    // Owned by the child, accessed exclusively on the GTK thread.
    unsafe { child.set_data("nap-swipe-state", state) };
    update(child, host.x.round() as i32 - bounds.x.round() as i32)
}

pub(super) fn update(child: &WebView, offset: i32) -> Result<(), &'static str> {
    let state = unsafe { child.data::<SwipeState>("nap-swipe-state") }
        .ok_or("GTK swipe layout unavailable")?;
    let state = unsafe { state.as_ref() };
    let main = state.main.upgrade().ok_or("Main WebView was closed")?;
    let offset = offset.clamp(0, state.width);
    let region = input_region(&state.base, state.right, offset)?;
    let scroll = state.scroll.clone();
    if scroll.value() != offset as f64 {
        scroll.set_value(offset as f64);
    }
    let unchanged = unsafe {
        child
            .data::<Region>("browser-parent-input")
            .is_some_and(|old| old.as_ref() == &region)
    };
    if !unchanged {
        if child.is_mapped() {
            main.input_shape_combine_region(Some(&region));
        }
        unsafe { child.set_data("browser-parent-input", region) };
    }
    Ok(())
}

fn input_region(base: &Region, right: i32, offset: i32) -> Result<Region, &'static str> {
    // Restore parent hits to the right of A while preserving overlay holes.
    let region = base.copy();
    if offset > 0 {
        region
            .union_rectangle(&RectangleInt::new(right - offset, 0, offset, 2_000_000))
            .map_err(|_| "Could not update GTK swipe input")?;
    }
    Ok(region)
}

#[test]
fn swipe_input_preserves_overlays_and_restores_on_reverse() {
    let base = Region::create_rectangle(&RectangleInt::new(0, 0, 800, 600));
    base.subtract_rectangle(&RectangleInt::new(20, 100, 760, 480))
        .unwrap();
    base.union_rectangle(&RectangleInt::new(40, 120, 50, 20))
        .unwrap();
    let half = input_region(&base, 780, 380).unwrap();
    assert!(half.contains_point(45, 125));
    assert!(!half.contains_point(399, 200));
    assert!(half.contains_point(400, 200));
    assert!(input_region(&base, 780, 760)
        .unwrap()
        .contains_point(20, 200));
    assert!(!input_region(&base, 780, 0)
        .unwrap()
        .contains_point(400, 200));
}
