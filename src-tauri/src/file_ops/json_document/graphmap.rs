//! GraphMap's persisted schema; canvas measurements and selection are transient.
use serde_json::Value;
use std::{collections::HashSet, path::Path};

pub(crate) fn validate(value: &Value) -> Result<(), String> {
    if value["schemaVersion"] != 1 {
        return Err("Unsupported GraphMap schema".into());
    }
    let nodes = value["nodes"].as_array().ok_or("Invalid GraphMap nodes")?;
    let edges = value["edges"].as_array().ok_or("Invalid GraphMap edges")?;
    let mut ids = HashSet::new();
    for node in nodes {
        let id = id(&node["id"])?;
        if !ids.insert(id)
            || !matches!(
                node["type"].as_str(),
                Some("character" | "world" | "entity" | "memo" | "document")
            )
            || !node["data"].is_object()
            || !node["data"]["name"].is_string()
            || !["x", "y"]
                .iter()
                .all(|key| node["position"][key].as_f64().is_some_and(f64::is_finite))
        {
            return Err("Invalid GraphMap node".into());
        }
        reference(&node["data"])?;
    }
    let mut edge_ids = HashSet::new();
    for edge in edges {
        if !edge_ids.insert(id(&edge["id"])?)
            || !ids.contains(id(&edge["source"])?)
            || !ids.contains(id(&edge["target"])?)
        {
            return Err("Invalid GraphMap edge reference".into());
        }
        if edge.get("data").is_some_and(|data| !data.is_object()) {
            return Err("Invalid edge data".into());
        }
    }
    Ok(())
}

pub(crate) fn id(value: &Value) -> Result<&str, String> {
    value
        .as_str()
        .filter(|id| !id.is_empty() && id.len() <= 512)
        .ok_or_else(|| "Invalid view element ID".into())
}

pub(crate) fn reference(data: &Value) -> Result<(), String> {
    if let Some(info) = data.get("contentsInfo") {
        let info: crate::file_ops::contents_info::ContentsInfo =
            serde_json::from_value(info.clone()).map_err(|_| "Invalid content reference")?;
        crate::file_ops::content_path::parse_id(&info.access_id)?;
        if info.content_type == crate::file_ops::contents_info::ContentType::FlowViews {
            return Err("Invalid linked content type".into());
        }
        crate::utils::path_gate::validate_name(&info.story_name)?;
    }
    if let Some(paths) = data.get("imagePaths") {
        if !paths.as_array().is_some_and(|items| {
            items
                .iter()
                .all(|path| path.as_str().is_some_and(|s| !s.trim().is_empty()))
        }) {
            return Err("Invalid view images".into());
        }
    }
    Ok(())
}

pub(crate) fn normalize(app_data: &Path, value: &mut Value) -> Result<(), String> {
    if let Some(nodes) = value.get_mut("nodes").and_then(Value::as_array_mut) {
        for node in nodes {
            if let Some(object) = node.as_object_mut() {
                object.retain(|key, _| ["id", "type", "position", "data"].contains(&key.as_str()));
            }
            if let Some(data) = node.get_mut("data") {
                if let Some(object) = data.as_object_mut() {
                    object.remove("theme");
                }
                crate::file_ops::image_rename::normalize_object_references(app_data, data)?;
            }
        }
    }
    if let Some(edges) = value.get_mut("edges").and_then(Value::as_array_mut) {
        for edge in edges {
            if let Some(object) = edge.as_object_mut() {
                object.remove("selected");
            }
            if let Some(data) = edge.get_mut("data").and_then(Value::as_object_mut) {
                data.remove("theme");
            }
        }
    }
    Ok(())
}
