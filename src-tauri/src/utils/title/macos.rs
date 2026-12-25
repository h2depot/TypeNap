pub(super) const TITLE_BYTE_LIMIT: Option<usize> = Some(super::MAX_TITLE_BYTES);

pub(super) fn validate(name: &str) -> Result<(), String> {
    if name.contains(':') {
        return Err("A macOS file name cannot contain a colon".into());
    }
    super::validate_component_length(name)
}
