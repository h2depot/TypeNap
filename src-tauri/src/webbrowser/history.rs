mod icon;

use crate::{browser, file_ops::atomic_file};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::{async_runtime, AppHandle, Emitter, Manager, Webview};
use url::Url;
use uuid::Uuid;

const CHANGED: &str = "browser-history-changed";
const PAGE_METADATA: &str = r#"
    (() => ({
        url: location.href,
        title: document.title.slice(0, 1024),
        icon: Array.from(document.querySelectorAll('link[rel][href]'))
            .find(link => link.rel.toLowerCase().split(/\s+/).includes('icon'))?.href.slice(0, 45000) ?? null,
        reload: performance.getEntriesByType('navigation')[0]?.type === 'reload',
    }))()
"#;

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Visit {
    id: Uuid,
    visited_at: DateTime<Utc>,
    url: String,
    title: String,
    icon: Option<String>,
}

#[derive(Clone, Deserialize, Serialize)]
struct SavedHistory {
    recording: bool,
    visits: Vec<Visit>,
    icons: HashMap<String, String>,
}

impl SavedHistory {
    fn remove_visits(&mut self, ids: &HashSet<Uuid>) {
        self.visits.retain(|visit| !ids.contains(&visit.id));
        let referenced: HashSet<_> = self
            .visits
            .iter()
            .filter_map(|visit| visit.icon.as_deref())
            .collect();
        self.icons
            .retain(|key, _| referenced.contains(key.as_str()));
    }
}

struct HistoryFile {
    data: SavedHistory,
    bytes: usize,
    write_failed: bool,
}

impl HistoryFile {
    fn open(path: &Path) -> Result<Self, String> {
        let (data, bytes) = match fs::read(path) {
            Ok(bytes) => (
                serde_json::from_slice(&bytes).map_err(|err| err.to_string())?,
                bytes.len(),
            ),
            Err(err) if err.kind() == io::ErrorKind::NotFound => (
                SavedHistory {
                    recording: true,
                    visits: Vec::new(),
                    icons: HashMap::new(),
                },
                0,
            ),
            Err(err) => return Err(err.to_string()),
        };
        Ok(Self {
            data,
            bytes,
            write_failed: false,
        })
    }

    fn save(&mut self, path: &Path, data: SavedHistory) -> Result<(), String> {
        let json = serde_json::to_string(&data).map_err(|err| err.to_string())?;
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|err| err.to_string())?;
        }
        atomic_file::write_text_or_create(path, &json).map_err(|err| err.to_string())?;
        self.bytes = json.len();
        self.data = data;
        Ok(())
    }

    fn snapshot(&self) -> Snapshot {
        Snapshot {
            recording: self.data.recording,
            bytes: self.bytes,
            write_failed: self.write_failed,
            visits: self.data.visits.iter().rev().cloned().collect(),
            icons: self.data.icons.clone(),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    recording: bool,
    bytes: usize,
    write_failed: bool,
    visits: Vec<Visit>,
    icons: HashMap<String, String>,
}

struct BrowserHistory {
    path: PathBuf,
    file: Mutex<Result<HistoryFile, String>>,
    recording: AtomicBool,
    generation: AtomicU64,
    pages: Mutex<HashMap<String, String>>,
    icon_client: reqwest::Client,
}

pub fn initialize(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let path = app
        .path()
        .app_local_data_dir()?
        .join("browser-history.json");
    let file = HistoryFile::open(&path);
    let recording = file.as_ref().is_ok_and(|file| file.data.recording);
    app.manage(BrowserHistory {
        path,
        file: Mutex::new(file),
        recording: AtomicBool::new(recording),
        generation: AtomicU64::new(0),
        pages: Mutex::new(HashMap::new()),
        icon_client: icon::client()?,
    });
    Ok(())
}

impl BrowserHistory {
    fn with_file<T>(
        &self,
        action: impl FnOnce(&mut HistoryFile) -> Result<T, String>,
    ) -> Result<T, String> {
        let mut file = self.file.lock().map_err(|err| err.to_string())?;
        if file.is_err() {
            *file = HistoryFile::open(&self.path);
            if let Ok(file) = file.as_ref() {
                self.recording.store(file.data.recording, Ordering::Release);
            }
        }
        action(file.as_mut().map_err(|err| err.clone())?)
    }

    fn accepts(&self, generation: u64) -> bool {
        self.recording.load(Ordering::Acquire)
            && self.generation.load(Ordering::Acquire) == generation
    }
}

#[derive(Deserialize)]
struct PageMetadata {
    url: String,
    title: String,
    icon: Option<String>,
    reload: bool,
}

pub fn page_loaded(webview: &Webview, url: &Url) {
    capture(webview, url, false);
}

fn capture(webview: &Webview, url: &Url, revisit: bool) {
    if !webview.label().starts_with("search-")
        || url.scheme() != "https"
        || url.host_str().is_none()
        || url.as_str().len() > 32 * 1024
    {
        return;
    }
    let app = webview.app_handle();
    let Some(history) = app.try_state::<BrowserHistory>() else {
        return;
    };
    let generation = history.generation.load(Ordering::Acquire);
    let Ok(mut pages) = history.pages.lock() else {
        return;
    };
    let label = webview.label();
    if !pages.contains_key(label) {
        let live = app.webviews();
        pages.retain(|label, _| live.contains_key(label));
    }
    let previous = pages.insert(label.to_owned(), url.to_string());
    drop(pages);
    if (!revisit && previous.is_none() && label.ends_with("-restore"))
        || !history.accepts(generation)
    {
        return;
    }

    let same_url = previous.as_deref() == Some(url.as_str());
    let mut stored_url = url.clone();
    let _ = stored_url.set_username("");
    let _ = stored_url.set_password(None);
    let visit = Visit {
        id: Uuid::new_v4(),
        visited_at: Utc::now(),
        url: stored_url.to_string(),
        title: String::new(),
        icon: None,
    };
    let actual_url = url.clone();
    let app = app.clone();
    let submit = move |result: String| {
        let metadata = serde_json::from_str::<PageMetadata>(&result)
            .ok()
            .filter(|meta| Url::parse(&meta.url).is_ok_and(|url| url == actual_url));
        if !revisit && metadata.as_ref().map_or(same_url, |meta| meta.reload) {
            return;
        }
        let mut visit = visit.clone();
        let icon = metadata.and_then(|meta| {
            visit.title = meta.title.trim().chars().take(1024).collect();
            icon::Icon::from_page(&stored_url, meta.icon.as_deref())
        });
        async_runtime::spawn(save_visit(app.clone(), generation, visit, icon));
    };
    if webview
        .eval_with_callback(PAGE_METADATA, submit.clone())
        .is_err()
    {
        submit(String::new());
    }
}

async fn save_visit(app: AppHandle, generation: u64, mut visit: Visit, icon: Option<icon::Icon>) {
    let writer = app.clone();
    let pending_icon = async_runtime::spawn_blocking(move || {
        let history = writer.state::<BrowserHistory>();
        let result = history.with_file(|file| {
            if !history.accepts(generation) {
                return Ok((false, None));
            }
            let mut data = file.data.clone();
            let download = match icon {
                Some(icon::Icon::Inline(data_url)) => {
                    let key = data
                        .icons
                        .iter()
                        .find(|(_, existing)| **existing == data_url)
                        .map(|(key, _)| key.clone())
                        .unwrap_or_else(|| Uuid::new_v4().to_string());
                    data.icons.entry(key.clone()).or_insert(data_url);
                    visit.icon = Some(key);
                    None
                }
                Some(icon::Icon::Remote(url)) => {
                    visit.icon = Some(url.to_string());
                    (!data.icons.contains_key(url.as_str())).then_some(url)
                }
                None => None,
            };
            let index = data
                .visits
                .partition_point(|entry| entry.visited_at <= visit.visited_at);
            data.visits.insert(index, visit);
            let saved = file.save(&history.path, data);
            file.write_failed = saved.is_err();
            saved.map(|()| (true, download))
        });
        match result {
            Ok((true, download)) => {
                let _ = writer.emit_to("main", CHANGED, ());
                download
            }
            Ok((false, _)) => None,
            Err(_) => {
                let _ = writer.emit_to("main", CHANGED, ());
                None
            }
        }
    })
    .await;

    let Ok(Some(url)) = pending_icon else { return };
    let history = app.state::<BrowserHistory>();
    if !history.accepts(generation) {
        return;
    }
    let key = url.to_string();
    let Some(data_url) = icon::download(&history.icon_client, url).await else {
        return;
    };
    let _ = async_runtime::spawn_blocking(move || {
        let history = app.state::<BrowserHistory>();
        let changed = history.with_file(|file| {
            if !history.accepts(generation)
                || file.data.icons.contains_key(&key)
                || !file
                    .data
                    .visits
                    .iter()
                    .any(|visit| visit.icon.as_ref() == Some(&key))
            {
                return Ok(false);
            }
            let mut data = file.data.clone();
            data.icons.insert(key, data_url);
            file.save(&history.path, data).map(|()| true)
        });
        if matches!(changed, Ok(true)) {
            let _ = app.emit_to("main", CHANGED, ());
        }
    })
    .await;
}

async fn from_main<T: Send + 'static>(
    caller: Webview,
    action: impl FnOnce(&BrowserHistory, &mut HistoryFile) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    browser::parent_only(&caller)?;
    let app = caller.app_handle().clone();
    async_runtime::spawn_blocking(move || {
        let history = app.state::<BrowserHistory>();
        history.with_file(|file| action(&history, file))
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn browser_history_snapshot(caller: Webview) -> Result<Snapshot, String> {
    from_main(caller, |_, file| Ok(file.snapshot())).await
}

#[tauri::command]
pub async fn browser_history_delete(
    caller: Webview,
    ids: Option<Vec<String>>,
) -> Result<Snapshot, String> {
    // A null ID list means clear the entire log. An empty array deletes nothing.
    from_main(caller, move |history, file| {
        let mut data = file.data.clone();
        if let Some(ids) = ids {
            let ids: HashSet<_> = ids
                .iter()
                .filter_map(|id| Uuid::parse_str(id).ok())
                .collect();
            data.remove_visits(&ids);
            if data.visits.len() != file.data.visits.len() {
                file.save(&history.path, data)?;
            }
        } else {
            data.visits.clear();
            data.icons.clear();
            file.save(&history.path, data)?;
            history.generation.fetch_add(1, Ordering::AcqRel);
        }
        Ok(file.snapshot())
    })
    .await
}

#[tauri::command]
pub async fn browser_history_set_recording(
    caller: Webview,
    enabled: bool,
) -> Result<Snapshot, String> {
    from_main(caller, move |history, file| {
        if file.data.recording != enabled {
            let mut data = file.data.clone();
            data.recording = enabled;
            file.save(&history.path, data)?;
            history.generation.fetch_add(1, Ordering::AcqRel);
            history.recording.store(enabled, Ordering::Release);
        }
        Ok(file.snapshot())
    })
    .await
}

#[tauri::command]
pub async fn browser_history_revisit(caller: Webview, label: String) -> Result<(), String> {
    browser::parent_only(&caller)?;
    let child = browser::child(caller.app_handle(), &label)?;
    let url = child.url().map_err(|err| err.to_string())?;
    capture(&child, &url, true);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deleting_one_visit_preserves_repeat_visits_and_shared_icons_on_disk() {
        let root = std::env::temp_dir().join(format!("typenap-browser-history-{}", Uuid::new_v4()));
        let path = root.join("browser-history.json");
        let mut file = HistoryFile::open(&path).unwrap();
        let first = Visit {
            id: Uuid::new_v4(),
            visited_at: Utc::now(),
            url: "https://example.com/page".into(),
            title: "Example".into(),
            icon: Some("favicon".into()),
        };
        let repeat = Visit {
            id: Uuid::new_v4(),
            ..first.clone()
        };
        let mut data = file.data.clone();
        data.visits.extend([first.clone(), repeat.clone()]);
        data.icons
            .insert("favicon".into(), "data:image/png;base64,aWNvbg==".into());
        file.save(&path, data).unwrap();

        let mut reopened = HistoryFile::open(&path).unwrap();
        assert_eq!(reopened.bytes as u64, fs::metadata(&path).unwrap().len());
        assert_eq!(reopened.snapshot().visits[0].id, repeat.id);
        let mut data = reopened.data.clone();
        data.remove_visits(&HashSet::from([first.id]));
        reopened.save(&path, data).unwrap();

        let mut reopened = HistoryFile::open(&path).unwrap();
        assert_eq!(reopened.data.visits.len(), 1);
        assert_eq!(reopened.data.visits[0].id, repeat.id);
        assert!(reopened.data.icons.contains_key("favicon"));
        let mut data = reopened.data.clone();
        data.remove_visits(&HashSet::from([repeat.id]));
        reopened.save(&path, data).unwrap();

        let cleared = HistoryFile::open(&path).unwrap();
        assert!(cleared.data.visits.is_empty());
        assert!(cleared.data.icons.is_empty());
        fs::remove_dir_all(root).unwrap();
    }
}
