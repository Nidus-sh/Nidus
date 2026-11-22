//! Line icons standing in for the Mac app's SF Symbols, drawn for this app on a
//! 24-pt grid. GPUI paints an SVG as a mask in the element's text color, so the
//! stroke color here does not matter. Also the Nidus nest mark (from the web favicon).

use std::borrow::Cow;

use gpui::{AssetSource, Result, SharedString};

const OPEN: &str = r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">"#;

fn body(name: &str) -> Option<&'static str> {
    Some(match name {
        "dashboard" => r#"<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>"#,
        "inbox" => r#"<path d="M3.5 13.5h5l1.5 2.5h4l1.5-2.5h5"/><path d="M5.5 5.5h13l2 8v4a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-4z"/>"#,
        "scan" => r#"<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="M8 8.5v7M11 8.5v7M13.5 8.5v7M16 8.5v7"/>"#,
        "assets" => r#"<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>"#,
        "inventory" => r#"<rect x="3" y="4" width="18" height="5" rx="1.2"/><path d="M5 9v9.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V9"/><path d="M10 13h4"/>"#,
        "invoices" => r#"<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>"#,
        "licenses" => r#"<circle cx="8" cy="15" r="4"/><path d="M11 12 20 3M16 7l3 3M14.5 8.5l2 2"/>"#,
        "contracts" => r#"<path d="M4 18c3-6 5-9 6.5-9 2 0-1.5 7 .5 7 1.5 0 2.5-3 4-3 1 0 .8 2 2 2h3"/><path d="M4 21h16"/>"#,
        "repairs" => r#"<path d="M14.5 6.5a4 4 0 0 0 5 5l-8.5 8.5a2.1 2.1 0 0 1-3-3z"/><path d="M14.5 6.5 17 4l3 3-2.5 2.5"/>"#,
        "locations" => r#"<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>"#,
        "categories" => r#"<path d="M3.5 12.5V4.5a1 1 0 0 1 1-1h8l8 8-9 9z"/><circle cx="8" cy="8" r="1.4"/>"#,
        "projects" => r#"<path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>"#,
        "mileage" => r#"<path d="M4.5 17a8.5 8.5 0 1 1 15 0"/><path d="M12 13.5 16 9"/><circle cx="12" cy="14" r="1.2"/>"#,
        "time" => r#"<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>"#,
        "vehicles" => r#"<path d="M5 16.5V12l2-5h10l2 5v4.5"/><path d="M3.5 16.5h17v1.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1zM5 12h14"/><circle cx="8" cy="14.3" r=".6"/><circle cx="16" cy="14.3" r=".6"/>"#,
        "approvals" => r#"<path d="M12 3l2.2 1.6 2.7-.2.9 2.6 2.3 1.5-.8 2.6.8 2.6-2.3 1.5-.9 2.6-2.7-.2L12 19.2l-2.2-1.6-2.7.2-.9-2.6-2.3-1.5.8-2.6-.8-2.6 2.3-1.5.9-2.6 2.7.2z"/><path d="m8.8 11.2 2.2 2.2 4.2-4.2"/>"#,
        "discovery" => r#"<circle cx="12" cy="12" r="1.6"/><path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.5 5.5a9.2 9.2 0 0 0 0 13M18.5 5.5a9.2 9.2 0 0 1 0 13"/>"#,
        "people" => r#"<circle cx="9" cy="8.5" r="3.3"/><path d="M3 19.5c.6-3.4 3-5.3 6-5.3s5.4 1.9 6 5.3"/><path d="M15.5 5.6a3.2 3.2 0 0 1 0 6M17.5 14.6c1.8.7 3 2.4 3.5 4.9"/>"#,
        "directory" => r#"<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="11" r="2.2"/><path d="M5.8 16.5c.5-1.7 1.7-2.7 3.2-2.7s2.7 1 3.2 2.7M14.5 10h3.5M14.5 13.5h3.5"/>"#,
        "receipts" => r#"<path d="M6 3.5h12v17l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4z"/><path d="M9 8.5h6M9 12h6M9 15.5h3"/>"#,
        "lifecycle" => r#"<path d="M4 6.5l1.5 1.5L8 5.5M4 12.5 5.5 14 8 11.5M4 18.5 5.5 20 8 17.5"/><path d="M11 7h9M11 13h9M11 19h9"/>"#,
        "loaners" => r#"<rect x="5" y="5" width="14" height="10" rx="1.5"/><path d="M3 18.5h18"/>"#,
        "support" => r#"<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/><path d="m6 6 3.5 3.5M14.5 14.5 18 18M18 6l-3.5 3.5M9.5 14.5 6 18"/>"#,
        "reports" => r#"<path d="M4 20h16"/><rect x="5.5" y="11" width="3" height="6.5" rx=".6"/><rect x="10.5" y="6" width="3" height="11.5" rx=".6"/><rect x="15.5" y="9" width="3" height="8.5" rx=".6"/>"#,
        "budgets" => r#"<rect x="3" y="6.5" width="18" height="11" rx="1.6"/><circle cx="12" cy="12" r="2.4"/><path d="M6.5 9.5v5M17.5 9.5v5"/>"#,
        "exports" => r#"<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M4.5 15.5v3a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-3"/>"#,
        "imports" => r#"<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4.5 15.5v3a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-3"/>"#,
        "bugReports" => r#"<rect x="7.5" y="8" width="9" height="11.5" rx="4.5"/><path d="M9.5 8a2.5 2.5 0 0 1 5 0M12 11v8.5M7.5 12H4M20 12h-3.5M7.5 16.5H4.5M19.5 16.5h-3M8.5 8.8 6 6.5M15.5 8.8 18 6.5"/>"#,
        "users" => r#"<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="10" r="3"/><path d="M6.5 18.2c1.1-2 3-3.2 5.5-3.2s4.4 1.2 5.5 3.2"/>"#,
        "groups" => r#"<circle cx="12" cy="8" r="2.8"/><circle cx="5.5" cy="10" r="2.2"/><circle cx="18.5" cy="10" r="2.2"/><path d="M7.5 19c.5-3 2.2-4.8 4.5-4.8s4 1.8 4.5 4.8M2.5 18c.3-2 1.4-3.3 3-3.6M21.5 18c-.3-2-1.4-3.3-3-3.6"/>"#,
        "entra" => r#"<circle cx="8.5" cy="12" r="4.5"/><path d="M13 12h8M18 12v3M21 12v2.5"/>"#,
        "integrations" => r#"<path d="M9 4.5h4v2a1.8 1.8 0 0 0 3.6 0v-2h2.9v5h-2a1.8 1.8 0 0 0 0 3.6h2v6.4h-15v-15z"/>"#,
        "alerts" => r#"<path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>"#,
        "features" => r#"<rect x="3" y="5" width="18" height="6" rx="3"/><circle cx="16.5" cy="8" r="1.6"/><rect x="3" y="13" width="18" height="6" rx="3"/><circle cx="7.5" cy="16" r="1.6"/>"#,
        "billing" => r#"<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M3 10h18M6.5 15h4"/>"#,
        "finance" => r#"<path d="M3.5 9 12 4l8.5 5zM5.5 9.5v7.5M10 9.5v7.5M14 9.5v7.5M18.5 9.5v7.5M3.5 20h17"/>"#,
        "ai" => r#"<path d="M10 3.5 11.6 8 16 9.6 11.6 11.2 10 15.6 8.4 11.2 4 9.6 8.4 8z"/><path d="M17.5 13.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>"#,
        "api" => r#"<rect x="9.5" y="3.5" width="5" height="4.5" rx="1"/><rect x="3" y="16" width="5" height="4.5" rx="1"/><rect x="16" y="16" width="5" height="4.5" rx="1"/><path d="M12 8v4M5.5 16v-2a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v2"/>"#,
        "audit" => r#"<path d="M7 3.5h10a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2z"/><path d="M8.5 8h7M8.5 12h7M8.5 16h4"/>"#,
        "branding" => r#"<path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.3-1-1.6-1-2.7 0-.9.7-1.6 1.7-1.6h2a3.5 3.5 0 0 0 3.5-3.6C20 6.9 16.4 3.5 12 3.5z"/><circle cx="7.8" cy="11" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15" cy="8" r="1"/>"#,
        "ownerRecovery" => r#"<path d="M12 3 19.5 6v5.5c0 4.5-3.2 8.2-7.5 9.5-4.3-1.3-7.5-5-7.5-9.5V6z"/><rect x="9" y="11" width="6" height="4.5" rx=".8"/><path d="M10.2 11V9.6a1.8 1.8 0 0 1 3.6 0V11"/>"#,
        "featureRequests" => r#"<path d="M9 17.5h6M10 20.5h4"/><path d="M12 3.5a6 6 0 0 0-3.7 10.7c.5.4.7 1 .7 1.6v1.7h6v-1.7c0-.6.2-1.2.7-1.6A6 6 0 0 0 12 3.5z"/>"#,
        "account" => r#"<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="10" r="3"/><path d="M6.5 18.2c1.1-2 3-3.2 5.5-3.2s4.4 1.2 5.5 3.2"/>"#,
        "plus" => r#"<path d="M12 5v14M5 12h14"/>"#,
        "search" => r#"<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>"#,
        "reload" => r#"<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4.2h-4.2"/>"#,
        "chevron-left" => r#"<path d="m14.5 5.5-6.5 6.5 6.5 6.5"/>"#,
        "chevron-right" => r#"<path d="m9.5 5.5 6.5 6.5-6.5 6.5"/>"#,
        "chevron-down" => r#"<path d="m5.5 9.5 6.5 6.5 6.5-6.5"/>"#,
        "chevron-up-down" => r#"<path d="m8 9.5 4-4 4 4M8 14.5l4 4 4-4"/>"#,
        "ellipsis" => r#"<circle cx="6" cy="12" r=".9"/><circle cx="12" cy="12" r=".9"/><circle cx="18" cy="12" r=".9"/>"#,
        "check" => r#"<path d="m5 12.5 4.5 4.5L19 7.5"/>"#,
        "warning" => r#"<path d="M12 4 21 19.5H3z"/><path d="M12 10v4.5M12 17.2v.1"/>"#,
        "sort-up" => r#"<path d="m7 14 5-5 5 5"/>"#,
        "sort-down" => r#"<path d="m7 10 5 5 5-5"/>"#,
        "close" => r#"<path d="M6 6l12 12M18 6 6 18"/>"#,
        "external" => r#"<path d="M14 4.5h5.5V10M19.5 4.5 11 13"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>"#,
        _ => return None,
    })
}

/// The nest mark in three layers: the amber arc, the light arc, the dot.
const NEST_TOP: &str = r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none"><path d="M6.6 15.2C8.3 9.9 11.7 7.1 16 7.1s7.7 2.8 9.4 8.1" stroke="black" stroke-width="3" stroke-linecap="round"/></svg>"#;
const NEST_BOTTOM: &str = r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none"><path d="M8.4 19.4c1.7 3.6 4.4 5.6 7.6 5.6s5.9-2 7.6-5.6" stroke="black" stroke-width="3" stroke-linecap="round"/><circle cx="16" cy="15.4" r="3" fill="black"/></svg>"#;

pub struct Assets;

impl AssetSource for Assets {
    fn load(&self, path: &str) -> Result<Option<Cow<'static, [u8]>>> {
        let svg = match path {
            "nest/top.svg" => Some(NEST_TOP.to_string()),
            "nest/bottom.svg" => Some(NEST_BOTTOM.to_string()),
            _ => path
                .strip_prefix("icons/")
                .and_then(|p| p.strip_suffix(".svg"))
                .and_then(body)
                .map(|inner| format!("{OPEN}{inner}</svg>")),
        };
        Ok(svg.map(|s| Cow::Owned(s.into_bytes())))
    }

    fn list(&self, _path: &str) -> Result<Vec<SharedString>> {
        Ok(Vec::new())
    }
}

/// The asset path for a section key or icon name; unknown names fall back to a dot grid.
pub fn path(name: &str) -> SharedString {
    if body(name).is_some() {
        format!("icons/{name}.svg").into()
    } else {
        "icons/dashboard.svg".into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_section_has_an_icon_that_parses() {
        for section in crate::sections::SECTIONS {
            assert!(body(section.key).is_some(), "no icon for {}", section.key);
        }
        let assets = Assets;
        let mut names: Vec<String> = crate::sections::SECTIONS.iter().map(|s| s.key.to_string()).collect();
        names.extend(["plus", "search", "reload", "chevron-left", "chevron-right", "chevron-down", "chevron-up-down", "ellipsis", "check", "warning", "sort-up", "sort-down", "close", "external", "nest/top", "nest/bottom"].map(String::from));
        for name in names {
            let path = if name.starts_with("nest") { format!("{name}.svg") } else { format!("icons/{name}.svg") };
            let bytes = assets.load(&path).unwrap().unwrap();
            usvg::Tree::from_data(&bytes, &usvg::Options::default()).unwrap_or_else(|e| panic!("{name}: {e}"));
        }
    }
}
