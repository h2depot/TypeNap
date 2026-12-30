use super::download_history::{self, DownloadLocation};
use crate::file_ops::{
    asset_files::{self, AssetImport},
    atomic_file::move_no_replace,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs, io,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{
    webview::{DownloadEvent, WebviewBuilder},
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Webview, WebviewUrl,
};
use tauri_plugin_store::StoreExt;
use url::Url;
use uuid::Uuid;

#[tauri::command]
pub async fn browser_create_webview(
    caller: Webview,
    label: String,
    url: Url,
    width: f64,
    height: f64,
) -> Result<(), String> {
    if caller.label() != "main"
        || !label.starts_with("search-")
        || url.scheme() != "https"
        || !width.is_finite()
        || !height.is_finite()
        || width < 1.0
        || height < 1.0
    {
        return Err("Invalid browser webview request".into());
    }

    let downloads = Mutex::new(HashMap::<PathBuf, StagedDownload>::new());
    // Attach the download handler and register the child before the first HTTPS navigation.
    let builder = WebviewBuilder::new(label, WebviewUrl::External("about:blank".parse().unwrap()))
        .focused(false)
        .disable_drag_drop_handler()
        .zoom_hotkeys_enabled(true)
        .on_download(move |webview, event| {
            let app = webview.app_handle();
            match event {
                DownloadEvent::Requested { destination, .. } => {
                    match StagedDownload::for_request(app, destination) {
                        Ok(download) => {
                            let Ok(mut active) = downloads.lock() else {
                                return false;
                            };
                            *destination = download.path.clone();
                            active.insert(destination.clone(), download);
                            true
                        }
                        Err(error) => {
                            eprintln!("WebView download could not be started: {error}");
                            notify(
                                app,
                                DownloadResult::Failed,
                                Some(download_name(destination)),
                                None,
                            );
                            false
                        }
                    }
                }
                DownloadEvent::Finished { path, success, .. } => {
                    let download = path.and_then(|path| downloads.lock().ok()?.remove(&path));
                    if let Some(download) = download {
                        if success {
                            let app = app.clone();
                            tauri::async_runtime::spawn_blocking(move || download.complete(&app));
                        } else {
                            download.notify(app, DownloadResult::Failed);
                        }
                    }
                    true
                }
                _ => true,
            }
        });
    let child = caller
        .window()
        .add_child(
            builder,
            LogicalPosition::new(-width - 1.0, -height - 1.0),
            LogicalSize::new(width, height),
        )
        .map_err(|error| error.to_string())?;
    #[cfg(windows)]
    if let Err(error) = route_pdf_saves(&child) {
        eprintln!("Could not register WebView2 PDF save handling: {error}");
    }
    if let Err(error) = child.navigate(url) {
        let _ = child.close();
        return Err(error.to_string());
    }
    Ok(())
}

#[cfg(windows)]
fn route_pdf_saves(webview: &Webview) -> tauri::Result<()> {
    use webview2_com::{
        take_pwstr, Microsoft::Web::WebView2::Win32::ICoreWebView2_25, SaveAsUIShowingEventHandler,
    };
    use windows::core::{Interface, PWSTR};

    webview.with_webview(|platform| unsafe {
        let result = (|| {
            let core = platform.controller().CoreWebView2()?;
            let Ok(save_as) = core.cast::<ICoreWebView2_25>() else {
                return Ok(());
            };
            save_as.add_SaveAsUIShowing(
                &SaveAsUIShowingEventHandler::create(Box::new(|_, args| {
                    if let Some(args) = args {
                        let mut mime = PWSTR::null();
                        args.ContentMimeType(&mut mime)?;
                        if take_pwstr(mime).eq_ignore_ascii_case("application/pdf") {
                            // DownloadStarting still runs and assigns TypeNap's staging path.
                            args.SetSuppressDefaultDialog(true)?;
                        }
                    }
                    Ok(())
                })),
                &mut Default::default(),
            )
        })();
        if let Err(error) = result {
            eprintln!("Could not install WebView2 PDF save handler: {error}");
        }
    })
}

pub(crate) struct StagedDownload {
    directory: PathBuf,
    pub(crate) path: PathBuf,
    name: String,
    destination: Destination,
}

enum Destination {
    Local,
    Assets(PathBuf),
}

impl StagedDownload {
    pub(crate) fn for_request(app: &AppHandle, suggested: &Path) -> io::Result<Self> {
        let settings = app.store("settings.json").map_err(io::Error::other)?;
        let import = settings
            .get("browserDownloadDestination")
            .is_some_and(|value| value.as_str() == Some("assets"));
        let (root, destination) = if import {
            let cache = app.path().app_cache_dir().map_err(io::Error::other)?;
            let app_data = app.path().app_data_dir().map_err(io::Error::other)?;
            (
                cache.join("browser-downloads"),
                Destination::Assets(app_data),
            )
        } else {
            (
                app.path().download_dir().map_err(io::Error::other)?,
                Destination::Local,
            )
        };
        Self::new(&root, suggested, destination)
    }

    fn new(root: &Path, suggested: &Path, destination: Destination) -> io::Result<Self> {
        if !root.is_absolute() || root.to_str().is_none() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Invalid downloads directory",
            ));
        }
        fs::create_dir_all(root)?;
        let directory = root.join(format!(".typenap-download-{}", Uuid::new_v4()));
        fs::create_dir(&directory)?;
        let name = download_name(suggested);
        let path = directory.join(&name);
        Ok(Self {
            directory,
            path,
            name,
            destination,
        })
    }

    fn finish(&self) -> Result<DownloadResult, String> {
        match &self.destination {
            Destination::Local => self
                .publish()
                .map(|path| DownloadResult::Saved { path })
                .map_err(|error| error.to_string()),
            Destination::Assets(app_data) => {
                asset_files::import_asset(app_data, &self.path).map(DownloadResult::Imported)
            }
        }
    }

    pub(crate) fn complete(&self, app: &AppHandle) {
        match self.finish() {
            Ok(result) => self.notify(app, result),
            Err(error) => {
                let result = match self.destination {
                    Destination::Local => DownloadResult::Failed,
                    Destination::Assets(_) => DownloadResult::ImportFailed,
                };
                eprintln!("WebView download could not be saved: {error}");
                self.notify(app, result);
            }
        }
    }

    fn notify(&self, app: &AppHandle, result: DownloadResult) {
        let location = match self.destination {
            Destination::Local => DownloadLocation::Local,
            Destination::Assets(_) => DownloadLocation::Assets,
        };
        notify(app, result, Some(self.name.clone()), Some(location));
    }

    fn publish(&self) -> io::Result<PathBuf> {
        let root = self
            .directory
            .parent()
            .expect("staging directory has a parent");
        let name = Path::new(&self.name);
        let (stem, extension) = name
            .file_stem()
            .and_then(|part| part.to_str())
            .zip(name.extension().and_then(|part| part.to_str()))
            .map_or((self.name.as_str(), String::new()), |(stem, ext)| {
                (stem, format!(".{ext}"))
            });
        for number in 0u64.. {
            let target = if number == 0 {
                root.join(name)
            } else {
                root.join(format!("{stem} ({number}){extension}"))
            };
            match move_no_replace(&self.path, &target) {
                Ok(()) => return Ok(target),
                Err(error)
                    if error.kind() == io::ErrorKind::AlreadyExists
                        || target.symlink_metadata().is_ok() =>
                {
                    continue
                }
                Err(error) => return Err(error),
            }
        }
        unreachable!("download naming loop is unbounded")
    }
}

impl Drop for StagedDownload {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.directory);
    }
}

fn download_name(suggested: &Path) -> String {
    let name: String = suggested
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("download")
        .chars()
        .map(|ch| {
            if ch.is_control() || "/\\:<>\"|?*".contains(ch) {
                '_'
            } else {
                ch
            }
        })
        .collect();
    let name = name.trim_end_matches([' ', '.']);
    let base = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    let reserved = matches!(
        base.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || ["COM", "LPT"].iter().any(|prefix| {
        base.strip_prefix(*prefix).is_some_and(|suffix| {
            matches!(
                suffix,
                "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
            )
        })
    });
    if name.is_empty() {
        "download".into()
    } else if reserved {
        format!("_{name}")
    } else {
        name.into()
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub(super) enum DownloadResult {
    Saved { path: PathBuf },
    Imported(AssetImport),
    ImportFailed,
    Failed,
}

fn notify(
    app: &AppHandle,
    result: DownloadResult,
    name: Option<String>,
    destination: Option<DownloadLocation>,
) {
    download_history::record(app, result.clone(), name, destination);
    let _ = app.emit_to(
        tauri::EventTarget::webview("main"),
        "browser-download-result",
        result,
    );
}

#[cfg(windows)]
pub(crate) fn report_download_error(app: &AppHandle, error: &str) {
    eprintln!("WebView image download could not be saved: {error}");
    notify(app, DownloadResult::Failed, None, None);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn simultaneous_downloads_publish_without_overwriting_and_clean_up_staging() {
        let root = std::env::temp_dir().join(format!("typenap-download-test-{}", Uuid::new_v4()));
        let first = StagedDownload::new(&root, Path::new("notes.txt"), Destination::Local).unwrap();
        let second =
            StagedDownload::new(&root, Path::new("notes.txt"), Destination::Local).unwrap();
        let cancelled =
            StagedDownload::new(&root, Path::new("notes.txt"), Destination::Local).unwrap();
        fs::write(root.join("notes.txt"), "existing").unwrap();
        fs::write(&first.path, "first").unwrap();
        fs::write(&second.path, "second").unwrap();
        fs::write(&cancelled.path, "partial").unwrap();
        drop(cancelled);

        let first_path = std::thread::spawn(move || first.publish().unwrap());
        let second_path = second.publish().unwrap();
        drop(second);
        let first_path = first_path.join().unwrap();

        assert_eq!(
            fs::read_to_string(root.join("notes.txt")).unwrap(),
            "existing"
        );
        assert_eq!(fs::read_to_string(&first_path).unwrap(), "first");
        assert_eq!(fs::read_to_string(&second_path).unwrap(), "second");
        let mut names = [first_path, second_path];
        names.sort();
        assert_eq!(
            names,
            [root.join("notes (1).txt"), root.join("notes (2).txt")]
        );
        assert_eq!(fs::read_dir(&root).unwrap().count(), 3);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn suggested_names_are_safe_file_components() {
        assert_eq!(download_name(Path::new("nested/資料.pdf")), "資料.pdf");
        assert_eq!(download_name(Path::new("NUL.txt")), "_NUL.txt");
        assert_eq!(
            download_name(Path::new("notes:stream.txt")),
            "notes_stream.txt"
        );
        assert_eq!(download_name(Path::new("..")), "download");
    }

    #[test]
    fn assets_destination_routes_completed_downloads_into_the_managed_collection() {
        let root = std::env::temp_dir().join(format!("typenap-download-assets-{}", Uuid::new_v4()));
        let cache = root.join("cache");
        let app_data = root.join("data");
        for (name, directory, collection) in [
            ("cover.PNG", "Image", "images"),
            ("photo.jpeg", "Image", "images"),
            ("map.webp", "Image", "images"),
            ("reference.pdf", "Files", "files"),
            ("notes.txt", "Files", "files"),
            ("readme.MD", "Files", "files"),
            ("draft.docx", "Files", "files"),
            ("animation.gif", "Files", "otherFiles"),
            ("archive", "Files", "otherFiles"),
        ] {
            let download = StagedDownload::new(
                &cache,
                Path::new(name),
                Destination::Assets(app_data.clone()),
            )
            .unwrap();
            fs::write(&download.path, b"completed").unwrap();
            let result = download.finish().unwrap();
            let payload = serde_json::to_value(&result).unwrap();
            assert_eq!(payload["status"], "imported");
            assert_eq!(payload["name"], name);
            assert_eq!(payload["collection"], collection);
            assert_eq!(
                fs::read(
                    app_data
                        .join("Assets")
                        .join(directory)
                        .join("user")
                        .join(name)
                )
                .unwrap(),
                b"completed"
            );
        }
        assert_eq!(fs::read_dir(&cache).unwrap().count(), 0);
        fs::remove_dir_all(root).unwrap();
    }
}
