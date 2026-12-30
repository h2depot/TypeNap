use super::{ZoomAction, ZoomScale, ZoomState};
use tauri::Webview;
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller;

fn apply_to_controller(
    controller: &ICoreWebView2Controller,
    action: ZoomAction,
) -> windows::core::Result<ZoomState> {
    let mut factor = 1.0;
    unsafe { controller.ZoomFactor(&mut factor)? };
    let next = ZoomScale(factor).apply(action);
    if next.0 != factor {
        unsafe { controller.SetZoomFactor(next.0)? };
    }
    Ok(next.state())
}

pub(super) async fn apply(view: Webview, action: ZoomAction) -> Result<ZoomState, String> {
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    view.with_webview(move |platform| {
        let result = apply_to_controller(&platform.controller(), action);
        let _ = tx.try_send(result.map_err(|error| error.to_string()));
    })
    .map_err(|error| error.to_string())?;
    rx.recv().await.ok_or("Browser zoom callback closed")?
}
