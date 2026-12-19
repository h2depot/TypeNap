//! Existing Character, World and Entity editor rules. No persistence or locking.
use super::{super::contents_info::ContentType, JsonDocumentSpec};
use crate::file_ops::{image_rename, template_manager};
use serde_json::Value;
use std::{collections::HashSet, path::Path};

pub(crate) struct ObjectDocument;

impl JsonDocumentSpec for ObjectDocument {
    fn check_kind(kind: ContentType) -> Result<(), String> {
        match kind {
            ContentType::Character | ContentType::World | ContentType::Entity => Ok(()),
            ContentType::Txt => Err("Txt content must use txt_editor".into()),
            ContentType::FlowViews => Err("Flow views must use their dedicated commands".into()),
        }
    }

    fn initial_data(
        app_data: &Path,
        kind: ContentType,
        name: &str,
        template_ids: &[String],
    ) -> Result<Value, String> {
        let stack =
            template_manager::initial_stack_at(&app_data.join("templates"), kind, template_ids)?;
        let mut initial = match kind {
            ContentType::Character => serde_json::json!({
                "name": name, "summary": "", "imagePaths": [],
                "role": "", "profile": "", "personality": "", "notes": ""
            }),
            _ => serde_json::json!({"name": name, "summary": "", "imagePaths": []}),
        };
        initial["templateStack"] = stack;
        Ok(initial)
    }

    fn normalize(app_data: &Path, content: &mut Value) -> Result<(), String> {
        image_rename::normalize_object_references(app_data, content)
    }

    fn validate(kind: ContentType, content: &Value) -> Result<(), String> {
        validate_images(content)?;
        template_manager::validate_document(content, kind)
    }
}

fn validate_images(content: &Value) -> Result<(), String> {
    let Some(images) = content.get("imagePaths") else {
        return Ok(());
    };
    let images = images.as_array().ok_or("imagePaths must be an array")?;
    if images.len() > 3 {
        return Err("An object can contain at most 3 images".into());
    }
    let mut seen = HashSet::new();
    for image in images {
        let path = image
            .as_str()
            .filter(|path| !path.trim().is_empty())
            .ok_or("Image paths must be non-empty strings")?;
        if !seen.insert(path) {
            return Err("An image cannot be registered twice".into());
        }
    }
    Ok(())
}
