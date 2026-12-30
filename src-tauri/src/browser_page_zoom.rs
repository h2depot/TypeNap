use tauri::{AppHandle, Webview};

#[cfg(windows)]
#[path = "browser_page_zoom/windows.rs"]
mod platform;

const ZOOM_LEVELS: [f64; 17] = [
    0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0, 4.0, 5.0,
];
const MIN_ZOOM: f64 = ZOOM_LEVELS[0];
const MAX_ZOOM: f64 = ZOOM_LEVELS[ZOOM_LEVELS.len() - 1];
const EPSILON: f64 = 0.000001;

#[derive(Clone, Copy)]
struct ZoomScale(f64);

impl ZoomScale {
    fn apply(self, action: ZoomAction) -> Self {
        match action {
            ZoomAction::Read => self,
            ZoomAction::ZoomIn => Self(
                ZOOM_LEVELS
                    .into_iter()
                    .find(|level| *level > self.0 + EPSILON)
                    .unwrap_or(self.0),
            ),
            ZoomAction::ZoomOut => Self(
                ZOOM_LEVELS
                    .into_iter()
                    .rev()
                    .find(|level| *level < self.0 - EPSILON)
                    .unwrap_or(self.0),
            ),
            ZoomAction::Reset => Self(1.0),
        }
    }

    fn state(self) -> ZoomState {
        ZoomState {
            scale: self.0,
            can_zoom_in: self.0 < MAX_ZOOM - EPSILON,
            can_zoom_out: self.0 > MIN_ZOOM + EPSILON,
        }
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ZoomAction {
    Read,
    ZoomIn,
    ZoomOut,
    Reset,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZoomState {
    scale: f64,
    can_zoom_in: bool,
    can_zoom_out: bool,
}

fn browser_view(caller: &Webview, app: &AppHandle, label: &str) -> Result<Webview, String> {
    crate::browser::parent_only(caller)?;
    let view = crate::browser::child(app, label)?;
    if view.window().label() != caller.window().label() {
        return Err("Browser belongs to another window".into());
    }
    Ok(view)
}

#[tauri::command]
pub async fn browser_page_zoom(
    caller: Webview,
    app: AppHandle,
    label: String,
    action: ZoomAction,
) -> Result<ZoomState, String> {
    platform::apply(browser_view(&caller, &app, &label)?, action).await
}
