// All desktop adapters validate page messages identically. Labels come from
// the native binding, never from the untrusted page's payload.
pub(super) fn parse(text: &str, label: &str) -> Option<serde_json::Value> {
    if text.len() > 256 {
        return None;
    }
    let value: serde_json::Value = serde_json::from_str(text).ok()?;
    let dx = value["deltaX"].as_f64()?;
    let dy = value["deltaY"].as_f64()?;
    let mode = value["deltaMode"].as_u64()?;
    if value["type"] != "webview-nap-trackpad"
        || !dx.is_finite()
        || !dy.is_finite()
        || dx.abs() > 100_000.
        || dy.abs() > 100_000.
        || mode > 2
    {
        return None;
    }
    Some(serde_json::json!({"label": label, "deltaX": dx, "deltaY": dy, "deltaMode": mode}))
}

#[cfg(test)]
mod tests {
    use super::parse;

    #[test]
    fn accepts_fractional_packets_and_uses_the_native_label() {
        for mode in 0..=2 {
            let text = format!(
                r#"{{"type":"webview-nap-trackpad","deltaX":0.5,"deltaY":-2,"deltaMode":{mode},"label":"main"}}"#
            );
            let packet = parse(&text, "browser-current").unwrap();
            assert_eq!(packet["label"], "browser-current");
            assert_eq!(packet["deltaX"], 0.5);
            assert_eq!(packet["deltaMode"], mode);
        }
    }

    #[test]
    fn rejects_malformed_out_of_range_and_oversized_page_messages() {
        let valid = serde_json::json!({"type":"webview-nap-trackpad", "deltaX":1, "deltaY":0, "deltaMode":0});
        for (key, value) in [
            ("type", serde_json::json!("other")),
            ("deltaX", serde_json::json!(100001)),
            ("deltaY", serde_json::json!(-100001)),
            ("deltaX", serde_json::json!("1")),
            ("deltaY", serde_json::Value::Null),
            ("deltaMode", serde_json::json!(3)),
            ("deltaMode", serde_json::json!(-1)),
            ("deltaMode", serde_json::json!(0.5)),
        ] {
            let mut packet = valid.clone();
            packet[key] = value;
            assert!(
                parse(&packet.to_string(), "browser-current").is_none(),
                "{packet}"
            );
        }
        for text in ["null", "[]", "{}", "not json", &" ".repeat(257)] {
            assert!(parse(text, "browser-current").is_none());
        }
    }
}
