use super::asset_extensions::{self, IMAGE_EXTENSIONS};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

pub(super) const ROOT: &str = "Assets";

pub(super) fn user_files(app_data: &Path) -> PathBuf {
    app_data.join(ROOT).join("Files").join("user")
}

pub(super) const IMAGE: Category = Category {
    directory: "Image",
    extensions: IMAGE_EXTENSIONS,
};

// Register category directories here for the unmanaged-file scan.
const CATEGORIES: &[Category] = &[IMAGE];

pub(super) struct Category {
    pub directory: &'static str,
    extensions: &'static [&'static str],
}

impl Category {
    pub fn root(&self, app_data: &Path) -> PathBuf {
        app_data.join(ROOT).join(self.directory)
    }

    pub fn supports(&self, path: &Path) -> bool {
        asset_extensions::matches(path, self.extensions)
    }

    pub fn list_files(&self, app_data: &Path, collection: &str) -> std::io::Result<Vec<PathBuf>> {
        let entries = match fs::read_dir(self.root(app_data).join(collection)) {
            Ok(entries) => entries,
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
            Err(error) => return Err(error),
        };
        let mut files = Vec::new();
        for entry in entries {
            let entry = entry?;
            let path = entry.path();
            if entry.file_type()?.is_file() && self.supports(&path) {
                files.push(path);
            }
        }
        Ok(files)
    }
}

pub(super) fn is_managed_file(app_data: &Path, path: &Path) -> bool {
    path.starts_with(user_files(app_data)) || CATEGORIES
        .iter()
        .any(|category| path.starts_with(category.root(app_data)) && category.supports(path))
}
