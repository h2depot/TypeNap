pub(super) const TITLE_BYTE_LIMIT: Option<usize> = Some(super::MAX_TITLE_BYTES);

pub(super) fn validate(name: &str) -> Result<(), String> {
    super::validate_component_length(name)
}
