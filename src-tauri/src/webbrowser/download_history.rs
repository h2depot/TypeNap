use super::downloads::DownloadResult;
use crate::file_ops::{asset_files::AssetCollection, atomic_file::write_text_or_create};
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Emitter, Manager, Webview};
use uuid::Uuid;

pub(crate) const FILE_NAME: &str = "browser-download-history.json";
const MAX_ENTRIES: usize = 500;
static HISTORY: Mutex<()> = Mutex::new(());

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum DownloadLocation {
    Local,
    Assets,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    id: Uuid,
    completed_at: i64,
    suggested_name: Option<String>,
    destination: Option<DownloadLocation>,
    result: DownloadResult,
}

fn path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|root| root.join(FILE_NAME))
        .map_err(|error| error.to_string())
}

fn read(path: &Path) -> Result<Vec<Entry>, String> {
    let bytes = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error.to_string()),
    };
    let mut entries: Vec<Entry> =
        serde_json::from_slice(&bytes).map_err(|error| error.to_string())?;
    for entry in &mut entries {
        if let DownloadResult::Imported(asset) = &mut entry.result {
            if asset.collection == AssetCollection::Files {
                asset.collection = AssetCollection::for_file_name(&asset.name);
            }
        }
    }
    Ok(entries)
}

fn append(path: &Path, entry: Entry) -> Result<(), String> {
    let _guard = HISTORY.lock().map_err(|error| error.to_string())?;
    let mut entries = read(path)?;
    entries.push(entry);
    entries.sort_by_key(|entry| entry.completed_at);
    if entries.len() > MAX_ENTRIES {
        entries.drain(..entries.len() - MAX_ENTRIES);
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let json = serde_json::to_string(&entries).map_err(|error| error.to_string())?;
    write_text_or_create(path, &json).map_err(|error| error.to_string())
}

pub(super) fn record(
    app: &AppHandle,
    result: DownloadResult,
    suggested_name: Option<String>,
    destination: Option<DownloadLocation>,
) {
    let entry = Entry {
        id: Uuid::new_v4(),
        completed_at: chrono::Utc::now().timestamp_millis(),
        suggested_name,
        destination,
        result,
    };
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let result = path(&app).and_then(|path| append(&path, entry));
        if let Err(error) = &result {
            eprintln!("Browser download history could not be saved: {error}");
        }
        let _ = app.emit_to(
            tauri::EventTarget::webview("main"),
            "browser-download-history-changed",
            result.is_err(),
        );
    });
}

#[tauri::command]
pub async fn browser_download_history(caller: Webview) -> Result<Vec<Entry>, String> {
    crate::browser::parent_only(&caller)?;
    let path = path(caller.app_handle())?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = HISTORY.lock().map_err(|error| error.to_string())?;
        let mut entries = read(&path)?;
        entries.reverse();
        Ok(entries)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::file_ops::asset_files::AssetImport;

    #[test]
    fn persists_both_destinations_and_keeps_the_latest_entries() {
        let root =
            std::env::temp_dir().join(format!("typenap-download-history-{}", Uuid::new_v4()));
        let path = root.join(FILE_NAME);
        assert!(read(&path).unwrap().is_empty());
        fs::create_dir_all(&root).unwrap();
        let mut old: Vec<_> = (0..MAX_ENTRIES)
            .map(|index| Entry {
                id: Uuid::new_v4(),
                completed_at: index as i64,
                suggested_name: None,
                destination: None,
                result: DownloadResult::Failed,
            })
            .collect();
        old[2].result = DownloadResult::Imported(AssetImport {
            name: "archive.zip".into(),
            collection: AssetCollection::Files,
        });
        fs::write(&path, serde_json::to_vec(&old).unwrap()).unwrap();

        let saved = root.join("notes (1).pdf");
        append(
            &path,
            Entry {
                id: Uuid::new_v4(),
                completed_at: MAX_ENTRIES as i64,
                suggested_name: Some("notes.pdf".into()),
                destination: Some(DownloadLocation::Local),
                result: DownloadResult::Saved {
                    path: saved.clone(),
                },
            },
        )
        .unwrap();
        append(
            &path,
            Entry {
                id: Uuid::new_v4(),
                completed_at: MAX_ENTRIES as i64 + 1,
                suggested_name: Some("cover.png".into()),
                destination: Some(DownloadLocation::Assets),
                result: DownloadResult::Imported(AssetImport {
                    name: "cover.png".into(),
                    collection: AssetCollection::Images,
                }),
            },
        )
        .unwrap();

        let entries = read(&path).unwrap();
        assert_eq!(entries.len(), MAX_ENTRIES);
        assert_eq!(entries[0].completed_at, 2);
        assert!(
            matches!(&entries[0].result, DownloadResult::Imported(asset) if asset.collection == AssetCollection::OtherFiles)
        );
        assert!(
            matches!(&entries[MAX_ENTRIES - 2].result, DownloadResult::Saved { path } if path == &saved)
        );
        assert!(
            matches!(&entries[MAX_ENTRIES - 1].result, DownloadResult::Imported(asset) if asset.name == "cover.png")
        );
        fs::remove_dir_all(root).unwrap();
    }
}
