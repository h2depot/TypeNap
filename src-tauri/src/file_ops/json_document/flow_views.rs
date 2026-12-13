//! A story's catalog and its view documents are committed as one JSON record.
use super::{graphmap, tabular, JsonDocumentSpec};
use crate::file_ops::{content_path, contents_info::ContentType};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    path::Path,
};

pub(crate) struct FlowViewsDocument;
impl JsonDocumentSpec for FlowViewsDocument {
    fn check_kind(kind: ContentType) -> Result<(), String> {
        if kind == ContentType::FlowViews {
            Ok(())
        } else {
            Err("Expected flow views".into())
        }
    }
    fn initial_data(_: &Path, _: ContentType, _: &str, _: &[String]) -> Result<Value, String> {
        Ok(json!({"schemaVersion":1,"revision":0,"views":[]}))
    }
    fn normalize(app_data: &Path, value: &mut Value) -> Result<(), String> {
        if let Some(views) = value.get_mut("views").and_then(Value::as_array_mut) {
            for view in views {
                let kind = view["type"].as_str().unwrap_or("").to_string();
                if let Some(document) = view.get_mut("document") {
                    match kind.as_str() {
                        "graph" => graphmap::normalize(app_data, document)?,
                        "tabular" => tabular::normalize(app_data, document)?,
                        _ => (),
                    }
                }
            }
        }
        Ok(())
    }
    fn validate(_: ContentType, value: &Value) -> Result<(), String> {
        if let Some(navigation) = value.get("navigation") { super::navigation::validate(navigation)?; }
        if value["schemaVersion"] != 1
            || !value["revision"]
                .as_u64()
                .is_some_and(|v| v <= 9_007_199_254_740_991)
        {
            return Err("Unsupported flow views schema or revision".into());
        }
        let mut ids = HashSet::new();
        let mut names = HashSet::new();
        for view in value["views"].as_array().ok_or("Invalid view catalog")? {
            let id = graphmap::id(&view["id"])?;
            let kind = view["type"].as_str().ok_or("Invalid view type")?;
            if !ids.insert(id)
                || !(id == kind
                    || id.strip_prefix(kind).is_some_and(|suffix| {
                        suffix
                            .strip_prefix('-')
                            .is_some_and(|id| content_path::parse_id(id).is_ok())
                    }))
            {
                return Err("Invalid or duplicated view ID".into());
            }
            let name = view["name"].as_str().ok_or("Invalid view name")?;
            if name.trim().is_empty()
                || name.encode_utf16().count() > 100
                || !names.insert((kind, name.trim().to_lowercase()))
            {
                return Err("Invalid or duplicated view name".into());
            }
            match kind {
                "graph" => graphmap::validate(&view["document"])?,
                "tabular" => tabular::validate(&view["document"])?,
                _ => return Err("Unknown view type".into()),
            }
        }
        Ok(())
    }
}

pub(crate) fn visit_references(value: &mut Value, visit: &mut impl FnMut(&mut Value)) {
    if let Some(object) = value.as_object_mut() {
        if let Some(info) = object.get_mut("contentsInfo") {
            visit(info);
        }
        for (key, value) in object {
            if key != "contentsInfo" {
                visit_references(value, visit);
            }
        }
    } else if let Some(items) = value.as_array_mut() {
        for item in items {
            visit_references(item, visit);
        }
    }
}

pub(crate) fn rebind(library: &Path, story: &str, value: &mut Value) -> Result<(), String> {
    let contents: HashMap<_, _> = content_path::list(library, story)?
        .into_iter()
        .map(|info| (info.access_id.to_lowercase(), info))
        .collect();
    visit_references(value, &mut |reference| {
        if let Some(id) = reference["access_id"].as_str().map(str::to_lowercase) {
            if let Some(info) = contents.get(&id) {
                *reference = serde_json::to_value(info).expect("ContentsInfo is serializable");
            } else if let Some(object) = reference.as_object_mut() {
                object.insert("story_name".into(), story.into());
            }
        }
    });
    Ok(())
}

pub(crate) fn remap_copy(value: &mut Value, story: &str, ids: &HashMap<String, String>) {
    visit_references(value, &mut |reference| {
        if let Some(old) = reference["access_id"].as_str().map(str::to_lowercase) {
            if let Some(new) = ids.get(&old) {
                reference["access_id"] = new.clone().into();
            }
            reference["story_name"] = story.into();
        }
    });
    value["revision"] = 1.into();
}
