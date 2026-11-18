//! Decoded shapes for the Convex functions the desktop app calls. Mirrors the
//! Swift models in `apps/ios/Core/Backend`. Fields are optional or defaulted so a
//! new server field never breaks decoding.

use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Page<T> {
    #[serde(default = "Vec::new")]
    pub page: Vec<T>,
    #[serde(default)]
    pub is_done: bool,
    #[serde(default)]
    pub continue_cursor: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AssetSummary {
    #[serde(rename = "_id")]
    pub id: String,
    pub asset_tag: String,
    pub name: String,
    pub make: Option<String>,
    pub model: Option<String>,
    pub status_label: String,
    pub condition_label: String,
    pub category_name: String,
    pub location_name: Option<String>,
    pub assignee_name: Option<String>,
    pub is_archived: bool,
}
