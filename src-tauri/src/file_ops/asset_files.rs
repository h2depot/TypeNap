use super::{asset_extensions, asset_storage, atomic_file::move_no_replace, image_manager};
use crate::utils::title::validate_file_name;
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{self, Read},
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager};
use tauri_plugin_fs::FsExt;
use tauri_plugin_opener::OpenerExt;
use uuid::Uuid;

#[derive(Serialize)]
pub struct AssetFile {
    pub(crate) name: String,
    size: u64,
    collection: AssetCollection,
}

impl AssetFile {
    fn new(name: String, size: u64) -> Self {
        let collection = AssetCollection::for_file_name(&name);
        Self {
            name,
            size,
            collection,
        }
    }
}

#[derive(Clone, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum AssetCollection {
    Images,
    Files,
    OtherFiles,
}

impl AssetCollection {
    pub(crate) fn for_file_name(name: &str) -> Self {
        if asset_extensions::matches(Path::new(name), asset_extensions::DOCUMENT_EXTENSIONS) {
            Self::Files
        } else {
            Self::OtherFiles
        }
    }
}

#[derive(Clone, Deserialize, Serialize)]
pub struct AssetImport {
    pub(crate) name: String,
    pub(crate) collection: AssetCollection,
}

fn app_data(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|error| error.to_string())
}

fn files_directory(app_data: &Path, create: bool) -> io::Result<PathBuf> {
    let directory = asset_storage::user_files(app_data);
    if create {
        fs::create_dir_all(app_data)?;
    }
    let mut parent = app_data.canonicalize()?;
    for component in directory
        .strip_prefix(app_data)
        .expect("asset directory is in app data")
    {
        let child = parent.join(component);
        if create {
            match fs::create_dir(&child) {
                Ok(()) => {}
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
                Err(error) => return Err(error),
            }
        }
        let resolved = child.canonicalize()?;
        if resolved != child || !fs::symlink_metadata(&child)?.is_dir() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Invalid asset directory",
            ));
        }
        parent = resolved;
    }
    Ok(parent)
}

fn file_info(path: &Path) -> Result<AssetFile, String> {
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or("Invalid file name")?;
    let metadata = fs::symlink_metadata(path).map_err(|error| error.to_string())?;
    if !metadata.is_file() {
        return Err("Expected a regular asset file".into());
    }
    Ok(AssetFile::new(name.into(), metadata.len()))
}

fn asset_path(app_data: &Path, name: &str) -> Result<PathBuf, String> {
    validate_file_name(name)?;
    let path = files_directory(app_data, false)
        .map_err(|error| error.to_string())?
        .join(name);
    file_info(&path)?;
    Ok(path)
}

#[tauri::command]
pub async fn list_asset_files(app: AppHandle) -> Result<Vec<AssetFile>, String> {
    list_files(&app_data(&app)?)
}

#[tauri::command]
pub async fn read_asset_preview(app: AppHandle, name: String) -> Result<tauri::ipc::Response, String> {
    const MAX_PREVIEW_BYTES: u64 = 64 * 1024 * 1024;
    let app_data = app_data(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let path = asset_path(&app_data, &name)?;
        let mut options = fs::OpenOptions::new();
        options.read(true);
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            use windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT;
            options.custom_flags(FILE_FLAG_OPEN_REPARSE_POINT);
        }
        #[cfg(any(target_os = "linux", target_os = "macos"))]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
        }
        let file = options.open(path).map_err(|error| error.to_string())?;
        let metadata = file.metadata().map_err(|error| error.to_string())?;
        if !metadata.is_file() {
            return Err("Expected a regular asset file".into());
        }
        if metadata.len() > MAX_PREVIEW_BYTES {
            return Err("asset-preview-too-large".into());
        }

        let mut bytes = Vec::new();
        file.take(MAX_PREVIEW_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|error| error.to_string())?;
        if bytes.len() as u64 > MAX_PREVIEW_BYTES {
            return Err("asset-preview-too-large".into());
        }
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|error| error.to_string())?
}

fn list_files(app_data: &Path) -> Result<Vec<AssetFile>, String> {
    let directory = match files_directory(app_data, false) {
        Ok(directory) => directory,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error.to_string()),
    };
    let mut files = Vec::new();
    for entry in fs::read_dir(directory).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        if !entry
            .file_type()
            .map_err(|error| error.to_string())?
            .is_file()
        {
            continue;
        }
        let path = entry.path();
        match file_info(&path) {
            Ok(file) if validate_file_name(&file.name).is_ok() => files.push(file),
            // A file can be moved or deleted after read_dir yields its entry.
            _ => continue,
        }
    }
    Ok(files)
}

#[tauri::command]
pub async fn import_asset_file(app: AppHandle, source: PathBuf) -> Result<AssetImport, String> {
    if !source.is_absolute() || !app.fs_scope().is_allowed(&source) {
        return Err("Select the file using the file picker".into());
    }
    let app_data = app_data(&app)?;
    tauri::async_runtime::spawn_blocking(move || import_asset(&app_data, &source))
        .await
        .map_err(|error| error.to_string())?
}

pub(crate) fn import_asset(app_data: &Path, source: &Path) -> Result<AssetImport, String> {
    if image_manager::is_supported_image_file(source) {
        let image = image_manager::import_image(app_data, source)?;
        Ok(AssetImport {
            name: image.name,
            collection: AssetCollection::Images,
        })
    } else {
        let file = import_file(app_data, source)?;
        Ok(AssetImport {
            name: file.name,
            collection: file.collection,
        })
    }
}

fn import_file(app_data: &Path, source: &Path) -> Result<AssetFile, String> {
    let name = source
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or("Invalid file name")?;
    validate_file_name(name)?;
    if !fs::metadata(source)
        .map_err(|error| error.to_string())?
        .is_file()
    {
        return Err("Select a regular file".into());
    }
    let directory = files_directory(app_data, true).map_err(|error| error.to_string())?;
    let staging = directory.join(format!(".import-{}", Uuid::new_v4()));
    fs::create_dir(&staging).map_err(|error| error.to_string())?;
    let temporary = staging.join("file");
    let result = (|| {
        let size = fs::copy(source, &temporary)?;
        #[cfg(windows)]
        {
            // CopyFile preserves the source's attributes. Keep the managed copy deletable.
            let mut permissions = fs::metadata(&temporary)?.permissions();
            if permissions.readonly() {
                permissions.set_readonly(false);
                fs::set_permissions(&temporary, permissions)?;
            }
        }
        let mut target = directory.join(name);
        for number in 1u64.. {
            match move_no_replace(&temporary, &target) {
                Ok(()) => {
                    let name = target
                        .file_name()
                        .expect("target has a file name")
                        .to_string_lossy()
                        .into_owned();
                    return Ok(AssetFile::new(name, size));
                }
                Err(error)
                    if error.kind() == io::ErrorKind::AlreadyExists
                        || target.symlink_metadata().is_ok() =>
                {
                    target = directory.join(numbered_name(name, number));
                }
                Err(error) => return Err(error),
            }
        }
        unreachable!("numbering loop is unbounded")
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    let _ = fs::remove_dir(&staging);
    result.map_err(|error| error.to_string())
}

fn numbered_name(name: &str, number: u64) -> String {
    let path = Path::new(name);
    let stem = path
        .file_stem()
        .and_then(|part| part.to_str())
        .unwrap_or(name);
    let extension = path
        .extension()
        .and_then(|part| part.to_str())
        .map_or(String::new(), |ext| format!(".{ext}"));
    let suffix = format!(" ({number}){extension}");
    format!("{stem}{suffix}")
}

#[tauri::command]
pub async fn open_asset_file(app: AppHandle, name: String) -> Result<(), String> {
    let app_data = app_data(&app)?;
    asset_path(&app_data, &name)?;
    // Pass a shell path instead of the verbatim path returned by Windows canonicalization.
    let path = asset_storage::user_files(&app_data).join(name);
    app.opener()
        .open_path(path.to_str().ok_or("Invalid file path")?, None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn rename_asset_file(
    app: AppHandle,
    name: String,
    new_name: String,
) -> Result<AssetFile, String> {
    rename_file(&app_data(&app)?, &name, &new_name)
}

fn rename_file(app_data: &Path, name: &str, new_name: &str) -> Result<AssetFile, String> {
    validate_file_name(new_name)?;
    let source = asset_path(app_data, name)?;
    let target = source.with_file_name(new_name);
    if source != target {
        if target
            .canonicalize()
            .is_ok_and(|target| source.canonicalize().is_ok_and(|source| source == target))
            && fs::symlink_metadata(&target).is_ok_and(|entry| entry.is_file())
        {
            // Case-only rename on a case-insensitive filesystem.
            fs::rename(&source, &target)
        } else {
            move_no_replace(&source, &target)
        }
        .map_err(|error| error.to_string())?;
    }
    file_info(&target)
}

#[tauri::command]
pub async fn delete_asset_file(app: AppHandle, name: String) -> Result<(), String> {
    fs::remove_file(asset_path(&app_data(&app)?, &name)?).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn import_list_rename_and_delete_manage_the_copy_only() {
        let root = std::env::temp_dir().join(format!("typenap-asset-test-{}", Uuid::new_v4()));
        fs::create_dir(&root).unwrap();
        let app_data = root.join("data");
        assert!(list_files(&app_data).unwrap().is_empty());

        let source = root.join("資料.pdf");
        fs::write(&source, b"original").unwrap();
        let original = import_file(&app_data, &source).unwrap();
        assert_eq!(original.name, "資料.pdf");
        assert_eq!(original.size, 8);
        assert!(original.collection == AssetCollection::Files);
        fs::write(&source, b"second version").unwrap();
        let duplicate = import_file(&app_data, &source).unwrap();
        assert_eq!(duplicate.name, "資料 (1).pdf");

        assert!(rename_file(&app_data, &duplicate.name, &original.name).is_err());
        assert!(rename_file(&app_data, &duplicate.name, "../資料.pdf").is_err());
        let renamed = rename_file(&app_data, &duplicate.name, "資料・追補.bin").unwrap();
        assert!(renamed.collection == AssetCollection::OtherFiles);
        let path = asset_path(&app_data, &renamed.name).unwrap();
        assert!(asset_storage::is_managed_file(
            &app_data,
            &asset_storage::user_files(&app_data).join(&renamed.name)
        ));
        assert_eq!(fs::read(&path).unwrap(), b"second version");
        assert_eq!(
            fs::read(asset_path(&app_data, &original.name).unwrap()).unwrap(),
            b"original"
        );
        let listed = list_files(&app_data).unwrap();
        assert_eq!(listed.len(), 2);
        assert!(listed.iter().any(
            |file| file.name == renamed.name && file.collection == AssetCollection::OtherFiles
        ));
        assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 2);

        fs::remove_file(path).unwrap();
        assert_eq!(list_files(&app_data).unwrap().len(), 1);
        assert_eq!(fs::read(source).unwrap(), b"second version");
        fs::remove_dir_all(root).unwrap();
    }
}
