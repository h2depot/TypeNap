pub(super) const TITLE_BYTE_LIMIT: Option<usize> = None;

pub(super) fn validate(name: &str) -> Result<(), String> {
    if name.ends_with([' ', '.']) {
        return Err("A Windows file name cannot end with a space or period".into());
    }
    if name.contains(['<', '>', ':', '"', '|', '?', '*']) {
        return Err("Name contains characters that are invalid in a Windows file name".into());
    }
    let device = name
        .split_once('.')
        .map_or(name, |(stem, _)| stem)
        .trim_end();
    let device = device.to_ascii_uppercase();
    let port = device
        .strip_prefix("COM")
        .or_else(|| device.strip_prefix("LPT"));
    if matches!(
        device.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || port.is_some_and(|port| {
        matches!(
            port,
            "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
        )
    }) {
        return Err("A reserved Windows device name cannot be used".into());
    }
    Ok(())
}
