use crate::file_ops::{content_path, contents_info::{ContentType, ContentsInfo}};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

pub(crate) fn validate(value: &Value) -> Result<(), String> {
    let nodes = value.as_array().ok_or("Invalid navigation")?;
    if nodes.len() > 10000 { return Err("Too many navigation nodes".into()); }
    let mut ids = HashMap::new();
    let mut resources = HashSet::new();
    for node in nodes {
        let id = node["id"].as_str().filter(|id| !id.is_empty() && id.len() <= 150).ok_or("Invalid navigation ID")?;
        if ids.insert(id, node).is_some() { return Err("Duplicated navigation ID".into()); }
        if !(node.get("parentId").is_some_and(Value::is_null) || node["parentId"].is_string()) {
            return Err("Invalid navigation parent".into());
        }
        if let Some(emoji) = node.get("emoji") {
            if !emoji.as_str().is_some_and(|v| v.encode_utf16().count() <= 32) { return Err("Invalid emoji".into()); }
        }
        let key = match node["kind"].as_str() {
            Some("folder") => {
                if !node["name"].as_str().is_some_and(|name| !name.trim().is_empty() && name.encode_utf16().count() <= 100) {
                    return Err("Invalid folder name".into());
                }
                continue;
            }
            Some("content") => {
                let info: ContentsInfo = serde_json::from_value(node["contentsInfo"].clone()).map_err(|e| e.to_string())?;
                if info.content_type == ContentType::FlowViews { return Err("Internal document in navigation".into()); }
                format!("content:{}", content_path::parse_id(&info.access_id)?)
            }
            Some("view") => format!("view:{}", node["viewId"].as_str().filter(|s| !s.is_empty()).ok_or("Invalid view reference")?),
            _ => return Err("Invalid navigation kind".into()),
        };
        if !resources.insert(key) { return Err("Duplicated navigation resource".into()); }
    }
    for node in nodes {
        let mut seen = HashSet::new();
        seen.insert(node["id"].as_str().unwrap());
        let mut current = node;
        while let Some(parent) = current["parentId"].as_str() {
            if !seen.insert(parent) || seen.len() > 65 { return Err("Navigation cycle or excessive depth".into()); }
            current = ids.get(parent).ok_or("Missing navigation parent")?;
            if current["kind"] != "folder" { return Err("Navigation parent must be a folder".into()); }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn rejects_cycles_missing_parents_and_duplicate_resources() {
        let folder = json!({"id":"a","parentId":null,"kind":"folder","name":"Folder","emoji":"📁"});
        assert!(validate(&json!([folder])).is_ok());
        let mut cycle = folder.clone(); cycle["parentId"] = "a".into();
        assert!(validate(&json!([cycle])).is_err());
        let mut missing = folder.clone(); missing["parentId"] = "missing".into();
        assert!(validate(&json!([missing])).is_err());
        let view = json!({"id":"v","kind":"view","viewId":"graph","parentId":"a"});
        assert!(validate(&json!([folder, view])).is_ok());
        let mut copy = view.clone(); copy["id"] = "v2".into();
        assert!(validate(&json!([folder, view, copy])).is_err());
    }
}
