//! Persistence order is owned here, not by a document kind.
use super::JsonDocumentSpec;
use crate::{
    file_ops::{
        atomic_file, backup_manager, content_path,
        contents_info::{ContentsInfo, CreateContentsInput},
        document_manager::SaveDocumentError,
        document_name, file_manager, image_rename,
    },
    utils::path_gate,
};
use serde_json::Value;
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};

// Resolving the library inside the operation keeps path lookup under the write
// lock and lets tests run the same production path against an isolated library.
pub(crate) fn create<S: JsonDocumentSpec>(
    library: impl FnOnce() -> Result<PathBuf, String>,
    input: CreateContentsInput,
    template_ids: &[String],
) -> Result<ContentsInfo, String> {
    let _write_guard = backup_manager::CONTENT_WRITE_LOCK
        .lock()
        .map_err(|e| e.to_string())?;
    S::check_kind(input.content_type)?;
    let library = library()?;
    let app_data = app_data(&library)?;
    let name = input.name.trim();
    let initial = S::initial_data(app_data, input.content_type, name, template_ids)?;
    let info = create_file(&library, input, initial)?;
    backup_manager::create_backup_at(&library, &app_data.join("Backup/Alive"), &info)?;
    file_manager::sync_story_info_in_library(&library, &info.story_name, true)?;
    Ok(info)
}

fn create_file(
    library: &Path,
    input: CreateContentsInput,
    initial: Value,
) -> Result<ContentsInfo, String> {
    let name = input.name.trim();
    let info = {
        let _guard = document_name::CREATION_LOCK
            .lock()
            .map_err(|e| e.to_string())?;
        path_gate::validate_name(name)?;
        let story = path_gate::story_dir(&library, &input.story_name)?;
        if content_path::list(&library, &input.story_name)?
            .iter()
            .any(|item| {
                (item.content_type == crate::file_ops::contents_info::ContentType::FlowViews)
                    == (input.content_type
                        == crate::file_ops::contents_info::ContentType::FlowViews)
                    && item.name.trim().to_lowercase() == name.to_lowercase()
            })
        {
            return Err("Content already exists".into());
        }
        let info = ContentsInfo {
            story_name: input.story_name.clone(),
            name: name.into(),
            access_id: uuid::Uuid::new_v4().to_string(),
            content_type: input.content_type,
        };
        let path = story.join(content_path::file_name(
            info.content_type,
            &info.name,
            &info.access_id,
        )?);
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
            .map_err(|e| e.to_string())?;
        let written = file
            .write_all(
                serde_json::to_string_pretty(&initial)
                    .map_err(|e| e.to_string())?
                    .as_bytes(),
            )
            .and_then(|_| file.sync_all());
        drop(file);
        if let Err(error) = written {
            fs::remove_file(&path)
                .map_err(|cleanup| format!("{error}; creation cleanup failed: {cleanup}"))?;
            return Err(error.to_string());
        }
        info
    };
    Ok(info)
}

// The caller owns the same write guard across revision checking and publication.
pub(crate) fn create_prepared<S: JsonDocumentSpec>(
    library: &Path,
    input: CreateContentsInput,
    mut content: Value,
    _guard: &std::sync::MutexGuard<'_, ()>,
) -> Result<ContentsInfo, SaveDocumentError> {
    let prep = |message| SaveDocumentError::Preparation { message };
    S::check_kind(input.content_type).map_err(prep)?;
    let app_data = app_data(library).map_err(prep)?;
    S::normalize(app_data, &mut content).map_err(prep)?;
    S::validate(input.content_type, &content).map_err(prep)?;
    let info = create_file(library, input, content).map_err(prep)?;
    backup_manager::create_backup_at(library, &app_data.join("Backup/Alive"), &info)
        .map_err(|message| SaveDocumentError::Backup { message })?;
    file_manager::sync_story_info_in_library(library, &info.story_name, true)
        .map_err(|message| SaveDocumentError::Metadata { message })?;
    Ok(info)
}

pub(crate) fn load<S: JsonDocumentSpec>(
    library: impl FnOnce() -> Result<PathBuf, String>,
    info: &ContentsInfo,
) -> Result<Value, String> {
    let library = library()?;
    let content = fs::read_to_string(resolve::<S>(&library, info)?).map_err(|e| e.to_string())?;
    let mut value = serde_json::from_str(&content).map_err(|e| e.to_string())?;
    if let Some(app_data) = library.parent() {
        S::normalize(app_data, &mut value)?;
    }
    Ok(value)
}

pub(crate) fn save<S: JsonDocumentSpec>(
    library: impl FnOnce() -> Result<PathBuf, String>,
    info: &ContentsInfo,
    content: Value,
) -> Result<(), SaveDocumentError> {
    let preparation = |message| SaveDocumentError::Preparation { message };
    let _guard = backup_manager::CONTENT_WRITE_LOCK
        .lock()
        .map_err(|e| preparation(e.to_string()))?;
    let library = library().map_err(preparation)?;
    save_locked::<S>(&library, info, content, &_guard)
}

pub(crate) fn save_locked<S: JsonDocumentSpec>(
    library: &Path,
    info: &ContentsInfo,
    mut content: Value,
    _guard: &std::sync::MutexGuard<'_, ()>,
) -> Result<(), SaveDocumentError> {
    let preparation = |message| SaveDocumentError::Preparation { message };
    let app_data = app_data(&library).map_err(preparation)?;
    image_rename::recover(app_data).map_err(preparation)?;
    S::normalize(app_data, &mut content).map_err(preparation)?;
    S::validate(info.content_type, &content).map_err(preparation)?;
    let path = resolve::<S>(&library, info).map_err(preparation)?;
    let json = serde_json::to_string_pretty(&content).map_err(|e| preparation(e.to_string()))?;
    let backup = app_data.join("Backup/Alive");
    backup_manager::create_backup_at(&library, &backup, info).map_err(preparation)?;
    atomic_file::write_text(&path, &json).map_err(|error| SaveDocumentError::AtomicWrite {
        stage: error.stage(),
        message: error.to_string(),
    })?;
    backup_manager::record_current_at(&library, &backup, info)
        .map_err(|message| SaveDocumentError::Backup { message })?;
    file_manager::sync_story_info_in_library(&library, &info.story_name, true)
        .map_err(|message| SaveDocumentError::Metadata { message })?;
    Ok(())
}

pub(crate) fn rename<S: JsonDocumentSpec>(
    library: impl FnOnce() -> Result<PathBuf, String>,
    info: &ContentsInfo,
    new_title: &str,
) -> Result<(), String> {
    let _write_guard = backup_manager::CONTENT_WRITE_LOCK
        .lock()
        .map_err(|e| e.to_string())?;
    let library = library()?;
    let _guard = document_name::CREATION_LOCK
        .lock()
        .map_err(|e| e.to_string())?;
    let old = resolve::<S>(&library, info)?;
    let (old_path, new_path) = content_path::renamed_path(&library, info, new_title)?;
    if old_path != new_path {
        fs::rename(old_path, new_path).map_err(|e| e.to_string())?;
    }
    let new = resolve::<S>(&library, info)?;
    if old != new {
        backup_manager::rename_backup_files(
            &app_data(&library)?.join("Backup/Alive"),
            info,
            old.file_stem()
                .and_then(|s| s.to_str())
                .ok_or("Invalid JSON file name")?,
            new.file_stem()
                .and_then(|s| s.to_str())
                .ok_or("Invalid JSON file name")?,
        )?;
    }
    file_manager::sync_story_info_in_library(&library, &info.story_name, true)?;
    Ok(())
}

fn resolve<S: JsonDocumentSpec>(library: &Path, info: &ContentsInfo) -> Result<PathBuf, String> {
    S::check_kind(info.content_type)?;
    content_path::resolve(library, info)
}

fn app_data(library: &Path) -> Result<&Path, String> {
    library
        .parent()
        .ok_or_else(|| "Invalid library root".into())
}
