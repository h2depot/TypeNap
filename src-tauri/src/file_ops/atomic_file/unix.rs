use super::AtomicReplace;
use std::{ffi::CString, fs, io, os::unix::ffi::OsStrExt, path::Path};

pub(super) struct Unix;

impl AtomicReplace for Unix {
    fn replace(temporary: &Path, destination: &Path, allow_create: bool) -> io::Result<()> {
        match fs::symlink_metadata(destination) {
            Ok(_) => fs::rename(temporary, destination),
            Err(error) if allow_create && error.kind() == io::ErrorKind::NotFound => {
                Self::move_no_replace(temporary, destination)
            }
            Err(error) => Err(error),
        }
    }

    fn move_no_replace(source: &Path, destination: &Path) -> io::Result<()> {
        let source = CString::new(source.as_os_str().as_bytes())?;
        let destination = CString::new(destination.as_os_str().as_bytes())?;

        // Both calls accept NUL-terminated paths and fail if the destination exists.
        #[cfg(target_os = "linux")]
        let result = unsafe {
            libc::syscall(
                libc::SYS_renameat2,
                libc::AT_FDCWD,
                source.as_ptr(),
                libc::AT_FDCWD,
                destination.as_ptr(),
                libc::RENAME_NOREPLACE,
            )
        };
        #[cfg(target_os = "macos")]
        let result =
            unsafe { libc::renamex_np(source.as_ptr(), destination.as_ptr(), libc::RENAME_EXCL) };

        if result == -1 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
}
