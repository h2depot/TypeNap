//! JSON persistence shared by document kinds; kind-specific rules live separately.
pub(crate) mod flow_views;
pub(crate) mod navigation;
pub(crate) mod graphmap;
pub(crate) mod object;
pub(crate) mod storage;
pub(crate) mod tabular;

use super::contents_info::ContentType;
use serde_json::Value;
use std::path::Path;

pub(crate) trait JsonDocumentSpec {
    fn check_kind(kind: ContentType) -> Result<(), String>;
    fn initial_data(
        app_data: &Path,
        kind: ContentType,
        name: &str,
        template_ids: &[String],
    ) -> Result<Value, String>;
    fn normalize(app_data: &Path, content: &mut Value) -> Result<(), String>;
    fn validate(kind: ContentType, content: &Value) -> Result<(), String>;
}

#[cfg(test)]
mod tests;
