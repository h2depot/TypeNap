use super::*;

// The main HWND exists before WebView2 starts. Cover it with a short-lived
// child so the transparent shell never needs to change its background color.
static COLOR: std::sync::OnceLock<u32> = std::sync::OnceLock::new();
const SUBCLASS: usize = 0x544e;

pub fn set_startup_background(red: u8, green: u8, blue: u8) {
  let _ = COLOR.set(u32::from_le_bytes([red, green, blue, 0]));
}

pub(super) fn show(parent: HWND) {
  if COLOR.get().is_none() {
    return;
  }
  unsafe {
    let Ok(child) = CreateWindowExW(
      WS_EX_NOACTIVATE | WS_EX_LAYERED, w!("STATIC"), PCWSTR::null(), WS_CHILD | WS_DISABLED,
      0, 0, 0, 0, Some(parent), None, None, None,
    ) else { return };
    // GDI brushes supply RGB only. Give this child its own opaque surface
    // instead of inheriting the transparent host's alpha channel.
    if SetLayeredWindowAttributes(child, COLORREF(0), 255, LWA_ALPHA).is_err()
      || !SetWindowSubclass(parent, Some(parent_proc), SUBCLASS, child.0 as usize).as_bool()
    {
      let _ = DestroyWindow(child);
      return;
    }
    resize(parent, child);
    let _ = UpdateWindow(child);
    // Also uncover the WebView if the frontend fails to boot.
    if SetTimer(parent.into(), SUBCLASS, 15000, None) == 0 {
      dismiss_startup_background(parent);
    }
  }
}

fn resize(parent: HWND, child: HWND) {
  unsafe {
    let mut rect = RECT::default();
    if GetClientRect(parent, &mut rect).is_err() || rect.right <= 0 || rect.bottom <= 0 {
      return;
    }
    let diameter = (20.0 * util::dpi_to_scale_factor(util::hwnd_dpi(parent))).round() as i32;
    if IsZoomed(parent).as_bool() {
      SetWindowRgn(child, None, true);
    } else {
      let region = CreateRoundRectRgn(0, 0, rect.right + 1, rect.bottom + 1, diameter, diameter);
      if SetWindowRgn(child, Some(region), true) == 0 {
        let _ = DeleteObject(region.into());
      }
    }
    let _ = SetWindowPos(child, Some(HWND_TOP), 0, 0, rect.right, rect.bottom, SWP_NOACTIVATE | SWP_SHOWWINDOW);
  }
}

pub fn dismiss_startup_background(parent: HWND) {
  unsafe {
    let mut child = 0;
    if GetWindowSubclass(parent, Some(parent_proc), SUBCLASS, Some(&mut child)).as_bool() {
      let _ = RemoveWindowSubclass(parent, Some(parent_proc), SUBCLASS);
      let _ = KillTimer(Some(parent), SUBCLASS);
      let _ = DestroyWindow(HWND(child as _));
    }
  }
}

unsafe extern "system" fn parent_proc(
  parent: HWND, msg: u32, wp: WPARAM, lp: LPARAM, _: usize, data: usize,
) -> LRESULT {
  let child = HWND(data as _);
  match msg {
    WM_CTLCOLORSTATIC if lp.0 as usize == data => {
      let color = COLORREF(COLOR.get().copied().unwrap_or_default());
      SetBkColor(HDC(wp.0 as _), color);
      SetDCBrushColor(HDC(wp.0 as _), color);
      return LRESULT(GetStockObject(DC_BRUSH).0 as isize);
    }
    WM_SIZE | WM_DPICHANGED => resize(parent, child),
    WM_TIMER if wp.0 == SUBCLASS => {
      dismiss_startup_background(parent);
      return LRESULT(0);
    }
    _ => {}
  }
  DefSubclassProc(parent, msg, wp, lp)
}
