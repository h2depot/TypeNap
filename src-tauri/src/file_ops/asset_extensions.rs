use std::path::Path;

pub(super) const IMAGE_EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "webp"];
pub(super) const DOCUMENT_EXTENSIONS: &[&str] = &["txt", "md", "pdf", "docx"];

pub(super) fn matches(path: &Path, extensions: &[&str]) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            extensions
                .iter()
                .any(|supported| extension.eq_ignore_ascii_case(supported))
        })
}
