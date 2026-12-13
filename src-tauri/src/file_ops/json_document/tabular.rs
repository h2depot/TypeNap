//! Tabular retains row/column identities, references, dimensions and cell text.
use super::graphmap::{id, reference};
use serde_json::Value;
use std::{collections::HashSet, path::Path};

fn size(value: Option<&Value>, min: f64, max: f64) -> bool {
    value.is_none_or(|value| {
        value
            .as_f64()
            .is_some_and(|n| n.is_finite() && n >= min && n <= max)
    })
}
pub(crate) fn validate(value: &Value) -> Result<(), String> {
    if value["schemaVersion"] != 2 {
        return Err("Unsupported Tabular schema".into());
    }
    let data = &value["data"];
    let columns = data["columns"]
        .as_array()
        .ok_or("Invalid Tabular columns")?;
    let rows = data["rows"].as_array().ok_or("Invalid Tabular rows")?;
    if !size(data.get("headingWidth"), 160.0, 640.0) {
        return Err("Invalid heading width".into());
    }
    let mut column_ids = HashSet::new();
    for column in columns {
        if !column_ids.insert(id(&column["id"])?)
            || !column["title"].is_string()
            || !size(column.get("width"), 120.0, 1600.0)
        {
            return Err("Invalid Tabular column".into());
        }
    }
    let mut row_ids = HashSet::new();
    for row in rows {
        if !row_ids.insert(id(&row["id"])?) || !size(row.get("height"), 64.0, 1200.0) {
            return Err("Invalid Tabular row".into());
        }
        match row["kind"].as_str() {
            Some("note") if row["name"].is_string() && row["summary"].is_string() => (),
            Some("element")
                if matches!(
                    row["element"]["type"].as_str(),
                    Some("character" | "world" | "entity")
                ) && row["element"]["data"]["name"].is_string() =>
            {
                id(&row["element"]["id"])?;
                reference(&row["element"]["data"])?;
            }
            _ => return Err("Invalid Tabular row kind".into()),
        }
    }
    for (row_id, cells) in data["cells"].as_object().ok_or("Invalid Tabular cells")? {
        if !row_ids.contains(row_id.as_str()) {
            return Err("Unknown cell row".into());
        }
        for (column_id, cell) in cells.as_object().ok_or("Invalid cell map")? {
            if !column_ids.contains(column_id.as_str())
                || !cell
                    .as_object()
                    .is_some_and(|o| o.len() == 1 && cell["text"].is_string())
            {
                return Err("Invalid Tabular cell".into());
            }
        }
    }
    Ok(())
}
pub(crate) fn normalize(app_data: &Path, value: &mut Value) -> Result<(), String> {
    if let Some(rows) = value
        .get_mut("data")
        .and_then(|data| data.get_mut("rows"))
        .and_then(Value::as_array_mut)
    {
        for row in rows {
            if row["kind"] == "element" {
                if let Some(data) = row
                    .get_mut("element")
                    .and_then(|element| element.get_mut("data"))
                {
                    if let Some(object) = data.as_object_mut() {
                        object.remove("theme");
                    }
                    crate::file_ops::image_rename::normalize_object_references(app_data, data)?;
                }
            }
        }
    }
    Ok(())
}
