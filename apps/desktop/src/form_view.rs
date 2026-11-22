//! Renders a `FormSpec` as a Mac sheet with a grouped form: each row has its
//! label on the left and its control on the right (text field, switch, pop-up
//! button, or a searchable pop-up for categories, locations and people).

use std::collections::HashMap;

use gpui::{div, prelude::*, px, rgb, AsyncApp, ClickEvent, Context, Entity, EventEmitter, Focusable, FontWeight, Window};
use serde_json::Value;

use crate::backend::Client;
use crate::input::{Submitted, TextInput};
use crate::model::{get, FieldKind, FormSpec, Lookup, Values};
use crate::ui::{self, alpha, button, disabled, icon, show, theme, Kind};

pub enum FormEvent {
    Done(Value),
    Cancelled,
}

struct LookupState {
    spec: &'static Lookup,
    filter: Entity<TextInput>,
    rows: Vec<Value>,
    loading: bool,
    error: Option<String>,
    last_search: String,
}

pub struct FormView {
    spec: &'static FormSpec,
    record: Value,
    client: Client,
    inputs: HashMap<&'static str, Entity<TextInput>>,
    lookups: HashMap<&'static str, LookupState>,
    values: Values,
    busy: bool,
    error: Option<String>,
    /// The choice or lookup whose pop-up is open.
    open: Option<&'static str>,
}

impl EventEmitter<FormEvent> for FormView {}

/// How a stored value is shown in a text field when editing.
fn prefill_text(kind: &FieldKind, key: &str, value: &Value) -> Option<String> {
    match (kind, value) {
        (_, Value::Null) => None,
        (FieldKind::Money, Value::Number(n)) => n.as_f64().map(|n| format!("{:.2}", n / 100.)),
        (FieldKind::Day, Value::Number(n)) => n.as_f64().map(|ms| {
            chrono::DateTime::from_timestamp_millis(ms as i64).map(|d| d.format("%Y-%m-%d").to_string()).unwrap_or_default()
        }),
        (_, Value::Number(n)) => n.as_f64().map(ui::number),
        (_, Value::String(s)) => Some(s.clone()),
        _ => Some(show(key, value, &Value::Null)),
    }
}

impl FormView {
    pub fn new(spec: &'static FormSpec, record: Value, client: Client, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let mut inputs = HashMap::new();
        let mut lookups = HashMap::new();
        let mut values = Values::default();
        let mut first_focus = None;
        for field in spec.fields {
            let current = field.prefill.map(|path| get(&record, path).clone()).unwrap_or(Value::Null);
            match &field.kind {
                FieldKind::Text | FieldKind::Password | FieldKind::Number | FieldKind::Money | FieldKind::Day => {
                    let text = prefill_text(&field.kind, field.key, &current).unwrap_or_default();
                    let placeholder = match field.kind {
                        FieldKind::Day => "YYYY-MM-DD",
                        FieldKind::Money => "0.00",
                        _ => "",
                    };
                    let masked = matches!(field.kind, FieldKind::Password);
                    let input = cx.new(|cx| {
                        let input = TextInput::new(cx, placeholder).with_text(text);
                        if masked { input.masked() } else { input }
                    });
                    first_focus.get_or_insert_with(|| input.clone());
                    cx.subscribe(&input, |this: &mut Self, _, _: &Submitted, cx| this.submit(cx)).detach();
                    inputs.insert(field.key, input);
                }
                FieldKind::Bool => {
                    values.flags.insert(field.key, current.as_bool().unwrap_or(false));
                }
                FieldKind::Choice(_) => {
                    if let Some(code) = current.as_str() {
                        values.picked.insert(field.key, Value::String(code.into()));
                    }
                }
                FieldKind::Lookup(spec) => {
                    if let Some(id) = current.as_str() {
                        // Known id from the record; the label is filled in once the options load.
                        values.picked.insert(field.key, serde_json::json!({ spec.id: id }));
                    }
                    let filter = cx.new(|cx| TextInput::new(cx, if spec.server_search { "Search people" } else { "Filter" }));
                    let key = field.key;
                    cx.observe(&filter, move |this: &mut Self, _, cx| this.filter_changed(key, cx)).detach();
                    lookups.insert(field.key, LookupState { spec, filter, rows: Vec::new(), loading: true, error: None, last_search: String::new() });
                }
            }
        }
        if let Some(input) = first_focus {
            window.focus(&input.read(cx).focus_handle(cx));
        }
        let mut this = Self { spec, record, client, inputs, lookups, values, busy: false, error: None, open: None };
        let keys: Vec<_> = this.lookups.keys().copied().collect();
        for key in keys {
            this.load_lookup(key, String::new(), cx);
        }
        this
    }

    fn filter_changed(&mut self, key: &'static str, cx: &mut Context<Self>) {
        let Some(state) = self.lookups.get(key) else { return };
        let search = state.filter.read(cx).text();
        if state.spec.server_search && search.trim() != state.last_search {
            self.load_lookup(key, search.trim().to_string(), cx);
        }
        cx.notify();
    }

    fn load_lookup(&mut self, key: &'static str, search: String, cx: &mut Context<Self>) {
        let Some(state) = self.lookups.get_mut(key) else { return };
        state.loading = true;
        state.last_search = search.clone();
        let spec = state.spec;
        let client = self.client.clone();
        cx.spawn(async move |this, cx: &mut AsyncApp| {
            let args = (spec.args)(&search);
            let result = cx.background_executor().spawn(async move { client.query(spec.query, args) }).await;
            let _ = this.update(cx, |this, cx| {
                let Some(state) = this.lookups.get_mut(key) else { return };
                if state.last_search != search {
                    return; // A newer search is on its way.
                }
                state.loading = false;
                match result {
                    Ok(value) => {
                        state.rows = value
                            .pointer(spec.rows)
                            .and_then(Value::as_array)
                            .map(|rows| rows.iter().filter(|r| !r.get("isArchived").and_then(Value::as_bool).unwrap_or(false)).cloned().collect())
                            .unwrap_or_default();
                        // Swap a prefilled bare id for its full row.
                        if let Some(picked) = this.values.picked.get(key).cloned() {
                            let id = picked.get(spec.id).cloned();
                            if let Some(row) = state.rows.iter().find(|r| r.get(spec.id) == id.as_ref()) {
                                this.values.picked.insert(key, row.clone());
                            }
                        }
                    }
                    Err(error) => state.error = Some(error.message),
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn submit(&mut self, cx: &mut Context<Self>) {
        if self.busy {
            return;
        }
        for (key, input) in &self.inputs {
            self.values.text.insert(key, input.read(cx).text());
        }
        for field in self.spec.fields {
            let missing = match field.kind {
                FieldKind::Bool => false,
                FieldKind::Choice(_) | FieldKind::Lookup(_) => self.values.pick(field.key).is_none(),
                _ => self.values.text(field.key).is_none(),
            };
            if field.required && missing {
                self.error = Some(format!("{} is required.", field.label));
                cx.notify();
                return;
            }
        }
        let args = match (self.spec.build)(&self.record, &self.values) {
            Ok(args) => args,
            Err(message) => {
                self.error = Some(message);
                cx.notify();
                return;
            }
        };
        self.busy = true;
        self.error = None;
        cx.notify();
        let (client, spec) = (self.client.clone(), self.spec);
        cx.spawn(async move |this, cx: &mut AsyncApp| {
            let result = cx.background_executor().spawn(async move { client.call(spec.kind, spec.path, args) }).await;
            let _ = this.update(cx, |this, cx| {
                this.busy = false;
                match result {
                    Ok(value) => cx.emit(FormEvent::Done(value)),
                    Err(error) => this.error = Some(error.message),
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn toggle_open(&mut self, key: &'static str, window: &mut Window, cx: &mut Context<Self>) {
        self.open = if self.open == Some(key) { None } else { Some(key) };
        if self.open == Some(key) {
            if let Some(state) = self.lookups.get(key) {
                window.focus(&state.filter.read(cx).focus_handle(cx));
            }
        }
        cx.notify();
    }

    /// A pop-up button: the current value and up/down chevrons.
    fn popup(&self, key: &'static str, label: Option<String>, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme();
        let open = self.open == Some(key);
        div()
            .id(key)
            .flex()
            .items_center()
            .justify_between()
            .gap_2()
            .w_full()
            .h(px(24.))
            .pl_2()
            .pr_1()
            .rounded(px(6.))
            .bg(rgb(t.control))
            .border_1()
            .border_color(rgb(if open { t.accent } else { t.control_border }))
            .shadow_xs()
            .cursor_pointer()
            .child(div().truncate().text_color(rgb(if label.is_some() { t.fg } else { t.muted })).child(label.unwrap_or_else(|| "Choose…".into())))
            .child(div().flex_none().w(px(16.)).h(px(16.)).rounded(px(4.)).bg(rgb(t.accent)).flex().items_center().justify_center().child(icon("chevron-up-down", 11., t.on_accent)))
            .on_click(cx.listener(move |this, _: &ClickEvent, window, cx| this.toggle_open(key, window, cx)))
    }

    fn options_panel() -> gpui::Div {
        let t = theme();
        div().mt_1().p_1().flex().flex_col().rounded(px(8.)).bg(rgb(if t.dark { 0x2c2c2e } else { 0xffffff })).border_1().border_color(rgb(t.border)).shadow_lg()
    }

    fn option_row(id: (&'static str, usize), label: String, selected: bool) -> gpui::Stateful<gpui::Div> {
        let t = theme();
        div()
            .id(id)
            .flex()
            .items_center()
            .gap_1p5()
            .px_2()
            .h(px(24.))
            .rounded(px(4.))
            .cursor_pointer()
            .hover(move |s| s.bg(rgb(t.accent)).text_color(rgb(t.on_accent)))
            .child(div().w(px(12.)).flex_none().when(selected, |d| d.child(icon("check", 12., t.fg))))
            .child(div().truncate().child(label))
    }

    fn render_choice(&self, key: &'static str, options: &'static [(&'static str, &'static str)], cx: &mut Context<Self>) -> impl IntoElement {
        let current = self.values.choice(key);
        let label = options.iter().find(|(v, _)| Some(*v) == current.as_deref()).map(|(_, l)| l.to_string());
        let mut column = div().flex().flex_col().w_full().child(self.popup(key, label, cx));
        if self.open == Some(key) {
            let mut panel = Self::options_panel();
            for (index, (value, label)) in options.iter().enumerate() {
                let selected = current.as_deref() == Some(*value);
                panel = panel.child(Self::option_row((key, index), label.to_string(), selected).on_click(cx.listener(move |this, _: &ClickEvent, _, cx| {
                    this.values.picked.insert(key, Value::String((*value).into()));
                    this.open = None;
                    cx.notify();
                })));
            }
            column = column.child(panel);
        }
        column
    }

    fn render_lookup(&self, key: &'static str, cx: &mut Context<Self>) -> impl IntoElement {
        let state = &self.lookups[key];
        let spec = state.spec;
        let picked = self.values.pick(key).cloned();
        let label = picked.as_ref().map(|row| (spec.label)(row)).map(|l| if l.is_empty() { "Selected".to_string() } else { l });
        let mut column = div().flex().flex_col().w_full().child(self.popup(key, label, cx));
        if self.open != Some(key) {
            return column;
        }
        let mut panel = Self::options_panel().gap_1().child(state.filter.clone());
        let filter = state.filter.read(cx).text().to_lowercase();
        if picked.is_some() {
            panel = panel.child(Self::option_row((key, 9999), "None".into(), false).on_click(cx.listener(move |this, _: &ClickEvent, _, cx| {
                this.values.picked.remove(key);
                this.open = None;
                cx.notify();
            })));
        }
        if state.loading && state.rows.is_empty() {
            panel = panel.child(div().px_2().py_1().child(ui::caption("Loading…")));
        } else if let Some(error) = &state.error {
            panel = panel.child(div().px_2().child(ui::error_text(error.clone())));
        } else {
            let matches: Vec<&Value> = state
                .rows
                .iter()
                .filter(|row| spec.server_search || filter.is_empty() || (spec.label)(row).to_lowercase().contains(&filter))
                .take(10)
                .collect();
            if matches.is_empty() {
                panel = panel.child(div().px_2().py_1().child(ui::caption(if spec.server_search && filter.is_empty() { "Type a name to search." } else { "No matches." })));
            }
            let current = picked.as_ref().and_then(|p| p.get(spec.id)).cloned();
            for (index, row) in matches.into_iter().enumerate() {
                let row = row.clone();
                let selected = current.is_some() && row.get(spec.id) == current.as_ref();
                panel = panel.child(Self::option_row((key, index), (spec.label)(&row), selected).on_click(cx.listener(move |this, _: &ClickEvent, _, cx| {
                    this.values.picked.insert(key, row.clone());
                    this.open = None;
                    cx.notify();
                })));
            }
        }
        column = column.child(panel);
        column
    }

    fn switch(&self, key: &'static str, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme();
        let on = self.values.flag(key);
        div()
            .id(key)
            .flex_none()
            .w(px(32.))
            .h(px(18.))
            .p(px(2.))
            .rounded_full()
            .cursor_pointer()
            .bg(if on { rgb(t.accent).into() } else { alpha(t.control_border, 1.) })
            .flex()
            .when(on, |d| d.justify_end())
            .child(div().w(px(14.)).h(px(14.)).rounded_full().bg(rgb(0xffffff)).shadow_sm())
            .on_click(cx.listener(move |this, _: &ClickEvent, _, cx| {
                let on = this.values.flag(key);
                this.values.flags.insert(key, !on);
                cx.notify();
            }))
    }
}

impl Render for FormView {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme();
        let mut group = div().flex().flex_col().px_3().rounded(px(8.)).bg(rgb(t.card)).border_1().border_color(alpha(t.border, 0.8));
        for (index, field) in self.spec.fields.iter().enumerate() {
            let label = field.label.to_string();
            let wide = matches!(field.kind, FieldKind::Lookup(_) | FieldKind::Choice(_)) && self.open == Some(field.key);
            let control: gpui::AnyElement = match &field.kind {
                FieldKind::Bool => div().flex().justify_end().child(self.switch(field.key, cx)).into_any_element(),
                FieldKind::Choice(options) => self.render_choice(field.key, options, cx).into_any_element(),
                FieldKind::Lookup(_) => self.render_lookup(field.key, cx).into_any_element(),
                _ => self.inputs[field.key].clone().into_any_element(),
            };
            let mut row = div()
                .flex()
                .items_start()
                .gap_4()
                .py(px(7.))
                .child(div().w(px(170.)).flex_none().pt(px(3.)).child(label).when(field.required, |d| d.child(div().text_size(px(11.)).text_color(rgb(t.muted)).child("Required"))))
                .child(div().flex_1().min_w(px(0.)).when(wide, |d| d.min_h(px(24.))).child(control));
            if index > 0 {
                row = row.border_t_1().border_color(alpha(t.border, 0.7));
            }
            group = group.child(row);
        }
        let mut body = div().flex().flex_col().gap_3().child(group);
        if let Some(error) = &self.error {
            body = body.child(ui::error_text(error.clone()));
        }
        div()
            .flex()
            .flex_col()
            .gap_4()
            .w(px(560.))
            .max_h(px(700.))
            .p_5()
            .rounded(px(12.))
            .bg(rgb(t.bg))
            .border_1()
            .border_color(rgb(t.border))
            .shadow_2xl()
            .text_color(rgb(t.fg))
            .child(div().text_size(px(15.)).font_weight(FontWeight::BOLD).child(self.spec.title))
            .child(div().id("form-body").flex_1().min_h(px(0.)).overflow_y_scroll().child(body))
            .child(
                div()
                    .flex()
                    .justify_end()
                    .gap_2()
                    .child(button("form-cancel", "Cancel", Kind::Secondary).on_click(cx.listener(|_, _: &ClickEvent, _, cx| cx.emit(FormEvent::Cancelled))))
                    .child(disabled(button("form-submit", if self.busy { "Saving…" } else { self.spec.submit }, Kind::Primary), self.busy).on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.submit(cx)))),
            )
    }
}
