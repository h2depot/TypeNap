use std::path::{Path, PathBuf};

pub use super::title::validate_name;

pub fn story_dir(root: &Path, story_name: &str) -> Result<PathBuf, String> {
    validate_name(story_name)?;
    Ok(root.join(story_name))
}

pub fn story_metadata(root: &Path, story_name: &str) -> Result<PathBuf, String> {
    Ok(story_dir(root, story_name)?.join("story_metadata.json"))
}

pub fn text_file(
    root: &Path,
    info: &crate::file_ops::contents_info::ContentsInfo,
) -> Result<PathBuf, String> {
    info.require_type(crate::file_ops::contents_info::ContentType::Txt)?;
    crate::file_ops::content_path::resolve(root, info)
}
