#[cfg(target_os = "linux")]
#[path = "title/linux.rs"]
mod platform;
#[cfg(target_os = "macos")]
#[path = "title/macos.rs"]
mod platform;
#[cfg(windows)]
#[path = "title/windows.rs"]
mod platform;

const MAX_UTF16_UNITS: usize = 100;

#[cfg(any(target_os = "macos", target_os = "linux"))]
const MAX_COMPONENT_BYTES: usize = 255;
// Reserve room for the longest content prefix, two underscores, a UUID and ".json".
#[cfg(any(target_os = "macos", target_os = "linux"))]
const MAX_TITLE_BYTES: usize = MAX_COMPONENT_BYTES - ("character".len() + 2 + 36 + ".json".len());

pub fn validate_name(name: &str) -> Result<(), String> {
    if name.encode_utf16().count() > MAX_UTF16_UNITS {
        return Err(format!(
            "Name must be at most {MAX_UTF16_UNITS} UTF-16 code units"
        ));
    }
    validate_file_name(name)
}

pub(crate) fn validate_file_name(name: &str) -> Result<(), String> {
    if name.is_empty() {
        return Err("Name must not be empty".into());
    }
    if matches!(name, "." | "..") {
        return Err("Relative path components are not allowed".into());
    }
    if name
        .chars()
        .any(|ch| ch.is_control() || matches!(ch, '/' | '\\'))
    {
        return Err("Name contains a path separator or control character".into());
    }
    platform::validate(name)
}

pub fn validate_title(title: &str) -> Result<(), String> {
    validate_name(title)?;
    if let Some(limit) = platform::TITLE_BYTE_LIMIT {
        if title.len() > limit {
            return Err(format!(
                "Title must be at most {limit} UTF-8 bytes to leave room for its generated file name"
            ));
        }
    }
    Ok(())
}

pub fn with_suffix(title: &str, suffix: &str) -> String {
    let mut units = suffix.encode_utf16().count();
    let mut bytes = suffix.len();
    let mut name: String = title
        .chars()
        .take_while(|ch| {
            units += ch.len_utf16();
            bytes += ch.len_utf8();
            units <= MAX_UTF16_UNITS
                && platform::TITLE_BYTE_LIMIT.is_none_or(|limit| bytes <= limit)
        })
        .collect();
    name.push_str(suffix);
    name
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn validate_component_length(name: &str) -> Result<(), String> {
    if name.len() > MAX_COMPONENT_BYTES {
        return Err(format!(
            "File name must be at most {MAX_COMPONENT_BYTES} UTF-8 bytes"
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles_follow_the_selected_platform_and_fit_with_generated_suffixes() {
        for name in ["", ".", "..", "a/b", "a\\b", "a\nb"] {
            assert!(validate_title(name).is_err(), "{name:?}");
        }
        assert!(validate_title(&"a".repeat(100)).is_ok());
        assert!(validate_title(&"a".repeat(101)).is_err());
        assert_eq!(validate_title("Question?").is_ok(), !cfg!(windows));
        assert_eq!(validate_title("A:B").is_ok(), cfg!(target_os = "linux"));
        assert_eq!(validate_title("COM¹.txt").is_ok(), !cfg!(windows));

        let long_title = "羊".repeat(100);
        assert_eq!(validate_title(&long_title).is_ok(), cfg!(windows));
        let suffixed = with_suffix(&long_title, "_rev_2");
        assert!(suffixed.ends_with("_rev_2"));
        assert!(validate_title(&suffixed).is_ok());
    }
}
