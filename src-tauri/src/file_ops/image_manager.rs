use super::asset_storage::{self, IMAGE};
use serde::Serialize;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Manager;

const PRESET_IMAGES: &[(&str, &[u8])] = include!(concat!(env!("OUT_DIR"), "/preset_images.rs"));

#[derive(Serialize)]
pub struct ImageInfo {
    pub(crate) name: String,
    kind: String,
    path: String,
    created_at: Option<u64>,
    last_update: Option<u64>,
}

pub fn init_images(app: &tauri::AppHandle) -> Result<(), String> {
    let app_data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let _guard = super::backup_manager::CONTENT_WRITE_LOCK
        .lock()
        .map_err(|error| error.to_string())?;
    migrate_image_directory(&app_data)?;
    super::image_rename::redirects(&app_data)?;
    let image_path = IMAGE.root(&app_data);
    let preset_dir = image_path.join("presets");
    let user_dir = image_path.join("user");

    fs::create_dir_all(&preset_dir).map_err(|e| e.to_string())?;
    fs::create_dir_all(&user_dir).map_err(|e| e.to_string())?;

    install_preset_images(&preset_dir).map_err(|error| error.to_string())
}

fn install_preset_images(preset_dir: &Path) -> Result<(), super::atomic_file::AtomicWriteError> {
    for &(filename, bytes) in PRESET_IMAGES {
        if is_supported_image_file(Path::new(filename)) {
            super::atomic_file::write_bytes_if_missing(&preset_dir.join(filename), bytes)?;
        }
    }

    Ok(())
}

// Return the actual saved path, including any suffix needed for a name collision.
#[tauri::command]
pub fn add_user_image(app: tauri::AppHandle, img_path: PathBuf) -> Result<ImageInfo, String> {
    let app_data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    import_image(&app_data, &img_path)
}

pub(crate) fn import_image(app_data: &Path, img_path: &Path) -> Result<ImageInfo, String> {
    let _guard = super::backup_manager::CONTENT_WRITE_LOCK
        .lock()
        .map_err(|error| error.to_string())?;
    super::image_rename::recover(app_data)?;
    import_user_image(app_data, img_path)
}

fn import_user_image(app_data: &Path, img_path: &Path) -> Result<ImageInfo, String> {
    if !img_path.is_file() {
        return Err("Image file not found".into());
    }
    if !is_supported_image_file(img_path) {
        return Err("Unsupported image format (PNG, JPEG or WebP required)".into());
    }
    let img_name = img_path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or("Image file name must be valid Unicode")?;
    super::image_rename::validate_source_name(img_name)?;
    let user_dir = IMAGE.root(app_data).join("user");
    let mut new_path = user_dir.join(img_name);
    fs::create_dir_all(&user_dir).map_err(|e| e.to_string())?;
    let reserved =
        super::image_rename::import_name_reserved(app_data, &image_reference("user", img_name))?;
    if !reserved
        && new_path.exists()
        && fs::read(img_path).map_err(|e| e.to_string())?
            == fs::read(&new_path).map_err(|e| e.to_string())?
    {
        return Ok(user_image_info(&new_path));
    }
    if reserved || new_path.exists() {
        let stem = img_path.file_stem().unwrap_or_default().to_string_lossy();
        let extension = img_path.extension().unwrap_or_default().to_string_lossy();
        new_path = user_dir.join(format!("{stem}_{}.{extension}", uuid::Uuid::new_v4()));
    }
    // create_new also prevents concurrent imports from overwriting a file.
    let mut source = fs::File::open(img_path).map_err(|e| e.to_string())?;
    let mut target = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&new_path)
        .map_err(|e| e.to_string())?;
    if let Err(error) = std::io::copy(&mut source, &mut target).and_then(|_| target.sync_all()) {
        drop(target);
        let _ = fs::remove_file(&new_path);
        return Err(error.to_string());
    }
    Ok(user_image_info(&new_path))
}

fn user_image_info(path: &Path) -> ImageInfo {
    image_info(path, "user")
}

pub(super) fn image_reference(collection: &str, name: &str) -> String {
    format!("{}/{collection}/{name}", IMAGE.directory)
}

fn image_info(path: &Path, kind: &str) -> ImageInfo {
    let metadata = path.metadata().ok();
    let timestamp = |time: std::io::Result<SystemTime>| {
        time.ok()?
            .duration_since(UNIX_EPOCH)
            .ok()
            .map(|value| value.as_secs())
    };
    let name = path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    let collection = if kind == "preset" { "presets" } else { "user" };
    ImageInfo {
        path: image_reference(collection, &name),
        name,
        kind: kind.into(),
        created_at: metadata
            .as_ref()
            .and_then(|value| timestamp(value.created())),
        last_update: metadata
            .as_ref()
            .and_then(|value| timestamp(value.modified())),
    }
}

// Deletes an image from the user shared collection.
#[tauri::command]
pub fn delete_user_image(app: tauri::AppHandle, img_name: &str) -> Result<(), String> {
    let _guard = super::backup_manager::CONTENT_WRITE_LOCK
        .lock()
        .map_err(|error| error.to_string())?;
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    super::image_rename::recover(&app_data)?;
    super::image_rename::validate_source_name(img_name)?;
    let reference =
        super::image_rename::resolve_reference(&app_data, &image_reference("user", img_name))?;
    let target_path = app_data.join(asset_storage::ROOT).join(reference);
    if target_path.is_file() {
        fs::remove_file(target_path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

// Read-only preflight. The actual rename must be committed together with all
// reference updates; this command deliberately does not move or rewrite files.
#[tauri::command]
pub async fn plan_user_image_rename(
    app: tauri::AppHandle,
    img_name: String,
    new_name: String,
) -> Result<super::image_rename::ImageRenamePlan, String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = super::backup_manager::CONTENT_WRITE_LOCK
            .lock()
            .map_err(|error| error.to_string())?;
        super::image_rename::plan(&app_data, &img_name, &new_name)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn rename_user_image(
    app: tauri::AppHandle,
    img_name: String,
    new_name: String,
) -> Result<super::image_rename::ImageRenameResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri_plugin_store::StoreExt;
        let _guard = super::backup_manager::CONTENT_WRITE_LOCK
            .lock()
            .map_err(|error| error.to_string())?;
        let app_data = app
            .path()
            .app_data_dir()
            .map_err(|error| error.to_string())?;
        super::image_rename::recover(&app_data)
            .map_err(|error| format!("Image recovery is pending: {error}"))?;
        let settings = app
            .store("settings.json")
            .map_err(|error| error.to_string())?;
        settings
            .reload_ignore_defaults()
            .map_err(|error| error.to_string())?;
        super::image_rename::execute(&app_data, &img_name, &new_name, || {
            settings
                .reload_ignore_defaults()
                .map_err(|error| error.to_string())
        })
    })
    .await
    .map_err(|error| format!("Image recovery is pending: {error}"))?
}

#[tauri::command]
pub fn get_image_renames(app: tauri::AppHandle) -> Result<super::image_rename::Redirects, String> {
    super::image_rename::redirects(
        &app.path()
            .app_data_dir()
            .map_err(|error| error.to_string())?,
    )
}

// Returns all preset and user images.
#[tauri::command]
pub async fn get_whole_image_list(app: tauri::AppHandle) -> Result<Vec<ImageInfo>, String> {
    let app_data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = super::backup_manager::CONTENT_WRITE_LOCK
            .lock()
            .map_err(|error| error.to_string())?;
        let mut image_list = Vec::new();
        collect_image_list(&app_data, "presets", "preset", &mut image_list)?;
        collect_image_list(&app_data, "user", "user", &mut image_list)?;
        image_list.sort_by(|a, b| a.kind.cmp(&b.kind).then_with(|| a.name.cmp(&b.name)));
        Ok(image_list)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn collect_image_list(
    app_data: &Path,
    collection: &str,
    kind: &str,
    image_list: &mut Vec<ImageInfo>,
) -> Result<(), String> {
    for path in IMAGE
        .list_files(app_data, collection)
        .map_err(|e| e.to_string())?
    {
        if path
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| super::image_rename::validate_source_name(name).is_ok())
        {
            image_list.push(image_info(&path, kind));
        }
    }

    Ok(())
}

pub(crate) fn is_supported_image_file(path: &Path) -> bool {
    IMAGE.supports(path)
}

pub(super) fn migrate_image_directory(app_data: &Path) -> Result<(), String> {
    let legacy = app_data.join(IMAGE.directory);
    let destination = IMAGE.root(app_data);
    merge_image_directory(&app_data.join("BgImage"), &legacy)?;
    // Older rename journals contain paths relative to the original location.
    super::image_rename::recover_in(app_data, &legacy)?;
    super::image_rename::recover(app_data)?;
    fs::create_dir_all(app_data.join(asset_storage::ROOT)).map_err(|e| e.to_string())?;
    merge_image_directory(&legacy, &destination)
}

// A whole-directory move is atomic. If both directories exist, move each entry
// without replacing the destination so an interrupted merge can be retried.
fn merge_image_directory(source: &Path, target: &Path) -> Result<(), String> {
    match fs::symlink_metadata(source) {
        Ok(metadata) if metadata.is_dir() => {}
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(()),
        Ok(_) => {
            return Err(format!(
                "Expected an image directory at {}",
                source.display()
            ))
        }
        Err(error) => return Err(error.to_string()),
    }
    match fs::symlink_metadata(target) {
        Ok(metadata) if metadata.is_dir() => {}
        Err(error) if error.kind() == ErrorKind::NotFound => {
            return super::atomic_file::move_no_replace(source, target).map_err(|e| e.to_string());
        }
        Ok(_) => {
            return Err(format!(
                "Expected an image directory at {}",
                target.display()
            ))
        }
        Err(error) => return Err(error.to_string()),
    }

    for entry in fs::read_dir(source).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let from = entry.path();
        let to = target.join(entry.file_name());
        let kind = entry.file_type().map_err(|e| e.to_string())?;
        if kind.is_dir() {
            merge_image_directory(&from, &to)?;
        } else if kind.is_file() {
            merge_image_file(&from, &to)?;
        } else {
            return Err(format!(
                "Unexpected image directory entry: {}",
                from.display()
            ));
        }
    }
    fs::remove_dir(source).map_err(|e| e.to_string())
}

fn merge_image_file(source: &Path, target: &Path) -> Result<(), String> {
    match fs::symlink_metadata(target) {
        Err(error) if error.kind() == ErrorKind::NotFound => {
            super::atomic_file::move_no_replace(source, target).map_err(|e| e.to_string())
        }
        Ok(metadata)
            if metadata.is_file()
                && fs::read(source).map_err(|e| e.to_string())?
                    == fs::read(target).map_err(|e| e.to_string())? =>
        {
            fs::remove_file(source).map_err(|e| e.to_string())
        }
        Ok(_) => Err(format!(
            "Image migration found conflicting files at {} and {}",
            source.display(),
            target.display()
        )),
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let root =
                std::env::temp_dir().join(format!("typenap-images-{}", uuid::Uuid::new_v4()));
            fs::create_dir_all(&root).unwrap();
            Self(root)
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            assert_eq!(self.0.parent(), Some(std::env::temp_dir().as_path()));
            fs::remove_dir_all(&self.0).unwrap();
        }
    }

    #[test]
    fn installs_embedded_presets_and_preserves_existing_files() {
        let fixture = Fixture::new();
        let presets = IMAGE.root(&fixture.0).join("presets");
        fs::create_dir_all(&presets).unwrap();

        install_preset_images(&presets).unwrap();
        for filename in [
            "default_dawn.png",
            "default_night.png",
            "default_twilight.png",
        ] {
            let source = Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("bg_assets")
                .join(filename);
            assert_eq!(
                fs::read(presets.join(filename)).unwrap(),
                fs::read(source).unwrap()
            );
        }

        let installed = presets.join("default_dawn.png");
        fs::write(&installed, b"existing preset").unwrap();
        install_preset_images(&presets).unwrap();
        assert_eq!(fs::read(installed).unwrap(), b"existing preset");
    }

    #[test]
    fn migrates_existing_collection_and_old_references_idempotently() {
        let fixture = Fixture::new();
        let legacy = fixture.0.join("BgImage/user");
        let old_image = fixture.0.join("Image");
        fs::create_dir_all(&legacy).unwrap();
        fs::write(legacy.join("portrait.png"), b"portrait").unwrap();
        fs::create_dir_all(&old_image).unwrap();
        fs::write(
            old_image.join(".renames.json"),
            r#"{"image/user/old.png":"Image/user/portrait.png"}"#,
        )
        .unwrap();
        migrate_image_directory(&fixture.0).unwrap();
        migrate_image_directory(&fixture.0).unwrap();
        assert!(!fixture.0.join("BgImage").exists());
        assert!(!old_image.exists());
        let target = fixture.0.join("Assets/Image/user/portrait.png");
        assert_eq!(fs::read(&target).unwrap(), b"portrait");
        for reference in [
            legacy.join("old.png"),
            old_image.join("user/old.png"),
            target.clone(),
        ] {
            assert_eq!(
                super::super::image_rename::resolve_reference(
                    &fixture.0,
                    &reference.to_string_lossy()
                )
                .unwrap(),
                "Image/user/portrait.png"
            );
        }
        assert!(asset_storage::is_managed_file(&fixture.0, &target));
        assert!(super::super::image_rename::is_internal_path(
            &fixture.0,
            &IMAGE.root(&fixture.0).join(".renames.json")
        ));
    }

    #[test]
    fn migration_merges_matching_files_but_preserves_different_collisions() {
        let fixture = Fixture::new();
        let legacy = fixture.0.join("Image/user");
        let target = IMAGE.root(&fixture.0).join("user");
        fs::create_dir_all(&legacy).unwrap();
        fs::create_dir_all(&target).unwrap();
        fs::write(legacy.join("same.png"), b"same").unwrap();
        fs::write(target.join("same.png"), b"same").unwrap();
        migrate_image_directory(&fixture.0).unwrap();
        assert_eq!(fs::read(target.join("same.png")).unwrap(), b"same");
        fs::create_dir_all(&legacy).unwrap();
        fs::write(legacy.join("same.png"), b"different").unwrap();
        assert!(migrate_image_directory(&fixture.0).is_err());
        assert_eq!(fs::read(legacy.join("same.png")).unwrap(), b"different");
        assert_eq!(fs::read(target.join("same.png")).unwrap(), b"same");
        fs::rename(legacy.join("same.png"), legacy.join("different.png")).unwrap();
        migrate_image_directory(&fixture.0).unwrap();
        assert_eq!(
            fs::read(target.join("different.png")).unwrap(),
            b"different"
        );
    }

    #[test]
    fn imports_same_name_images_without_replacing_another_object_image() {
        let fixture = Fixture::new();
        let source = fixture.0.join("portrait.WEBP");
        fs::write(&source, b"first").unwrap();
        let first = import_user_image(&fixture.0, &source).unwrap();
        assert_eq!(
            import_user_image(&fixture.0, &source).unwrap().path,
            first.path
        );
        fs::write(&source, b"second").unwrap();
        let second = import_user_image(&fixture.0, &source).unwrap();
        assert_ne!(first.path, second.path);
        assert_eq!(first.path, "Image/user/portrait.WEBP");
        assert_eq!(
            fs::read(fixture.0.join(asset_storage::ROOT).join(first.path)).unwrap(),
            b"first"
        );
        assert_eq!(
            fs::read(fixture.0.join(asset_storage::ROOT).join(second.path)).unwrap(),
            b"second"
        );
        let unsupported = fixture.0.join("text.txt");
        fs::write(&unsupported, b"text").unwrap();
        assert!(import_user_image(&fixture.0, &unsupported).is_err());
    }

    #[test]
    fn image_list_includes_filesystem_dates_for_gallery_sorting() {
        let fixture = Fixture::new();
        let presets = IMAGE.root(&fixture.0).join("presets");
        let documents = fixture.0.join("Assets/Documents/user");
        fs::create_dir_all(&presets).unwrap();
        fs::create_dir_all(&documents).unwrap();
        let image = presets.join("landscape.png");
        fs::write(&image, b"image").unwrap();
        fs::write(presets.join("notes.pdf"), b"not an image").unwrap();
        fs::write(
            documents.join("outside.webp"),
            b"outside the image category",
        )
        .unwrap();
        let modified = UNIX_EPOCH + std::time::Duration::from_secs(1_700_000_000);
        fs::File::options()
            .write(true)
            .open(&image)
            .unwrap()
            .set_times(fs::FileTimes::new().set_modified(modified))
            .unwrap();

        let mut images = Vec::new();
        collect_image_list(&fixture.0, "presets", "preset", &mut images).unwrap();
        assert_eq!(images.len(), 1);
        assert_eq!(images[0].kind, "preset");
        assert_eq!(images[0].path, "Image/presets/landscape.png");
        assert_eq!(images[0].last_update, Some(1_700_000_000));
        let serialized = serde_json::to_value(&images[0]).unwrap();
        assert!(serialized.get("created_at").is_some());
        assert_eq!(serialized["last_update"], 1_700_000_000u64);
        assert_eq!(user_image_info(&image).last_update, images[0].last_update);
        fs::remove_file(image).unwrap();
        images.clear();
        collect_image_list(&fixture.0, "presets", "preset", &mut images).unwrap();
        assert!(images.is_empty());
    }

    #[test]
    fn importing_a_renamed_image_old_filename_cannot_repurpose_its_stale_references() {
        let fixture = Fixture::new();
        let source_dir = fixture.0.join("source");
        fs::create_dir_all(&source_dir).unwrap();
        let source = source_dir.join("photo.png");
        fs::write(&source, b"original").unwrap();
        let original = import_user_image(&fixture.0, &source).unwrap();
        let renamed =
            super::super::image_rename::execute(&fixture.0, "photo.png", "renamed.png", || Ok(()))
                .unwrap();
        fs::write(&source, b"different").unwrap();
        let imported = import_user_image(&fixture.0, &source).unwrap();
        assert_ne!(imported.name, "photo.png");
        assert_eq!(
            fs::read(fixture.0.join(asset_storage::ROOT).join(imported.path)).unwrap(),
            b"different"
        );
        let renamed_file = fixture.0.join(asset_storage::ROOT).join(&renamed.new_path);
        assert_eq!(fs::read(&renamed_file).unwrap(), b"original");
        assert_eq!(
            super::super::image_rename::resolve_reference(&fixture.0, &original.path).unwrap(),
            renamed.new_path
        );
        fs::remove_file(renamed_file).unwrap();
        let same_current_name = source_dir.join("renamed.png");
        fs::write(&same_current_name, b"third image").unwrap();
        let imported = import_user_image(&fixture.0, &same_current_name).unwrap();
        assert_ne!(
            imported.name, "renamed.png",
            "deleted image references must not point at a different image"
        );
    }
}
