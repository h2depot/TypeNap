use std::fmt;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

#[cfg(windows)]
mod windows;
#[cfg(windows)]
use self::windows::Windows as Platform;

#[cfg(any(target_os = "linux", target_os = "macos"))]
mod unix;
#[cfg(any(target_os = "linux", target_os = "macos"))]
use self::unix::Unix as Platform;

trait AtomicReplace {
    fn replace(temporary: &Path, destination: &Path, allow_create: bool) -> io::Result<()>;
    fn move_no_replace(source: &Path, destination: &Path) -> io::Result<()>;
}

static TEMP_FILE_SEQUENCE: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum AtomicWriteStage {
    InvalidDestination,
    CreateTemporary,
    WriteTemporary,
    SyncTemporary,
    ReplaceDestination,
}

#[derive(Debug)]
pub enum AtomicWriteError {
    InvalidDestination,
    CreateTemporary { path: PathBuf, source: io::Error },
    WriteTemporary { path: PathBuf, source: io::Error },
    SyncTemporary { path: PathBuf, source: io::Error },
    ReplaceDestination { path: PathBuf, source: io::Error },
}

impl AtomicWriteError {
    pub fn stage(&self) -> AtomicWriteStage {
        match self {
            Self::InvalidDestination => AtomicWriteStage::InvalidDestination,
            Self::CreateTemporary { .. } => AtomicWriteStage::CreateTemporary,
            Self::WriteTemporary { .. } => AtomicWriteStage::WriteTemporary,
            Self::SyncTemporary { .. } => AtomicWriteStage::SyncTemporary,
            Self::ReplaceDestination { .. } => AtomicWriteStage::ReplaceDestination,
        }
    }
}

impl fmt::Display for AtomicWriteError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidDestination => write!(formatter, "destination file name was not found"),
            Self::CreateTemporary { path, source } => {
                write!(
                    formatter,
                    "failed to create temporary file {}: {source}",
                    path.display()
                )
            }
            Self::WriteTemporary { path, source } => {
                write!(
                    formatter,
                    "failed to write temporary file {}: {source}",
                    path.display()
                )
            }
            Self::SyncTemporary { path, source } => {
                write!(
                    formatter,
                    "failed to sync temporary file {}: {source}",
                    path.display()
                )
            }
            Self::ReplaceDestination { path, source } => {
                write!(
                    formatter,
                    "failed to replace destination file {}: {source}",
                    path.display()
                )
            }
        }
    }
}

impl std::error::Error for AtomicWriteError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::InvalidDestination => None,
            Self::CreateTemporary { source, .. }
            | Self::WriteTemporary { source, .. }
            | Self::SyncTemporary { source, .. }
            | Self::ReplaceDestination { source, .. } => Some(source),
        }
    }
}

pub fn write_text(destination: &Path, content: &str) -> Result<(), AtomicWriteError> {
    write_text_inner(destination, content, false)
}

// Backups and manifests may be new files. Publish their synced temporary file
// atomically without allowing the creation path to replace a racing writer.
pub fn write_text_or_create(destination: &Path, content: &str) -> Result<(), AtomicWriteError> {
    write_text_inner(destination, content, true)
}

fn write_text_inner(
    destination: &Path,
    content: &str,
    allow_create: bool,
) -> Result<(), AtomicWriteError> {
    write_atomic(destination, content.as_bytes(), |temporary, destination| {
        Platform::replace(temporary, destination, allow_create)
    })
}

pub(super) fn write_bytes_if_missing(
    destination: &Path,
    content: &[u8],
) -> Result<(), AtomicWriteError> {
    if destination.symlink_metadata().is_ok() {
        return Ok(());
    }
    match write_atomic(destination, content, Platform::move_no_replace) {
        Err(AtomicWriteError::ReplaceDestination { source, .. })
            if source.kind() == io::ErrorKind::AlreadyExists =>
        {
            Ok(())
        }
        result => result,
    }
}

fn write_atomic(
    destination: &Path,
    content: &[u8],
    publish: impl FnOnce(&Path, &Path) -> io::Result<()>,
) -> Result<(), AtomicWriteError> {
    let temporary_path = temporary_path(destination)?;
    let temporary_file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temporary_path)
        .map_err(|source| AtomicWriteError::CreateTemporary {
            path: temporary_path.clone(),
            source,
        })?;
    let result = write_temporary(temporary_file, &temporary_path, content).and_then(|()| {
        publish(&temporary_path, destination).map_err(|source| {
            AtomicWriteError::ReplaceDestination {
                path: destination.to_path_buf(),
                source,
            }
        })
    });
    if result.is_err() {
        let _ = fs::remove_file(&temporary_path);
    }
    result
}

fn write_temporary(
    mut temporary_file: fs::File,
    temporary_path: &Path,
    content: &[u8],
) -> Result<(), AtomicWriteError> {
    temporary_file
        .write_all(content)
        .map_err(|source| AtomicWriteError::WriteTemporary {
            path: temporary_path.to_path_buf(),
            source,
        })?;

    temporary_file
        .sync_all()
        .map_err(|source| AtomicWriteError::SyncTemporary {
            path: temporary_path.to_path_buf(),
            source,
        })
}

fn temporary_path(destination: &Path) -> Result<PathBuf, AtomicWriteError> {
    let parent = destination
        .parent()
        .ok_or(AtomicWriteError::InvalidDestination)?;
    destination
        .file_name()
        .ok_or(AtomicWriteError::InvalidDestination)?;
    let sequence = TEMP_FILE_SEQUENCE.fetch_add(1, Ordering::Relaxed);

    Ok(parent.join(format!(".typenap-{}.{}.tmp", std::process::id(), sequence)))
}

pub fn move_no_replace(source: &Path, destination: &Path) -> io::Result<()> {
    Platform::move_no_replace(source, destination)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backup_creation_and_repeated_replacement_are_atomic() {
        let root =
            std::env::temp_dir().join(format!("typenap-atomic-backup-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let path = root.join("backup.json");
        assert!(write_text(&path, "missing source must stay missing").is_err());
        assert!(!path.exists());
        write_text_or_create(&path, "{}").unwrap();
        for index in 0..25 {
            let content = format!("{{\"revision\":{index}}}");
            write_text_or_create(&path, &content).unwrap();
            assert_eq!(fs::read_to_string(&path).unwrap(), content);
        }
        assert_eq!(fs::read_dir(&root).unwrap().count(), 1);
        assert_eq!(root.parent(), Some(std::env::temp_dir().as_path()));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn move_no_replace_preserves_existing_directories_and_files() {
        let root =
            std::env::temp_dir().join(format!("typenap-atomic-move-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&root).unwrap();
        let source_dir = root.join("source");
        let target_dir = root.join("target");
        fs::create_dir(&source_dir).unwrap();
        fs::create_dir(&target_dir).unwrap();
        assert!(move_no_replace(&source_dir, &target_dir).is_err());
        assert!(source_dir.is_dir() && target_dir.is_dir());
        fs::remove_dir(&target_dir).unwrap();
        move_no_replace(&source_dir, &target_dir).unwrap();
        assert!(!source_dir.exists() && target_dir.is_dir());

        let source_file = root.join("source.txt");
        let target_file = root.join("target.txt");
        fs::write(&source_file, "source").unwrap();
        fs::write(&target_file, "target").unwrap();
        assert!(move_no_replace(&source_file, &target_file).is_err());
        assert_eq!(fs::read_to_string(source_file).unwrap(), "source");
        assert_eq!(fs::read_to_string(target_file).unwrap(), "target");
        fs::remove_dir_all(root).unwrap();
    }
}
