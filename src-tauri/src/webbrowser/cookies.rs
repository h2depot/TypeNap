#[cfg(windows)]
#[path = "cookies/windows.rs"]
mod native;
#[cfg(target_os = "linux")]
#[path = "cookies/linux.rs"]
mod native;
#[cfg(target_os = "macos")]
#[path = "cookies/macos.rs"]
mod native;

use crate::{browser, file_ops::atomic_file};
use serde::{Deserialize, Serialize};
use std::{collections::HashSet, fs, path::Path};
use tauri::{async_runtime, Manager, Webview};

#[derive(Default)]
pub struct CookieOperations(async_runtime::Mutex<()>);

#[derive(Clone, Deserialize, Eq, Hash, Ord, PartialEq, PartialOrd, Serialize)]
pub struct CookieKey {
    domain: String,
    name: String,
    path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CookieEntry {
    key: CookieKey,
    expires_at: Option<i64>,
    secure: bool,
    http_only: bool,
}

#[derive(Clone, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum DeleteSelection {
    All,
    Selected { keys: HashSet<CookieKey> },
}

impl DeleteSelection {
    fn contains(&self, key: &CookieKey) -> bool {
        match self {
            Self::All => true,
            Self::Selected { keys } => keys.contains(key),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    entries: Vec<CookieEntry>,
    write_failed: bool,
    delete_failed: bool,
}

fn write_index(path: &Path, entries: &[CookieEntry]) -> Result<(), String> {
    #[derive(Serialize)]
    struct CookieIndex<'a> {
        version: u8,
        cookies: &'a [CookieEntry],
    }

    let json = serde_json::to_string(&CookieIndex {
        version: 1,
        cookies: entries,
    })
    .map_err(|err| err.to_string())?;
    if fs::read(path).is_ok_and(|previous| previous == json.as_bytes()) {
        return Ok(());
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| err.to_string())?;
    }
    atomic_file::write_text_or_create(path, &json).map_err(|err| err.to_string())
}

async fn snapshot(caller: Webview, selection: Option<DeleteSelection>) -> Result<Snapshot, String> {
    browser::parent_only(&caller)?;
    // Search views share the main WebView's profile. This remains available
    // when every search tab is closed or has yet to load.
    let app = caller.app_handle();
    let operations = app.state::<CookieOperations>();
    let _operation = operations.0.lock().await;
    let deletion = if selection.is_some() {
        native::read_or_delete(&caller, selection.clone())
            .await
            .map(|_| ())
    } else {
        Ok(())
    };
    let mut entries = native::read_or_delete(&caller, None).await?;
    let delete_failed = deletion.is_err()
        || selection
            .is_some_and(|selection| entries.iter().any(|entry| selection.contains(&entry.key)));
    entries.sort_by(|left, right| left.key.cmp(&right.key));
    entries.dedup_by(|left, right| left.key == right.key);
    let path = app
        .path()
        .app_local_data_dir()
        .map_err(|err| err.to_string())?
        .join("cookie.json");
    let (entries, write_failed) = async_runtime::spawn_blocking(move || {
        let write_failed = write_index(&path, &entries).is_err();
        (entries, write_failed)
    })
    .await
    .map_err(|err| err.to_string())?;
    Ok(Snapshot {
        entries,
        write_failed,
        delete_failed,
    })
}

type Reply<T> = async_runtime::Sender<Result<T, String>>;

async fn on_webview<T: Send + 'static>(
    view: &Webview,
    run: impl FnOnce(tauri::webview::PlatformWebview, Reply<T>) + Send + 'static,
) -> Result<T, String> {
    let (tx, mut rx) = async_runtime::channel(1);
    view.with_webview(move |platform| run(platform, tx))
        .map_err(|err| err.to_string())?;
    rx.recv().await.ok_or("Cookie store stopped responding")?
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
struct DeleteBatch {
    pending: std::cell::Cell<usize>,
    failed: std::cell::Cell<bool>,
    reply: Reply<Vec<CookieEntry>>,
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
impl DeleteBatch {
    fn run<T>(
        items: Vec<T>,
        reply: Reply<Vec<CookieEntry>>,
        mut delete: impl FnMut(T, std::rc::Rc<Self>),
    ) {
        if items.is_empty() {
            let _ = reply.try_send(Ok(Vec::new()));
            return;
        }
        let batch = std::rc::Rc::new(Self {
            pending: items.len().into(),
            failed: false.into(),
            reply,
        });
        for item in items {
            delete(item, batch.clone());
        }
    }

    fn complete(&self, success: bool) {
        self.failed.set(self.failed.get() || !success);
        let pending = self.pending.get() - 1;
        self.pending.set(pending);
        if pending == 0 {
            let result = if self.failed.get() {
                Err("Cookie deletion failed".into())
            } else {
                Ok(Vec::new())
            };
            let _ = self.reply.try_send(result);
        }
    }
}

#[tauri::command]
pub async fn browser_cookies_snapshot(caller: Webview) -> Result<Snapshot, String> {
    snapshot(caller, None).await
}

#[tauri::command]
pub async fn browser_cookies_delete(
    caller: Webview,
    selection: DeleteSelection,
) -> Result<Snapshot, String> {
    snapshot(caller, Some(selection)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn deleting_selected_cookies_preserves_other_domains_and_paths() {
        let key = CookieKey {
            domain: ".example.test".into(),
            name: "preferences".into(),
            path: "/account".into(),
        };
        let selection: DeleteSelection =
            serde_json::from_value(json!({ "type": "selected", "keys": [&key] })).unwrap();
        assert!(selection.contains(&key));
        assert!(!selection.contains(&CookieKey {
            domain: "example.test".into(),
            ..key.clone()
        }));
        assert!(!selection.contains(&CookieKey {
            path: "/".into(),
            ..key.clone()
        }));

        let empty: DeleteSelection =
            serde_json::from_value(json!({ "type": "selected", "keys": [] })).unwrap();
        assert!(!empty.contains(&key));
        assert!(serde_json::from_value::<DeleteSelection>(json!({ "type": "selected" })).is_err());
    }
}
