//! Stable Tauri command boundary for the existing JSON editor.
use super::{
    contents_info::{ContentsInfo, CreateContentsInput},
    document_manager::SaveDocumentError,
    file_manager,
    json_document::{object::ObjectDocument, storage},
};
use serde_json::Value;

#[tauri::command]
pub async fn create_document_json(
    app: tauri::AppHandle,
    input: CreateContentsInput,
    template_ids: Option<Vec<String>>,
) -> Result<ContentsInfo, String> {
    storage::create::<ObjectDocument>(
        || file_manager::get_library_path(&app),
        input,
        &template_ids.unwrap_or_default(),
    )
}

#[tauri::command]
pub async fn load_json(
    app: tauri::AppHandle,
    contents_info: ContentsInfo,
) -> Result<Value, String> {
    storage::load::<ObjectDocument>(|| file_manager::get_library_path(&app), &contents_info)
}

#[tauri::command]
pub async fn save_json_content(
    app: tauri::AppHandle,
    contents_info: ContentsInfo,
    content: Value,
) -> Result<(), SaveDocumentError> {
    storage::save::<ObjectDocument>(
        || file_manager::get_library_path(&app),
        &contents_info,
        content,
    )
}

#[tauri::command]
pub async fn save_json_title(
    app: tauri::AppHandle,
    contents_info: ContentsInfo,
    new_title: String,
) -> Result<(), String> {
    storage::rename::<ObjectDocument>(
        || file_manager::get_library_path(&app),
        &contents_info,
        &new_title,
    )
}
