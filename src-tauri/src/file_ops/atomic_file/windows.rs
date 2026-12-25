use super::AtomicReplace;
use std::{io, os::windows::ffi::OsStrExt, path::Path};
use windows_sys::Win32::Storage::FileSystem::{MoveFileExW, ReplaceFileW, MOVEFILE_WRITE_THROUGH};

pub(super) struct Windows;

impl AtomicReplace for Windows {
    fn replace(temporary: &Path, destination: &Path, allow_create: bool) -> io::Result<()> {
        let temporary_wide = wide_path(temporary)?;
        let destination_wide = wide_path(destination)?;
        for attempt in 0..5 {
            let result = unsafe {
                ReplaceFileW(
                    destination_wide.as_ptr(),
                    temporary_wide.as_ptr(),
                    std::ptr::null(),
                    0,
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                )
            };
            if result != 0 {
                return Ok(());
            }
            let error = io::Error::last_os_error();
            // Indexers and readers can briefly hold a file during rapid saves.
            if attempt < 4 && matches!(error.raw_os_error(), Some(32 | 33 | 1175)) {
                std::thread::sleep(std::time::Duration::from_millis(10 << attempt));
                continue;
            }
            if allow_create && error.raw_os_error() == Some(2) {
                return Self::move_no_replace(temporary, destination);
            }
            return Err(error);
        }
        unreachable!("each replacement attempt returns or retries")
    }

    fn move_no_replace(source: &Path, destination: &Path) -> io::Result<()> {
        let source = wide_path(source)?;
        let destination = wide_path(destination)?;
        let result = unsafe {
            MoveFileExW(
                source.as_ptr(),
                destination.as_ptr(),
                MOVEFILE_WRITE_THROUGH,
            )
        };
        if result == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
}

fn wide_path(path: &Path) -> io::Result<Vec<u16>> {
    let mut encoded: Vec<_> = path.as_os_str().encode_wide().collect();
    if encoded.contains(&0) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Path contains a NUL",
        ));
    }
    encoded.push(0);
    Ok(encoded)
}
