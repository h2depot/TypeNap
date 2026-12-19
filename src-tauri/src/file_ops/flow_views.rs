//! IPC for the internal story view record. Ordinary content lists omit it.
use super::{
    backup_manager, content_path,
    contents_info::{ContentType, ContentsInfo, CreateContentsInput},
    document_manager::SaveDocumentError,
    file_manager,
    json_document::{
        flow_views::{self, FlowViewsDocument},
        storage, JsonDocumentSpec,
    },
};
use crate::utils::path_gate;
use serde::Serialize;
use serde_json::{json, Value};
use std::path::Path;

#[derive(Serialize)]
pub struct FlowSaveResult {
    revision: u64,
    warning: Option<String>,
}

fn find(library: &Path, story: &str) -> Result<Option<ContentsInfo>, String> {
    if !path_gate::story_dir(library, story)?.is_dir() {
        return Err("Story no longer exists".into());
    }
    let mut records = content_path::list(library, story)?
        .into_iter()
        .filter(|info| info.content_type == ContentType::FlowViews);
    let first = records.next();
    if records.next().is_some() {
        return Err("Duplicate flow view records".into());
    }
    Ok(first)
}
fn read(library: &Path, info: &ContentsInfo) -> Result<Value, String> {
    let mut value = storage::load::<FlowViewsDocument>(|| Ok(library.to_path_buf()), info)?;
    FlowViewsDocument::validate(ContentType::FlowViews, &value)?;
    flow_views::rebind(library, &info.story_name, &mut value)?;
    Ok(value)
}
pub(crate) fn load_at(library: &Path, story: &str) -> Result<Option<Value>, String> {
    let _guard = backup_manager::CONTENT_WRITE_LOCK
        .lock()
        .map_err(|e| e.to_string())?;
    find(library, story)?
        .map(|info| read(library, &info))
        .transpose()
}
pub(crate) fn save_at(
    library: &Path,
    story: &str,
    expected_revision: u64,
    views: Value,
) -> Result<FlowSaveResult, SaveDocumentError> {
    save_workspace_at(library, story, expected_revision, views, None)
}

pub(crate) fn save_workspace_at(
    library: &Path,
    story: &str,
    expected_revision: u64,
    views: Value,
    navigation: Option<Value>,
) -> Result<FlowSaveResult, SaveDocumentError> {
    let prep = |message| SaveDocumentError::Preparation { message };
    let guard = backup_manager::CONTENT_WRITE_LOCK
        .lock()
        .map_err(|e| prep(e.to_string()))?;
    let info = find(library, story).map_err(prep)?;
    let current = info
        .as_ref()
        .map(|info| read(library, info))
        .transpose()
        .map_err(prep)?;
    if current
        .as_ref()
        .map(|v| v["revision"].as_u64().unwrap())
        .unwrap_or(0)
        != expected_revision
    {
        return Err(prep(
            "View data changed elsewhere. Reload before saving.".into(),
        ));
    }
    let revision = expected_revision
        .checked_add(1)
        .filter(|r| *r <= 9_007_199_254_740_991)
        .ok_or_else(|| prep("View revision limit reached".into()))?;
    let mut value = json!({"schemaVersion":1,"revision":revision,"views":views});
    // Old clients may save views without supplying navigation. Preserve it.
    value["navigation"] = navigation.or_else(|| current.as_ref().and_then(|v| v.get("navigation").cloned()))
        .unwrap_or_else(|| json!([]));
    FlowViewsDocument::validate(ContentType::FlowViews, &value).map_err(prep)?;
    flow_views::rebind(library, story, &mut value).map_err(prep)?;
    let result = if let Some(info) = info {
        storage::save_locked::<FlowViewsDocument>(library, &info, value, &guard)
    } else {
        storage::create_prepared::<FlowViewsDocument>(
            library,
            CreateContentsInput {
                story_name: story.into(),
                name: "__flow_views".into(),
                content_type: ContentType::FlowViews,
            },
            value,
            &guard,
        )
        .map(|_| ())
    };
    match result {
        Ok(()) => Ok(FlowSaveResult {
            revision,
            warning: None,
        }),
        Err(error @ (SaveDocumentError::Backup { .. } | SaveDocumentError::Metadata { .. })) => {
            Ok(FlowSaveResult {
                revision,
                warning: Some(serde_json::to_string(&error).unwrap()),
            })
        }
        Err(error) => Err(error),
    }
}
#[tauri::command]
pub async fn load_flow_views(
    app: tauri::AppHandle,
    story_name: String,
) -> Result<Option<Value>, String> {
    load_at(&file_manager::get_library_path(&app)?, &story_name)
}
#[tauri::command]
pub async fn save_flow_views(
    app: tauri::AppHandle,
    story_name: String,
    expected_revision: u64,
    views: Value,
    navigation: Option<Value>,
) -> Result<FlowSaveResult, SaveDocumentError> {
    let library = file_manager::get_library_path(&app)
        .map_err(|message| SaveDocumentError::Preparation { message })?;
    match navigation {
        Some(navigation) => save_workspace_at(&library, &story_name, expected_revision, views, Some(navigation)),
        None => save_at(&library, &story_name, expected_revision, views),
    }
}

#[cfg(test)]
mod tests;
