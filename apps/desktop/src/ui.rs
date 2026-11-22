//! The look of the Mac app (`apps/ios/NidusMac/Support`): system light and dark
//! colors, the company tint, bordered and prominent buttons, capsule status
//! badges, cards, and how values are shown (dates, money, labels).

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};

use gpui::{div, prelude::*, px, rgb, rgba, svg, Div, ElementId, FontWeight, Hsla, SharedString, Stateful, Svg};
use serde_json::Value;

#[derive(Clone, Copy)]
pub struct Theme {
    pub dark: bool,
    /// Window background (`.background`).
    pub bg: u32,
    /// Source-list sidebar.
    pub sidebar: u32,
    /// `.background.secondary`: cards and grouped form boxes.
    pub card: u32,
    /// Hover and pressed fills.
    pub raised: u32,
    /// Text field background.
    pub field: u32,
    /// Bordered button face.
    pub control: u32,
    pub control_border: u32,
    /// `.separator`.
    pub border: u32,
    /// Every other table row.
    pub row_alt: u32,
    pub fg: u32,
    /// `.secondary`.
    pub muted: u32,
    /// The tint: the company's primary, kept readable on this background.
    pub accent: u32,
    pub on_accent: u32,
    /// The highlight: the company's accent color, for icons and KPIs.
    pub highlight: u32,
    pub danger: u32,
    pub warning: u32,
    pub success: u32,
    pub info: u32,
}

/// The Nidus brand (`BrandTheme.nidus` in apps/ios/Core/Brand.swift).
pub const NIDUS_PRIMARY: u32 = 0x143531;
pub const NIDUS_ACCENT: u32 = 0x1f8a7b;

static PRIMARY: AtomicU32 = AtomicU32::new(NIDUS_PRIMARY);
static HIGHLIGHT: AtomicU32 = AtomicU32::new(NIDUS_ACCENT);
static DARK: AtomicBool = AtomicBool::new(false);

pub fn set_dark(dark: bool) {
    DARK.store(dark, Ordering::Relaxed);
}

pub fn theme() -> Theme {
    let dark = DARK.load(Ordering::Relaxed);
    let (bg, sidebar, card, raised, field, control, control_border, border, row_alt, fg, muted) = if dark {
        (0x1e1e1e, 0x262628, 0x2a2a2c, 0x3a3a3c, 0x1c1c1e, 0x48484a, 0x48484a, 0x3d3d40, 0x232325, 0xf2f2f7, 0x98989d)
    } else {
        (0xffffff, 0xf0f0f2, 0xf5f5f7, 0xe8e8ed, 0xffffff, 0xffffff, 0xc7c7cc, 0xdedee3, 0xf5f5f7, 0x1d1d1f, 0x6e6e73)
    };
    let accent = readable(PRIMARY.load(Ordering::Relaxed), bg, 4.5);
    let highlight = readable(HIGHLIGHT.load(Ordering::Relaxed), bg, 3.0);
    Theme {
        dark,
        bg,
        sidebar,
        card,
        raised,
        field,
        control,
        control_border,
        border,
        row_alt,
        fg,
        muted,
        accent,
        on_accent: if contrast(0xffffff, accent) >= contrast(0x1d1d1f, accent) { 0xffffff } else { 0x1d1d1f },
        highlight,
        danger: if dark { 0xff453a } else { 0xff3b30 },
        warning: if dark { 0xff9f0a } else { 0xff9500 },
        success: if dark { 0x30d158 } else { 0x28cd41 },
        info: if dark { 0x0a84ff } else { 0x007aff },
    }
}

fn parse_hex(hex: Option<&str>) -> Option<u32> {
    hex.map(|h| h.trim().trim_start_matches('#'))
        .filter(|h| h.len() == 6)
        .and_then(|h| u32::from_str_radix(h, 16).ok())
}

/// Paints with the company's colors (`#rrggbb`), or the Nidus brand.
pub fn set_brand(primary: Option<&str>, accent: Option<&str>) {
    PRIMARY.store(parse_hex(primary).unwrap_or(NIDUS_PRIMARY), Ordering::Relaxed);
    HIGHLIGHT.store(parse_hex(accent).unwrap_or(NIDUS_ACCENT), Ordering::Relaxed);
}

fn channel(c: u32, shift: u32) -> f32 {
    let v = ((c >> shift) & 0xff) as f32 / 255.;
    if v <= 0.03928 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
}

fn luminance(c: u32) -> f32 {
    0.2126 * channel(c, 16) + 0.7152 * channel(c, 8) + 0.0722 * channel(c, 0)
}

fn contrast(a: u32, b: u32) -> f32 {
    let (la, lb) = (luminance(a), luminance(b));
    (la.max(lb) + 0.05) / (la.min(lb) + 0.05)
}

fn mix(a: u32, b: u32, t: f32) -> u32 {
    let ch = |shift: u32| {
        let x = ((a >> shift) & 0xff) as f32;
        let y = ((b >> shift) & 0xff) as f32;
        ((x + (y - x) * t).round() as u32) << shift
    };
    ch(16) | ch(8) | ch(0)
}

/// The color moved toward white or black until it reads on `bg` (`RGB.readable` in Brand.swift).
pub fn readable(color: u32, bg: u32, minimum: f32) -> u32 {
    let toward = if luminance(bg) < 0.5 { 0xffffff } else { 0x000000 };
    let mut step = 0.;
    let mut out = color;
    while contrast(out, bg) < minimum && step < 1. {
        step += 0.05;
        out = mix(color, toward, step);
    }
    out
}

/// `0xrrggbb` with an alpha (0–1).
pub fn alpha(color: u32, a: f32) -> Hsla {
    rgba((color << 8) | ((a.clamp(0., 1.) * 255.) as u32)).into()
}

pub fn icon(name: &str, size: f32, color: u32) -> Svg {
    svg().path(crate::icons::path(name)).w(px(size)).h(px(size)).flex_none().text_color(rgb(color))
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// `.borderedProminent`: the tint, filled.
    Primary,
    /// `.bordered`.
    Secondary,
    /// A bordered button with red text (destructive role).
    Danger,
    /// `.link`: tinted text, no frame.
    Ghost,
}

pub fn button(id: impl Into<ElementId>, label: impl Into<SharedString>, kind: Kind) -> Stateful<Div> {
    let t = theme();
    let base = div()
        .id(id)
        .flex()
        .flex_none()
        .items_center()
        .justify_center()
        .gap_1()
        .h(px(24.))
        .px(px(10.))
        .rounded(px(6.))
        .text_size(px(13.))
        .cursor_pointer()
        .child(label.into());
    match kind {
        Kind::Primary => base.bg(rgb(t.accent)).text_color(rgb(t.on_accent)).font_weight(FontWeight::MEDIUM).hover(|s| s.opacity(0.9)),
        Kind::Secondary | Kind::Danger => base
            .bg(rgb(t.control))
            .border_1()
            .border_color(rgb(t.control_border))
            .shadow_xs()
            .text_color(rgb(if kind == Kind::Danger { t.danger } else { t.fg }))
            .hover(move |s| s.bg(rgb(t.raised))),
        Kind::Ghost => base.px(px(2.)).text_color(rgb(t.accent)).hover(|s| s.opacity(0.75)),
    }
}

/// A large button (`.controlSize(.large)`), full width.
pub fn large(button: Stateful<Div>) -> Stateful<Div> {
    button.h(px(32.)).w_full().rounded(px(7.))
}

/// A toolbar icon button: no frame until hovered.
pub fn tool(id: impl Into<ElementId>, icon_name: &str) -> Stateful<Div> {
    let t = theme();
    div()
        .id(id)
        .flex()
        .flex_none()
        .items_center()
        .justify_center()
        .w(px(30.))
        .h(px(28.))
        .rounded(px(6.))
        .cursor_pointer()
        .hover(move |s| s.bg(rgb(t.raised)))
        .child(icon(icon_name, 17., t.muted))
}

pub fn disabled(button: Stateful<Div>, off: bool) -> Stateful<Div> {
    if off { button.opacity(0.45).cursor_default() } else { button }
}

/// `.largeTitle.weight(.semibold)`.
pub fn title(text: impl Into<SharedString>) -> Div {
    div().text_size(px(26.)).font_weight(FontWeight::SEMIBOLD).child(text.into())
}

pub fn muted(text: impl Into<SharedString>) -> Div {
    div().text_color(rgb(theme().muted)).child(text.into())
}

pub fn caption(text: impl Into<SharedString>) -> Div {
    div().text_size(px(11.)).text_color(rgb(theme().muted)).child(text.into())
}

pub fn error_text(text: impl Into<SharedString>) -> Div {
    let t = theme();
    div().flex().items_start().gap_1p5().text_color(rgb(t.danger)).child(icon("warning", 15., t.danger)).child(div().flex_1().child(text.into()))
}

/// `Card`: a rounded box on the secondary background, optionally titled with an icon.
pub fn card() -> Div {
    let t = theme();
    div().flex().flex_col().gap_2p5().p_4().rounded(px(12.)).bg(rgb(t.card)).border_1().border_color(alpha(t.border, 0.8))
}

pub fn card_titled(title: impl Into<SharedString>, icon_name: Option<&str>) -> Div {
    let t = theme();
    let mut head = div().flex().items_center().gap_2().font_weight(FontWeight::SEMIBOLD);
    if let Some(name) = icon_name {
        head = head.child(icon(name, 16., t.highlight));
    }
    card().child(head.child(title.into()))
}

pub fn separator() -> Div {
    div().h(px(1.)).w_full().bg(rgb(theme().border))
}

#[derive(Clone, Copy)]
pub enum Tone {
    Neutral,
    Good,
    Warn,
    Bad,
    Info,
}

/// `StatusBadge`: a capsule tinted with its tone.
pub fn badge(text: impl Into<SharedString>, tone: Tone) -> Div {
    let t = theme();
    let color = match tone {
        Tone::Neutral => t.muted,
        Tone::Good => t.success,
        Tone::Warn => t.warning,
        Tone::Bad => t.danger,
        Tone::Info => t.info,
    };
    div()
        .flex_none()
        .px(px(7.))
        .py(px(1.))
        .rounded_full()
        .bg(alpha(color, 0.15))
        .text_size(px(11.))
        .font_weight(FontWeight::MEDIUM)
        .text_color(rgb(color))
        .child(text.into())
}

/// `StatusBadge.tone(forStatus:)`, plus a few more states the server sends.
pub fn tone_for(text: &str) -> Tone {
    let lower = text.to_lowercase().replace(' ', "_");
    match lower.as_str() {
        "in_stock" | "active" | "approved" | "signed" | "done" | "completed" | "ok" | "succeeded" | "available" | "returned"
        | "paid" | "synced" | "allowed" | "good" | "closed" | "complete" => Tone::Good,
        "in_repair" | "pending" | "submitted" | "on_hold" | "proposed" | "expiring" | "reserved" | "checked_out" | "requested"
        | "running" | "queued" | "due_soon" | "offboarding" | "renewal_due" | "notice_due" | "open" | "warning" | "fair" => {
            Tone::Warn
        }
        "lost" | "rejected" | "declined" | "conflict" | "failed" | "overdue" | "expired" | "cancelled" | "decision_passed"
        | "revoked" | "urgent" | "damaged" | "error" | "poor" => Tone::Bad,
        "assigned" | "planned" | "new" | "info" => Tone::Info,
        _ => Tone::Neutral,
    }
}

/// The system font of each platform, like SF on the Mac.
pub fn system_font() -> &'static str {
    if cfg!(windows) {
        "Segoe UI"
    } else if cfg!(target_os = "macos") {
        ".SystemUIFont"
    } else {
        "Cantarell"
    }
}

pub fn mono_font() -> &'static str {
    if cfg!(windows) {
        "Consolas"
    } else if cfg!(target_os = "macos") {
        "Menlo"
    } else {
        "DejaVu Sans Mono"
    }
}

// MARK: Formatting

/// `purchaseCostMinor` → "Purchase cost", `assetTag` → "Asset tag".
pub fn humanize(key: &str) -> String {
    let key = key.strip_suffix("Minor").unwrap_or(key);
    let key = key.strip_suffix("Json").unwrap_or(key);
    let key = match key {
        "displayName" | "brandName" | "fileName" | "userPrincipalName" => key,
        _ => key.strip_suffix("Name").filter(|k| !k.is_empty()).unwrap_or(key),
    };
    let mut out = String::new();
    for (i, ch) in key.chars().enumerate() {
        let prev = key[..key.char_indices().nth(i).map_or(key.len(), |(b, _)| b)].chars().last();
        if ch == '_' {
            out.push(' ');
        } else if ch.is_ascii_digit() && prev.is_some_and(|p| p.is_alphabetic()) {
            out.push(' ');
            out.push(ch);
        } else if ch.is_uppercase() && i > 0 {
            out.push(' ');
            out.extend(ch.to_lowercase());
        } else if i == 0 {
            out.extend(ch.to_uppercase());
        } else {
            out.push(ch);
        }
    }
    out.replace(" url", " URL").replace(" id", " ID").replace("Sku", "SKU")
}

/// `in_stock` → "In stock".
pub fn label(code: &str) -> String {
    let text = code.replace('_', " ");
    let mut chars = text.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
        None => String::new(),
    }
}

pub fn date_time(ms: f64) -> String {
    chrono::DateTime::from_timestamp_millis(ms as i64)
        .map(|utc| utc.with_timezone(&chrono::Local).format("%b %-d, %Y %-I:%M %p").to_string())
        .unwrap_or_default()
}

/// `2026-11-04` → "Nov 4, 2026".
pub fn day(text: &str) -> String {
    chrono::NaiveDate::parse_from_str(text, "%Y-%m-%d")
        .map(|d| d.format("%b %-d, %Y").to_string())
        .unwrap_or_else(|_| text.to_string())
}

pub fn money(minor: f64, currency: &str) -> String {
    let symbol = match currency.to_uppercase().as_str() {
        "USD" | "CAD" | "AUD" | "NZD" => "$",
        "EUR" => "€",
        "GBP" => "£",
        "JPY" => "¥",
        _ => "",
    };
    let major = minor / 100.;
    let negative = major < 0.;
    let whole = major.abs().trunc() as u64;
    let cents = ((major.abs() - major.abs().trunc()) * 100.).round() as u64;
    let mut digits = whole.to_string();
    let mut grouped = String::new();
    while digits.len() > 3 {
        let tail = digits.split_off(digits.len() - 3);
        grouped = format!(",{tail}{grouped}");
    }
    grouped = digits + &grouped;
    let sign = if negative { "-" } else { "" };
    if symbol.is_empty() {
        format!("{sign}{grouped}.{cents:02} {}", currency.to_uppercase())
    } else {
        format!("{sign}{symbol}{grouped}.{cents:02}")
    }
}

pub fn number(n: f64) -> String {
    if n.fract() == 0. && n.abs() < 1e15 {
        format!("{}", n as i64)
    } else {
        format!("{n:.2}")
    }
}

/// Shows one field of a record, using its key to pick a format. `record` is the
/// object it came from (for the currency next to an amount).
pub fn show(key: &str, value: &Value, record: &Value) -> String {
    match value {
        Value::Null => String::new(),
        Value::Bool(b) => if *b { "Yes" } else { "No" }.into(),
        Value::Number(n) => {
            let n = n.as_f64().unwrap_or_default();
            if key.ends_with("Minor") {
                let currency = ["currency", "purchaseCurrency", "unitCurrency", "budgetCurrency", "expenseCurrency"]
                    .iter()
                    .find_map(|k| record.get(*k).and_then(Value::as_str))
                    .unwrap_or("USD");
                money(n, currency)
            } else if (key.ends_with("Date") || key.ends_with("Day")) && n > 1e11 {
                // Stored as UTC midnight: show that calendar day.
                chrono::DateTime::from_timestamp_millis(n as i64).map(|d| d.format("%b %-d, %Y").to_string()).unwrap_or_default()
            } else if is_timestamp_key(key) && n > 1e11 {
                date_time(n)
            } else if key == "minutes" {
                format!("{}h {:02}m", (n as i64) / 60, (n as i64) % 60)
            } else {
                number(n)
            }
        }
        Value::String(s) => {
            if key.ends_with("Day") || key == "day" {
                day(s)
            } else if is_code_key(key) {
                label(s)
            } else {
                s.clone()
            }
        }
        Value::Array(items) => {
            let scalars: Vec<String> = items
                .iter()
                .filter_map(|item| match item {
                    Value::String(s) => Some(s.clone()),
                    Value::Number(n) => Some(number(n.as_f64().unwrap_or_default())),
                    Value::Object(obj) => ["name", "label", "displayName", "title", "serialRaw", "sku", "tag"]
                        .iter()
                        .find_map(|k| obj.get(*k).and_then(Value::as_str).map(str::to_owned)),
                    _ => None,
                })
                .collect();
            if scalars.is_empty() && !items.is_empty() {
                format!("{} items", items.len())
            } else {
                scalars.join(", ")
            }
        }
        Value::Object(obj) => ["name", "label", "displayName", "title", "borrowerName"]
            .iter()
            .find_map(|k| obj.get(*k).and_then(Value::as_str).map(str::to_owned))
            .or_else(|| {
                // `progress: { done, total }`
                let done = obj.get("done").and_then(Value::as_f64)?;
                let total = obj.get("total").and_then(Value::as_f64)?;
                Some(format!("{} of {}", number(done), number(total)))
            })
            .unwrap_or_default(),
    }
}

fn is_timestamp_key(key: &str) -> bool {
    key.ends_with("At") || key.ends_with("Since") || key == "openedAt" || key == "windowEnd" || key == "windowStart"
}

fn is_code_key(key: &str) -> bool {
    matches!(
        key,
        "status" | "kind" | "state" | "billing" | "ownership" | "lifecycle" | "movementType" | "severity" | "method"
            | "renewalState" | "trigger" | "source" | "condition" | "wipeMethod" | "decision" | "recordKind"
            | "personStatus" | "acknowledgmentStatus" | "assigneeKind" | "channel"
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn formats_values() {
        assert_eq!(humanize("purchaseCostMinor"), "Purchase cost");
        assert_eq!(humanize("assetTag"), "Asset tag");
        assert_eq!(humanize("warrantyExpiring30"), "Warranty expiring 30");
        assert_eq!(humanize("categoryName"), "Category");
        assert_eq!(humanize("displayName"), "Display name");
        assert_eq!(show("purchaseDate", &json!(1684195200000.0), &json!({})), "May 16, 2023");
        assert_eq!(label("in_stock"), "In stock");
        assert_eq!(money(672000., "USD"), "$6,720.00");
        assert_eq!(money(-1299., "EUR"), "-€12.99");
        assert_eq!(show("costMinor", &json!(1299), &json!({"currency": "GBP"})), "£12.99");
        assert_eq!(show("status", &json!("decision_passed"), &json!({})), "Decision passed");
        assert_eq!(show("minutes", &json!(90), &json!({})), "1h 30m");
        assert_eq!(show("progress", &json!({"done": 2, "total": 6}), &json!({})), "2 of 6");
        assert_eq!(day("2026-11-04"), "Nov 4, 2026");
        // The dark Nidus green is lifted until it reads on a dark window.
        assert!(contrast(readable(NIDUS_PRIMARY, 0x1e1e1e, 4.5), 0x1e1e1e) >= 4.5);
        assert_eq!(readable(NIDUS_PRIMARY, 0xffffff, 4.5), NIDUS_PRIMARY);
    }
}
