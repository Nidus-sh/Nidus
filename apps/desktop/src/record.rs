//! Shows any Convex result the way the Mac app's record pages do: plain fields
//! as `LabeledContent` rows (label on the left, value on the right), and arrays
//! of objects as compact tables inside cards.

use gpui::{div, prelude::*, px, rgb, AnyElement, FontWeight, SharedString};
use serde_json::{Map, Value};

use crate::ui::{self, alpha, badge, humanize, show, theme, tone_for};

/// Keys never shown: ids, internal flags, raw JSON blobs, signed URLs.
pub fn hidden(key: &str) -> bool {
    key == "id"
        || key == "_id"
        || key == "_creationTime"
        || key.ends_with("Id")
        || key.ends_with("Ids")
        || key.ends_with("Json")
        || key.ends_with("Url")
        || key == "url"
        || key.starts_with("can")
        || matches!(
            key,
            "features" | "fixtureTags" | "sampleAllowed" | "sampleSyncAllowed" | "capped" | "issuesCapped" | "strokes" | "signatureSvg" | "isArchived" | "hardDeleteEnabled"
        )
}

fn is_badge(key: &str) -> bool {
    matches!(key, "status" | "state" | "statusLabel" | "lifecycle" | "renewalState" | "severity" | "personStatus")
}

/// The columns a table of rows shows: the first plain keys, most useful first.
pub fn auto_columns(rows: &[Value]) -> Vec<String> {
    let Some(Value::Object(first)) = rows.first() else { return Vec::new() };
    let preferred = [
        "assetTag", "tag", "sku", "reference", "code", "title", "name", "displayName", "assetName", "label", "key", "personName", "recipientName",
        "action", "movementType", "kind", "quantity", "locationName", "path", "status", "state", "createdAt", "assignedAt", "returnedAt", "day",
        "dueDay", "done",
    ];
    let mut columns: Vec<String> = preferred.iter().filter(|k| first.get(**k).is_some_and(|v| !v.is_object() && !v.is_array())).map(|k| k.to_string()).collect();
    for (key, value) in first {
        if columns.len() >= 6 {
            break;
        }
        if hidden(key) || columns.contains(key) || value.is_object() || value.is_array() {
            continue;
        }
        columns.push(key.clone());
    }
    columns.truncate(6);
    columns
}

pub fn cell(key: &str, row: &Value) -> AnyElement {
    let value = row.get(key).unwrap_or(&Value::Null);
    let text = show(key, value, row);
    if is_badge(key) && !text.is_empty() {
        badge(text.clone(), tone_for(value.as_str().unwrap_or(&text))).into_any_element()
    } else if text.is_empty() {
        div().text_color(rgb(theme().muted)).child("—").into_any_element()
    } else if matches!(key, "assetTag" | "sku" | "code" | "reference" | "tag") {
        div().truncate().font_family(ui::mono_font()).text_size(px(12.)).child(text).into_any_element()
    } else {
        div().truncate().child(text).into_any_element()
    }
}

/// `LabeledContent` rows for the plain fields of `object`. None when there are none.
pub fn fields(object: &Map<String, Value>, record: &Value) -> Option<AnyElement> {
    let t = theme();
    let mut rows = div().flex().flex_col();
    let mut count = 0;
    for (key, value) in object {
        if hidden(key) || value.is_object() || matches!(value, Value::Array(items) if items.iter().any(Value::is_object)) {
            continue;
        }
        // `status` next to `statusLabel`: show the label once. Currency codes go with their amounts.
        if object.contains_key(&format!("{key}Label")) || key.ends_with("Currency") || key == "currency" {
            continue;
        }
        let text = show(key, value, record);
        if text.is_empty() {
            continue;
        }
        let tone_source = if key.ends_with("Label") { object.get(key.trim_end_matches("Label")).and_then(Value::as_str).unwrap_or(&text).to_string() } else { value.as_str().unwrap_or_default().to_string() };
        let shown: AnyElement = if is_badge(key) {
            badge(text, tone_for(&tone_source)).into_any_element()
        } else {
            div().text_right().child(text).into_any_element()
        };
        let mut row = div()
            .flex()
            .items_start()
            .justify_between()
            .gap_4()
            .py(px(6.))
            .child(div().flex_none().text_color(rgb(t.muted)).child(humanize(key)))
            .child(div().flex().justify_end().min_w(px(0.)).child(shown));
        if count > 0 {
            row = row.border_t_1().border_color(alpha(t.border, 0.7));
        }
        rows = rows.child(row);
        count += 1;
    }
    (count > 0).then(|| rows.into_any_element())
}

pub type RowClick = Box<dyn Fn(&gpui::ClickEvent, &mut gpui::Window, &mut gpui::App)>;

/// A compact table. `actions(row, index)` adds link buttons at the end of a row;
/// `on_row` makes a row open something (an asset, a stock item).
pub fn table(
    id: SharedString,
    rows: &[Value],
    actions: &mut dyn FnMut(&Value, usize) -> Option<AnyElement>,
    on_row: &mut dyn FnMut(&Value, usize) -> Option<RowClick>,
) -> AnyElement {
    let t = theme();
    let columns = auto_columns(rows);
    let mut header = div().flex().gap_3().pb_1().text_size(px(11.)).font_weight(FontWeight::MEDIUM).text_color(rgb(t.muted)).border_b_1().border_color(rgb(t.border));
    for column in &columns {
        header = header.child(div().flex_1().truncate().child(humanize(column)));
    }
    let mut table = div().flex().flex_col().child(header);
    for (index, row) in rows.iter().enumerate().take(200) {
        let mut line = div().id((id.clone(), index)).flex().items_center().gap_3().py(px(5.)).rounded(px(4.));
        if index > 0 {
            line = line.border_t_1().border_color(alpha(t.border, 0.6));
        }
        for column in &columns {
            line = line.child(div().flex().flex_1().overflow_hidden().child(cell(column, row)));
        }
        if let Some(extra) = actions(row, index) {
            line = line.child(div().flex_none().child(extra));
        }
        if let Some(handler) = on_row(row, index) {
            line = line.cursor_pointer().hover(|s| s.bg(rgb(theme().raised))).on_click(handler);
        }
        table = table.child(line);
    }
    if rows.len() > 200 {
        table = table.child(div().pt_1().child(ui::caption(format!("Showing 200 of {}.", rows.len()))));
    }
    table.into_any_element()
}
