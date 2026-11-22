//! The signed-in window, laid out like the Mac app's `MacShell`: a source-list
//! sidebar on the left; on the right a toolbar (title, the page's actions,
//! search, Find, Reload, Account) over the page. Lists are tables: click
//! selects, double-click or Return opens. Records open as pages with their
//! actions in the toolbar; forms open as sheets and failures as alerts.

use std::path::PathBuf;

use gpui::{
    actions, div, prelude::*, px, rgb, AnyElement, AsyncApp, ClickEvent, Context, Entity, EventEmitter, FocusHandle, Focusable, FontWeight,
    KeyBinding, PathPromptOptions, SharedString, Window,
};
use serde_json::{json, Value};

use crate::backend::{self, AppError, Client, Env};
use crate::form_view::{FormEvent, FormView};
use crate::input::{Submitted, TextInput};
use crate::model::*;
use crate::record;
use crate::sections::{index_of, SECTIONS};
use crate::session;
use crate::ui::{self, alpha, badge, button, card, card_titled, disabled, humanize, icon, show, theme, tone_for, tool, Kind, Tone};

actions!(shell, [Reload, Find, NewRecord, Back, Dismiss, Go1, Go2, Go3, Go4, Go5, Go6, Go7, Go8, Go9, RowUp, RowDown, RowOpen]);

/// The Mac app's shortcuts (`NidusCommands` and the Go menu).
pub fn bind_keys(cx: &mut gpui::App) {
    cx.bind_keys([
        KeyBinding::new("secondary-r", Reload, None),
        KeyBinding::new("f5", Reload, None),
        KeyBinding::new("secondary-k", Find, None),
        KeyBinding::new("secondary-n", NewRecord, None),
        KeyBinding::new("secondary-[", Back, None),
        KeyBinding::new("alt-left", Back, None),
        KeyBinding::new("escape", Dismiss, None),
        KeyBinding::new("secondary-1", Go1, None),
        KeyBinding::new("secondary-2", Go2, None),
        KeyBinding::new("secondary-3", Go3, None),
        KeyBinding::new("secondary-4", Go4, None),
        KeyBinding::new("secondary-5", Go5, None),
        KeyBinding::new("secondary-6", Go6, None),
        KeyBinding::new("secondary-7", Go7, None),
        KeyBinding::new("secondary-8", Go8, None),
        KeyBinding::new("secondary-9", Go9, None),
        KeyBinding::new("up", RowUp, Some("Table")),
        KeyBinding::new("down", RowDown, Some("Table")),
        KeyBinding::new("enter", RowOpen, Some("Table")),
    ]);
}

/// ⌘1…⌘9 in the Mac's Go menu.
const GO_KEYS: [&str; 9] = ["dashboard", "inbox", "assets", "inventory", "people", "locations", "reports", "projects", "scan"];

pub enum ShellEvent {
    SignedOut { message: Option<String> },
    SessionChanged(backend::Session),
}

#[derive(Clone)]
enum Route {
    Page,
    /// A record page: its id, and the row itself for inline pages.
    Record { id: String, row: Option<Value> },
}

#[derive(Default)]
struct Loaded {
    value: Option<Value>,
    rows: Vec<Value>,
    cursor: Option<String>,
    loading: bool,
    error: Option<String>,
}

enum Overlay {
    Form(Entity<FormView>),
    Confirm { message: String, kind: &'static str, path: &'static str, args: Value },
    Alert { title: String, message: String },
    Find,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Menu {
    Account,
    More,
}

/// A CSV picked on the Import page and the server's dry run of it.
struct ImportRun {
    stock: bool,
    file: String,
    csv: String,
    preview: Option<Value>,
}

const ASSET_STATUSES: &[(&str, &str)] =
    &[("in_stock", "In stock"), ("assigned", "Assigned"), ("in_repair", "In repair"), ("retired", "Retired"), ("lost", "Lost"), ("pending", "Pending")];

const REPORT_FAMILIES: [(&str, &str); 6] = [
    ("assets", "Asset inventory"),
    ("custody", "Custody"),
    ("stock", "Stock"),
    ("discovery", "Discovery"),
    ("reliability", "Reliability"),
    ("financial", "Financial"),
];

pub struct Shell {
    focus: FocusHandle,
    table_focus: FocusHandle,
    client: Client,
    demo: bool,
    access: Value,
    features: Option<Vec<String>>,
    visible: Vec<usize>,
    collapsed: Vec<String>,
    section: usize,
    route: Route,
    back: Vec<(usize, Route)>,
    search: Entity<TextInput>,
    search_tick: u64,
    page: Loaded,
    record: Loaded,
    /// Object pages: one result per part.
    parts: Vec<Result<Value, String>>,
    selected: Option<String>,
    sort: Option<(usize, bool)>,
    asset_status: Option<&'static str>,
    include_archived: bool,
    status_counts: Value,
    report_family: &'static str,
    unread: u64,
    overlay: Option<Overlay>,
    menu: Option<Menu>,
    find: Entity<TextInput>,
    find_results: Option<Vec<(String, String, usize, String)>>,
    import: Option<ImportRun>,
    generation: u64,
    busy_action: bool,
    current_password: Entity<TextInput>,
    new_password: Entity<TextInput>,
}

impl EventEmitter<ShellEvent> for Shell {}

impl Focusable for Shell {
    fn focus_handle(&self, _: &gpui::App) -> FocusHandle {
        self.focus.clone()
    }
}

impl Shell {
    pub fn new(client: Client, demo: bool, access: Value, features: Option<Vec<String>>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let search = cx.new(|cx| TextInput::new(cx, "Search").search());
        cx.subscribe(&search, |this: &mut Self, _, _: &Submitted, cx| this.search_submitted(cx)).detach();
        cx.observe(&search, |this: &mut Self, _, cx| this.search_changed(cx)).detach();
        let find = cx.new(|cx| TextInput::new(cx, "Asset tag, serial, SKU, location code or person").search());
        cx.subscribe(&find, |this: &mut Self, _, _: &Submitted, cx| this.run_find(cx)).detach();
        let current_password = cx.new(|cx| TextInput::new(cx, "Current password").masked());
        let new_password = cx.new(|cx| TextInput::new(cx, "New password (at least 12 characters)").masked());
        ui::set_brand(
            str_at(&access, "appearance.primaryColor").or_else(|| str_at(&access, "company.primaryColor")).as_deref(),
            str_at(&access, "appearance.accentColor").or_else(|| str_at(&access, "company.accentColor")).as_deref(),
        );
        let focus = cx.focus_handle();
        window.focus(&focus);
        let mut this = Self {
            focus,
            table_focus: cx.focus_handle(),
            client,
            demo,
            access,
            features,
            visible: Vec::new(),
            collapsed: session::load_prefs().collapsed,
            section: 0,
            route: Route::Page,
            back: Vec::new(),
            search,
            search_tick: 0,
            page: Loaded::default(),
            record: Loaded::default(),
            parts: Vec::new(),
            selected: None,
            sort: None,
            asset_status: None,
            include_archived: false,
            status_counts: Value::Null,
            report_family: "assets",
            unread: 0,
            overlay: None,
            menu: None,
            find,
            find_results: None,
            import: None,
            generation: 0,
            busy_action: false,
            current_password,
            new_password,
        };
        this.visible = this.allowed_sections();
        let start = if bool_at(&this.access, "mustChangePassword") { index_of("account") } else { index_of("dashboard") };
        this.section = start.filter(|s| this.visible.contains(s)).or_else(|| this.visible.first().copied()).unwrap_or(0);
        if cfg!(debug_assertions) {
            if let Some(section) = std::env::var("NIDUS_SECTION").ok().and_then(|k| index_of(&k)) {
                this.section = section;
            }
        }
        this.load_page(cx);
        this.load_unread(cx);
        this
    }

    pub fn session(&self) -> backend::Session {
        self.client.session.clone()
    }

    // MARK: Access

    fn permissions(&self) -> Vec<String> {
        self.access
            .get("permissions")
            .and_then(Value::as_array)
            .map(|p| p.iter().filter_map(Value::as_str).map(str::to_owned).collect())
            .unwrap_or_default()
    }

    fn can(&self, perms: &[&str]) -> bool {
        perms.is_empty() || {
            let mine = self.permissions();
            perms.iter().any(|p| mine.iter().any(|m| m == p))
        }
    }

    fn has_feature(&self, feature: &str) -> bool {
        const DEFAULTS: &[&str] = &["inventory", "invoices", "discovery", "support", "receipts", "reports", "exports", "imports"];
        match &self.features {
            Some(features) => features.iter().any(|f| f == feature),
            None => DEFAULTS.contains(&feature),
        }
    }

    fn allowed_sections(&self) -> Vec<usize> {
        let sso = bool_at(&self.access, "company.ssoAddonEnabled");
        let scoped = !get(&self.access, "locationScope").is_null();
        SECTIONS
            .iter()
            .enumerate()
            .filter(|(_, s)| self.can(s.perms))
            .filter(|(_, s)| s.feature.map_or(true, |f| self.has_feature(f)))
            .filter(|(_, s)| !s.sso_only || sso)
            .filter(|(_, s)| !(scoped && matches!(s.key, "reports" | "budgets" | "exports")))
            .map(|(i, _)| i)
            .collect()
    }

    fn web_origin(&self) -> String {
        self.client.env().sso_origin(&self.client.session.company)
    }

    fn has_section(&self, key: &str) -> bool {
        self.visible.iter().any(|&i| SECTIONS[i].key == key)
    }

    // MARK: Loading

    /// Runs `job` off the main thread, then `done` with its result, unless the page changed meanwhile.
    fn run<F>(&mut self, cx: &mut Context<Self>, job: impl FnOnce(Client) -> backend::Result<Value> + Send + 'static, done: F)
    where
        F: FnOnce(&mut Self, Result<Value, AppError>, &mut Context<Self>) + 'static,
    {
        let client = self.client.clone();
        let generation = self.generation;
        cx.spawn(async move |this, cx: &mut AsyncApp| {
            let result = cx.background_executor().spawn(async move { job(client) }).await;
            let _ = this.update(cx, |this, cx| {
                if let Err(error) = &result {
                    if error.is_unauthorized() {
                        cx.emit(ShellEvent::SignedOut { message: Some(error.message.clone()) });
                        return;
                    }
                }
                if this.generation == generation {
                    done(this, result, cx);
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn load_unread(&mut self, cx: &mut Context<Self>) {
        if !self.can(&["notifications.read"]) {
            return;
        }
        let client = self.client.clone();
        cx.spawn(async move |this, cx: &mut AsyncApp| {
            let result = cx.background_executor().spawn(async move { client.query("notifications:unreadCount", json!({})) }).await;
            let _ = this.update(cx, |this, cx| {
                if let Ok(value) = result {
                    this.unread = value.get("count").and_then(Value::as_f64).unwrap_or(0.) as u64;
                    cx.notify();
                }
            });
        })
        .detach();
    }

    fn go(&mut self, section: usize, cx: &mut Context<Self>) {
        self.back.clear();
        self.menu = None;
        if section != self.section {
            self.sort = None;
            self.asset_status = None;
            self.include_archived = false;
            self.import = None;
        }
        self.section = section;
        self.route = Route::Page;
        self.selected = None;
        self.search.update(cx, |s, cx| s.set_text("", cx));
        self.load_page(cx);
    }

    fn go_key(&mut self, key: &str, cx: &mut Context<Self>) {
        if let Some(section) = index_of(key).filter(|s| self.visible.contains(s)) {
            self.go(section, cx);
        }
    }

    fn open_record(&mut self, section: usize, id: String, row: Option<Value>, cx: &mut Context<Self>) {
        self.back.push((self.section, self.route.clone()));
        self.menu = None;
        self.section = section;
        self.route = Route::Record { id, row };
        self.load_record(cx);
    }

    fn go_back(&mut self, cx: &mut Context<Self>) {
        let Some((section, route)) = self.back.pop() else { return };
        let changed = section != self.section;
        self.section = section;
        self.route = route;
        match self.route {
            Route::Page if changed || self.page.value.is_none() => self.load_page(cx),
            Route::Page => {
                self.generation += 1;
                self.reload(cx);
            }
            Route::Record { .. } => self.load_record(cx),
        }
        cx.notify();
    }

    fn reload(&mut self, cx: &mut Context<Self>) {
        match self.route {
            Route::Page => self.load_page(cx),
            Route::Record { .. } => self.load_record(cx),
        }
        self.load_unread(cx);
    }

    fn list_args(&self, spec: &'static ListSpec, cx: &Context<Self>) -> Value {
        let mut args = (spec.args)(&self.search.read(cx).text());
        if SECTIONS[self.section].key == "assets" {
            args["includeArchived"] = json!(self.include_archived);
            put(&mut args, "status", self.asset_status);
        }
        args
    }

    fn load_page(&mut self, cx: &mut Context<Self>) {
        self.generation += 1;
        self.page = Loaded { loading: true, ..Default::default() };
        self.parts.clear();
        let report = self.report_family;
        match &SECTIONS[self.section].page {
            Page::Dashboard => self.load_value(cx, |c| c.query("reporting:dashboard", json!({}))),
            Page::Inbox => self.load_value(cx, |c| c.query("notifications:inbox", json!({ "paginationOpts": { "numItems": 50, "cursor": null }, "view": "all" }))),
            Page::Reports => self.load_value(cx, move |c| c.query("reporting:run", json!({ "family": report, "filters": {} }))),
            Page::Account => self.load_value(cx, |c| c.query("account:getMySecurity", json!({}))),
            Page::Imports => {
                let stock = self.import.as_ref().is_some_and(|i| i.stock);
                self.load_value(cx, move |c| c.query("imports:recent", json!({ "kind": if stock { "stock" } else { "assets" } })));
            }
            Page::Scan | Page::Branding => self.page.loading = false,
            Page::List(spec) => {
                let args = self.list_args(spec, cx);
                self.load_list(spec, args, false, cx);
                if SECTIONS[self.section].key == "assets" {
                    self.run(cx, |c| c.query("assets:statusCounts", json!({})), |this, result, _| {
                        if let Ok(value) = result {
                            this.status_counts = value.get("counts").cloned().unwrap_or_default();
                        }
                    });
                }
            }
            Page::Object(parts) => {
                self.parts = parts.iter().map(|_| Err("Loading…".to_string())).collect();
                for (index, part) in parts.iter().enumerate() {
                    let args = (part.args)();
                    let path = part.query;
                    self.run(cx, move |c| c.query(path, args), move |this, result, _| {
                        this.page.loading = false;
                        if let Some(slot) = this.parts.get_mut(index) {
                            *slot = result.map_err(|e| e.message);
                        }
                    });
                }
            }
        }
        cx.notify();
    }

    fn load_value(&mut self, cx: &mut Context<Self>, job: impl FnOnce(Client) -> backend::Result<Value> + Send + 'static) {
        self.run(cx, job, |this, result, _| {
            this.page.loading = false;
            match result {
                Ok(value) => this.page.value = Some(value),
                Err(error) => this.page.error = Some(error.message),
            }
        });
    }

    fn load_list(&mut self, spec: &'static ListSpec, mut args: Value, more: bool, cx: &mut Context<Self>) {
        if more {
            if let Some(cursor) = &self.page.cursor {
                args["paginationOpts"]["cursor"] = json!(cursor);
            }
        }
        self.page.loading = true;
        let path = spec.query;
        self.run(cx, move |c| c.query(path, args), move |this, result, cx| {
            this.page.loading = false;
            match result {
                Ok(value) => {
                    let rows = value.pointer(spec.rows).and_then(Value::as_array).cloned().unwrap_or_default();
                    if more {
                        this.page.rows.extend(rows);
                    } else {
                        this.page.rows = rows;
                    }
                    this.page.cursor = (spec.paginated && !bool_at(&value, "isDone")).then(|| str_at(&value, "continueCursor")).flatten();
                    this.page.value = Some(value);
                    // Debug builds only: `NIDUS_OPEN_FIRST=1` opens the first row (for screenshots).
                    if cfg!(debug_assertions) && !more && this.back.is_empty() && std::env::var("NIDUS_OPEN_FIRST").is_ok() {
                        if let Some(first) = this.page.rows.first().cloned() {
                            this.selected = Some(Self::row_id(spec, &first));
                            if std::env::var("NIDUS_OPEN_FIRST").as_deref() == Ok("open") {
                                let inline = matches!(spec.open, Open::Inline { .. }).then(|| first.clone());
                                let section = this.section;
                                this.open_record(section, Self::row_id(spec, &first), inline, cx);
                            }
                        }
                    }
                }
                Err(error) => this.page.error = Some(error.message),
            }
        });
    }

    fn load_record(&mut self, cx: &mut Context<Self>) {
        self.generation += 1;
        let Route::Record { id, row } = self.route.clone() else { return };
        let Page::List(spec) = &SECTIONS[self.section].page else { return };
        match &spec.open {
            Open::Detail { query, arg, .. } => {
                self.record = Loaded { loading: true, ..Default::default() };
                let (query, arg) = (*query, *arg);
                self.run(cx, move |c| c.query(query, json!({ arg: id })), |this, result, _| {
                    this.record.loading = false;
                    match result {
                        Ok(value) => this.record.value = Some(value),
                        Err(error) => this.record.error = Some(error.message),
                    }
                });
            }
            Open::Inline { .. } => {
                // Inline pages come from the list row; reload the list to refresh it.
                self.record = Loaded { value: row, ..Default::default() };
                let args = self.list_args(spec, cx);
                let (path, rows_at) = (spec.query, spec.rows);
                self.run(cx, move |c| c.query(path, args), move |this, result, _| {
                    if let Ok(value) = result {
                        let rows = value.pointer(rows_at).and_then(Value::as_array).cloned().unwrap_or_default();
                        if let Some(fresh) = rows.iter().find(|r| str_at(r, "id").as_deref() == Some(id.as_str())) {
                            this.record.value = Some(fresh.clone());
                        }
                        this.page.rows = rows;
                    }
                });
            }
        }
        cx.notify();
    }

    fn search_changed(&mut self, cx: &mut Context<Self>) {
        let Page::List(spec) = &SECTIONS[self.section].page else { return };
        if !spec.server_search {
            cx.notify();
            return;
        }
        // Like `.searchable` on the Mac: reload a moment after typing stops.
        self.search_tick += 1;
        let tick = self.search_tick;
        cx.spawn(async move |this, cx: &mut AsyncApp| {
            cx.background_executor().timer(std::time::Duration::from_millis(300)).await;
            let _ = this.update(cx, |this, cx| {
                if this.search_tick == tick && matches!(this.route, Route::Page) {
                    this.load_page(cx);
                }
            });
        })
        .detach();
    }

    fn search_submitted(&mut self, cx: &mut Context<Self>) {
        match &SECTIONS[self.section].page {
            Page::List(spec) if spec.server_search => {
                self.search_tick += 1;
                self.load_page(cx);
            }
            Page::Scan => self.scan(cx),
            _ => {}
        }
    }

    // MARK: Actions

    fn alert(&mut self, message: impl Into<String>, cx: &mut Context<Self>) {
        self.overlay = Some(Overlay::Alert { title: "Something went wrong".into(), message: message.into() });
        cx.notify();
    }

    fn notice(&mut self, title: impl Into<String>, message: impl Into<String>, cx: &mut Context<Self>) {
        self.overlay = Some(Overlay::Alert { title: title.into(), message: message.into() });
        cx.notify();
    }

    /// Shown once after sign-in when this computer could not keep the session.
    pub fn show_toast(&mut self, message: &str, _error: bool, cx: &mut Context<Self>) {
        self.notice("Sign-in not saved", message, cx);
    }

    fn perform(&mut self, action: &'static Action, record: Value, window: &mut Window, cx: &mut Context<Self>) {
        self.menu = None;
        match &action.run {
            Run::Call { kind, path, args, confirm } => {
                let args = args(&record);
                if confirm.is_empty() {
                    self.call(kind, path, args, cx);
                } else {
                    self.overlay = Some(Overlay::Confirm { message: confirm.to_string(), kind, path, args });
                    cx.notify();
                }
            }
            Run::Form(spec) => self.open_form(spec, record, window, cx),
            Run::OpenUrl(url) => {
                let url = url(&record).unwrap_or_else(|| format!("{}/admin/billing", self.web_origin()));
                cx.open_url(&url);
            }
            Run::Go { section, id } => {
                if let (Some(section), Some(id)) = (index_of(section), id(&record)) {
                    if self.visible.contains(&section) {
                        self.open_record(section, id, None, cx);
                    }
                }
            }
        }
    }

    fn call(&mut self, kind: &'static str, path: &'static str, args: Value, cx: &mut Context<Self>) {
        if self.busy_action {
            return;
        }
        self.busy_action = true;
        cx.notify();
        let client = self.client.clone();
        cx.spawn(async move |this, cx: &mut AsyncApp| {
            let result = cx.background_executor().spawn(async move { client.call(kind, path, args) }).await;
            let _ = this.update(cx, |this, cx| {
                this.busy_action = false;
                match result {
                    Ok(_) => this.reload(cx),
                    Err(error) if error.is_unauthorized() => cx.emit(ShellEvent::SignedOut { message: Some(error.message) }),
                    Err(error) => this.alert(error.message, cx),
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn open_form(&mut self, spec: &'static FormSpec, record: Value, window: &mut Window, cx: &mut Context<Self>) {
        self.menu = None;
        let client = self.client.clone();
        let form = cx.new(|cx| FormView::new(spec, record, client, window, cx));
        cx.subscribe_in(&form, window, move |this: &mut Self, _, event: &FormEvent, window, cx| {
            this.overlay = None;
            window.focus(&this.focus);
            if let FormEvent::Done(result) = event {
                let created = spec.open_created.and_then(|(key, section)| {
                    let id = result.get(key).and_then(Value::as_str).or_else(|| result.as_str())?;
                    Some((index_of(section)?, id.to_string()))
                });
                match created {
                    Some((section, id)) => this.open_record(section, id, None, cx),
                    None => this.reload(cx),
                }
            }
            cx.notify();
        })
        .detach();
        self.overlay = Some(Overlay::Form(form));
        cx.notify();
    }

    fn new_record(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let (Page::List(spec), Route::Page) = (&SECTIONS[self.section].page, &self.route) {
            if let Some(form) = spec.create {
                self.open_form(form, json!({}), window, cx);
            }
        }
    }

    fn scan(&mut self, cx: &mut Context<Self>) {
        let code = self.search.read(cx).text().trim().to_string();
        if code.is_empty() {
            return;
        }
        self.page = Loaded { loading: true, ..Default::default() };
        self.load_value(cx, move |c| c.query("scan:identify", json!({ "code": code })));
    }

    /// ⌘K: codes, assets and people at once (the Mac's QuickFind).
    fn run_find(&mut self, cx: &mut Context<Self>) {
        let term = self.find.read(cx).text().trim().to_string();
        if term.chars().count() < 2 {
            return;
        }
        self.find_results = None;
        let (can_assets, can_people) = (self.can(&["assets.read"]), self.can(&["people.read"]));
        let client = self.client.clone();
        cx.spawn(async move |this, cx: &mut AsyncApp| {
            let found = cx
                .background_executor()
                .spawn(async move {
                    let mut hits: Vec<(String, String, &'static str, String)> = Vec::new();
                    if let Ok(scan) = client.query("scan:identify", json!({ "code": term })) {
                        for hit in scan["matches"].as_array().into_iter().flatten() {
                            let (section, id) = match str_at(hit, "kind").as_deref() {
                                Some("stock") => ("inventory", str_at(hit, "stockItemId")),
                                Some("location") => ("locations", str_at(hit, "locationId")),
                                _ => ("assets", str_at(hit, "assetId")),
                            };
                            let title = [str_at(hit, "assetTag").or_else(|| str_at(hit, "sku")), str_at(hit, "name")].into_iter().flatten().collect::<Vec<_>>().join(" · ");
                            if let Some(id) = id {
                                hits.push((title, "Exact match".into(), section, id));
                            }
                        }
                    }
                    if can_assets {
                        if let Ok(page) = client.query("assets:listPage", json!({ "paginationOpts": { "numItems": 8, "cursor": null }, "query": term })) {
                            for row in page["page"].as_array().into_iter().flatten() {
                                if let Some(id) = str_at(row, "id") {
                                    if hits.iter().all(|h| h.3 != id) {
                                        let title = format!("{} · {}", str_at(row, "assetTag").unwrap_or_default(), str_at(row, "name").unwrap_or_default());
                                        hits.push((title, "Asset".into(), "assets", id));
                                    }
                                }
                            }
                        }
                    }
                    if can_people {
                        if let Ok(people) = client.query("people:searchRecipients", json!({ "search": term, "limit": 8, "showHidden": false })) {
                            for row in people["recipients"].as_array().into_iter().flatten() {
                                let name = str_at(row, "displayName").unwrap_or_default();
                                match (str_at(row, "userId"), str_at(row, "personId")) {
                                    (Some(user), _) => hits.push((name, str_at(row, "email").unwrap_or_else(|| "Person".into()), "people", user)),
                                    (None, Some(person)) => hits.push((name, "Directory".into(), "directory", person)),
                                    _ => {}
                                }
                            }
                        }
                    }
                    hits
                })
                .await;
            let _ = this.update(cx, |this, cx| {
                this.find_results = Some(
                    found
                        .into_iter()
                        .filter_map(|(title, detail, section, id)| index_of(section).filter(|s| this.visible.contains(s)).map(|s| (title, detail, s, id)))
                        .collect(),
                );
                cx.notify();
            });
        })
        .detach();
        cx.notify();
    }

    fn open_find(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.menu = None;
        self.find.update(cx, |f, cx| f.set_text("", cx));
        self.find_results = None;
        self.overlay = Some(Overlay::Find);
        window.focus(&self.find.focus_handle(cx));
        cx.notify();
    }

    fn change_password(&mut self, cx: &mut Context<Self>) {
        let current = self.current_password.read(cx).text();
        let new = self.new_password.read(cx).text();
        if current.is_empty() || new.chars().count() < 12 {
            self.alert("Enter your current password and a new one of at least 12 characters.", cx);
            return;
        }
        let session = self.client.session.clone();
        self.busy_action = true;
        cx.spawn(async move |this, cx: &mut AsyncApp| {
            let result = cx.background_executor().spawn(async move { backend::change_password(&session, &current, &new) }).await;
            let _ = this.update(cx, |this, cx| {
                this.busy_action = false;
                match result {
                    Ok(rotated) => {
                        if let Some(token) = rotated {
                            this.client.replace_token(token);
                            cx.emit(ShellEvent::SessionChanged(this.client.session.clone()));
                        }
                        this.current_password.update(cx, |i, cx| i.set_text("", cx));
                        this.new_password.update(cx, |i, cx| i.set_text("", cx));
                        if let Some(map) = this.access.as_object_mut() {
                            map.insert("mustChangePassword".into(), json!(false));
                        }
                        this.notice("Password changed", "Use the new password next time you sign in.", cx);
                    }
                    Err(error) => this.alert(error.message, cx),
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn toggle_group(&mut self, group: Group, cx: &mut Context<Self>) {
        let key = group.label().to_string();
        if let Some(i) = self.collapsed.iter().position(|g| *g == key) {
            self.collapsed.remove(i);
        } else {
            self.collapsed.push(key);
        }
        let mut prefs = session::load_prefs();
        prefs.collapsed = self.collapsed.clone();
        session::save_prefs(&prefs);
        cx.notify();
    }

    // MARK: Import

    fn pick_import(&mut self, stock: bool, cx: &mut Context<Self>) {
        let paths = cx.prompt_for_paths(PathPromptOptions { files: true, directories: false, multiple: false, prompt: Some("Import".into()) });
        cx.spawn(async move |this, cx: &mut AsyncApp| {
            let Ok(Ok(Some(paths))) = paths.await else { return };
            let Some(path): Option<PathBuf> = paths.into_iter().next() else { return };
            let file = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            let read = std::fs::read_to_string(&path);
            let _ = this.update(cx, |this, cx| match read {
                Ok(csv) if csv.len() <= 5_000_000 => {
                    this.import = Some(ImportRun { stock, file, csv, preview: None });
                    this.preview_import(cx);
                }
                Ok(_) => this.alert("That file is too large. Import at most 5 MB at a time.", cx),
                Err(error) => this.alert(format!("Could not read the file: {error}"), cx),
            });
        })
        .detach();
    }

    fn preview_import(&mut self, cx: &mut Context<Self>) {
        let Some(run) = &self.import else { return };
        let path = if run.stock { "imports:previewStock" } else { "imports:previewAssets" };
        let args = json!({ "csv": run.csv, "fileName": run.file });
        self.run(cx, move |c| c.query(path, args), |this, result, cx| match result {
            Ok(preview) => {
                if let Some(run) = &mut this.import {
                    run.preview = Some(preview);
                }
            }
            Err(error) => this.alert(error.message, cx),
        });
        cx.notify();
    }

    fn commit_import(&mut self, cx: &mut Context<Self>) {
        let Some(run) = &self.import else { return };
        let path = if run.stock { "imports:commitStock" } else { "imports:commitAssets" };
        let args = json!({ "csv": run.csv, "fileName": run.file });
        self.busy_action = true;
        self.run(cx, move |c| c.call("mutation", path, args), |this, result, cx| {
            this.busy_action = false;
            match result {
                Ok(_) => {
                    this.import = None;
                    this.notice("Import finished", "The rows were saved.", cx);
                    this.load_page(cx);
                }
                Err(error) => this.alert(error.message, cx),
            }
        });
    }

    // MARK: Table

    fn rows_in_view(&self, spec: &'static ListSpec, cx: &Context<Self>) -> Vec<Value> {
        let filter = self.search.read(cx).text().to_lowercase();
        let mut rows: Vec<Value> = self
            .page
            .rows
            .iter()
            .filter(|row| spec.server_search || filter.is_empty() || row.to_string().to_lowercase().contains(&filter))
            .cloned()
            .collect();
        if let Some((column, ascending)) = self.sort {
            if let Some(col) = spec.columns.get(column) {
                rows.sort_by(|a, b| {
                    let (x, y) = (get(a, col.key), get(b, col.key));
                    let order = match (x.as_f64(), y.as_f64()) {
                        (Some(x), Some(y)) => x.partial_cmp(&y).unwrap_or(std::cmp::Ordering::Equal),
                        _ => show(col.key, x, a).to_lowercase().cmp(&show(col.key, y, b).to_lowercase()),
                    };
                    if ascending { order } else { order.reverse() }
                });
            }
        }
        rows
    }

    fn row_id(spec: &'static ListSpec, row: &Value) -> String {
        let key = match &spec.open {
            Open::Detail { id, .. } => *id,
            Open::Inline { .. } => "id",
        };
        str_at(row, key).unwrap_or_default()
    }

    fn move_selection(&mut self, delta: isize, cx: &mut Context<Self>) {
        let Page::List(spec) = &SECTIONS[self.section].page else { return };
        let rows = self.rows_in_view(spec, cx);
        if rows.is_empty() {
            return;
        }
        let current = self.selected.as_ref().and_then(|id| rows.iter().position(|r| Self::row_id(spec, r) == *id));
        let next = match current {
            Some(i) => (i as isize + delta).clamp(0, rows.len() as isize - 1) as usize,
            None => 0,
        };
        self.selected = Some(Self::row_id(spec, &rows[next]));
        cx.notify();
    }

    fn open_selected(&mut self, cx: &mut Context<Self>) {
        let Page::List(spec) = &SECTIONS[self.section].page else { return };
        let Some(id) = self.selected.clone() else { return };
        let row = self.page.rows.iter().find(|r| Self::row_id(spec, r) == id).cloned();
        let inline = matches!(spec.open, Open::Inline { .. }).then_some(row).flatten();
        let section = self.section;
        self.open_record(section, id, inline, cx);
    }

    // MARK: Rendering helpers

    fn status_line(loaded: &Loaded) -> Option<AnyElement> {
        if let Some(error) = &loaded.error {
            return Some(div().p_6().child(ui::error_text(error.clone())).into_any_element());
        }
        (loaded.loading && loaded.value.is_none()).then(|| div().flex().size_full().items_center().justify_center().child(ui::muted("Loading…")).into_any_element())
    }

    fn visible_actions(&self, actions: &'static [Action], record: &Value) -> Vec<&'static Action> {
        actions.iter().filter(|a| (a.when)(record) && self.can(a.perms)).collect()
    }

    /// Buttons for one nested row (`nested` actions whose array key matches), as links.
    fn nested_buttons(&self, nested: &'static [(&'static str, Action)], array: &str, row: &Value, index: usize, cx: &mut Context<Self>) -> Option<AnyElement> {
        let mut line = div().flex().gap_3();
        let mut any = false;
        for (n, (key, action)) in nested.iter().enumerate() {
            if *key != array || !(action.when)(row) || !self.can(action.perms) {
                continue;
            }
            any = true;
            let record = row.clone();
            let id: SharedString = format!("{array}-{index}-{n}").into();
            let mut b = button(id, action.label, Kind::Ghost);
            if action.danger {
                b = b.text_color(rgb(theme().danger));
            }
            line = line.child(b.on_click(cx.listener(move |this, _: &ClickEvent, window, cx| this.perform(action, record.clone(), window, cx))));
        }
        any.then(|| line.into_any_element())
    }

    /// A click on a nested row that names an asset or stock item opens it.
    fn nested_link(&self, row: &Value, cx: &mut Context<Self>) -> Option<record::RowClick> {
        let (section, id) = if let Some(id) = str_at(row, "assetId") {
            ("assets", id)
        } else if let Some(id) = str_at(row, "stockItemId") {
            ("inventory", id)
        } else {
            return None;
        };
        let section = index_of(section).filter(|s| self.visible.contains(s))?;
        Some(Box::new(cx.listener(move |this, _: &ClickEvent, _, cx| this.open_record(section, id.clone(), None, cx))))
    }

    fn nested_table(&self, id: String, array: &str, items: &[Value], nested: &'static [(&'static str, Action)], cx: &mut Context<Self>) -> AnyElement {
        let mut buttons: Vec<Option<AnyElement>> = items.iter().enumerate().map(|(i, row)| self.nested_buttons(nested, array, row, i, cx)).collect();
        let mut links: Vec<Option<record::RowClick>> = items.iter().map(|row| self.nested_link(row, cx)).collect();
        record::table(SharedString::from(id), items, &mut |_, i| buttons.get_mut(i).and_then(Option::take), &mut |_, i| links.get_mut(i).and_then(Option::take))
    }

    /// A result as cards: its plain fields as label/value rows, nested objects as
    /// their own cards, arrays of rows as tables. The second list is the narrow column.
    fn render_cards(&self, value: &Value, nested: &'static [(&'static str, Action)], title: &str, cx: &mut Context<Self>) -> (Vec<AnyElement>, Vec<AnyElement>) {
        let mut left = Vec::new();
        let mut right = Vec::new();
        let Some(map) = value.as_object() else {
            if let Value::Array(items) = value {
                left.push(card().child(self.nested_table("root".into(), "", items, nested, cx)).into_any_element());
            }
            return (left, right);
        };
        if let Some(rows) = record::fields(map, value) {
            left.push(card_titled(title.to_string(), None).child(rows).into_any_element());
        }
        for (key, child) in map {
            if record::hidden(key) {
                continue;
            }
            match child {
                Value::Object(inner) if !inner.is_empty() => {
                    if let Some(rows) = record::fields(inner, child) {
                        right.push(card_titled(humanize(key), None).child(rows).into_any_element());
                    }
                    for (inner_key, grand) in inner {
                        if let Value::Array(items) = grand {
                            if items.iter().any(Value::is_object) && !record::hidden(inner_key) {
                                left.push(
                                    card_titled(format!("{} ({})", humanize(inner_key), items.len()), None)
                                        .child(self.nested_table(format!("t-{key}-{inner_key}"), inner_key, items, nested, cx))
                                        .into_any_element(),
                                );
                            }
                        }
                    }
                }
                Value::Array(items) if items.iter().any(Value::is_object) => {
                    left.push(card_titled(format!("{} ({})", humanize(key), items.len()), None).child(self.nested_table(format!("t-{key}"), key, items, nested, cx)).into_any_element());
                }
                _ => {}
            }
        }
        (left, right)
    }

    fn columns(left: Vec<AnyElement>, right: Vec<AnyElement>) -> AnyElement {
        if right.is_empty() || left.is_empty() {
            return div().flex().flex_col().gap_4().children(left).children(right).into_any_element();
        }
        div()
            .flex()
            .items_start()
            .gap_4()
            .child(div().flex_1().min_w(px(0.)).flex().flex_col().gap_4().children(left))
            .child(div().w(px(320.)).flex_none().flex().flex_col().gap_4().children(right))
            .into_any_element()
    }

    fn scroll_page(id: &'static str, content: impl IntoElement) -> AnyElement {
        div().id(id).size_full().overflow_y_scroll().child(div().p_6().child(content)).into_any_element()
    }

    fn checkbox(&self, id: &'static str, label: &'static str, on: bool, cx: &mut Context<Self>, toggle: fn(&mut Self, &mut Context<Self>)) -> impl IntoElement {
        let t = theme();
        div()
            .id(id)
            .flex()
            .items_center()
            .gap_1p5()
            .cursor_pointer()
            .child(
                div()
                    .w(px(14.))
                    .h(px(14.))
                    .rounded(px(3.))
                    .border_1()
                    .border_color(rgb(if on { t.accent } else { t.control_border }))
                    .bg(rgb(if on { t.accent } else { t.control }))
                    .flex()
                    .items_center()
                    .justify_center()
                    .when(on, |d| d.child(icon("check", 11., t.on_accent))),
            )
            .child(label)
            .on_click(cx.listener(move |this, _: &ClickEvent, _, cx| toggle(this, cx)))
    }

    fn empty_state(icon_name: &str, message: impl Into<SharedString>) -> AnyElement {
        let t = theme();
        div()
            .flex()
            .flex_col()
            .flex_1()
            .size_full()
            .min_h(px(240.))
            .items_center()
            .justify_center()
            .gap_2()
            .child(icon(icon_name, 36., t.muted))
            .child(div().text_size(px(15.)).font_weight(FontWeight::SEMIBOLD).text_color(rgb(t.muted)).child(message.into()))
            .into_any_element()
    }

    fn info_row(label: &str, value: impl IntoElement) -> AnyElement {
        let t = theme();
        div().flex().items_center().justify_between().gap_4().py(px(6.)).border_b_1().border_color(alpha(t.border, 0.6)).child(ui::muted(label.to_string())).child(value).into_any_element()
    }

    fn segmented(&self, id: &'static str, options: &'static [(&'static str, &'static str)], current: &str, cx: &mut Context<Self>, pick: fn(&mut Self, &'static str, &mut Context<Self>)) -> impl IntoElement {
        let t = theme();
        let mut row = div().flex().p(px(2.)).gap(px(2.)).rounded(px(7.)).bg(rgb(t.raised));
        for (index, (key, label)) in options.iter().enumerate() {
            let active = *key == current;
            let key: &'static str = key;
            row = row.child(
                div()
                    .id((id, index))
                    .px_3()
                    .py(px(2.))
                    .rounded(px(5.))
                    .cursor_pointer()
                    .when(active, |d| d.bg(rgb(t.control)).shadow_xs())
                    .child(*label)
                    .on_click(cx.listener(move |this, _: &ClickEvent, _, cx| pick(this, key, cx))),
            );
        }
        row
    }

    // MARK: Pages

    fn render_list(&self, spec: &'static ListSpec, cx: &mut Context<Self>) -> AnyElement {
        let t = theme();
        let rows = self.rows_in_view(spec, cx);
        let mut page = div().flex().flex_col().size_full();

        if SECTIONS[self.section].key == "assets" {
            let mut bar = div().flex().items_center().gap_1p5().px_3().py_2().bg(rgb(t.sidebar)).border_b_1().border_color(rgb(t.border));
            let mut chips: Vec<(Option<&'static str>, String)> = vec![(None, "All".to_string())];
            for (code, label) in ASSET_STATUSES {
                let n = self.status_counts.get(*code).and_then(Value::as_f64).map(|n| format!(" {}", ui::number(n))).unwrap_or_default();
                chips.push((Some(*code), format!("{label}{n}")));
            }
            for (index, (code, label)) in chips.into_iter().enumerate() {
                let active = self.asset_status == code;
                bar = bar.child(
                    div()
                        .id(("chip", index))
                        .px(px(10.))
                        .py(px(3.))
                        .rounded_full()
                        .cursor_pointer()
                        .bg(if active { alpha(t.accent, 0.2) } else { alpha(t.raised, 1.) })
                        .text_color(rgb(if active { t.accent } else { t.fg }))
                        .child(label)
                        .on_click(cx.listener(move |this, _: &ClickEvent, _, cx| {
                            this.asset_status = code;
                            this.load_page(cx);
                        })),
                );
            }
            bar = bar.child(div().flex_1()).child(self.checkbox("include-archived", "Include archived", self.include_archived, cx, |this, cx| {
                this.include_archived = !this.include_archived;
                this.load_page(cx);
            }));
            page = page.child(bar);
        }

        let mut header = div()
            .flex()
            .items_center()
            .h(px(28.))
            .flex_none()
            .px_3()
            .gap_3()
            .border_b_1()
            .border_color(rgb(t.border))
            .text_size(px(12.))
            .font_weight(FontWeight::MEDIUM)
            .text_color(rgb(t.muted));
        for (index, column) in spec.columns.iter().enumerate() {
            let sorted = self.sort.filter(|(c, _)| *c == index);
            let mut cell = div()
                .id(("col", index))
                .flex()
                .items_center()
                .gap_1()
                .cursor_pointer()
                .overflow_hidden()
                .child(div().truncate().child(column.header))
                .on_click(cx.listener(move |this, _: &ClickEvent, _, cx| {
                    this.sort = match this.sort {
                        Some((c, true)) if c == index => Some((c, false)),
                        Some((c, false)) if c == index => None,
                        _ => Some((index, true)),
                    };
                    cx.notify();
                }));
            if let Some((_, ascending)) = sorted {
                cell = cell.text_color(rgb(t.fg)).child(icon(if ascending { "sort-up" } else { "sort-down" }, 11., t.fg));
            }
            header = header.child(if column.width > 0. { cell.w(px(column.width)).flex_none() } else { cell.flex_1() });
        }
        page = page.child(header);

        let mut body = div()
            .id(("rows", self.section))
            .key_context("Table")
            .track_focus(&self.table_focus)
            .on_action(cx.listener(|this, _: &RowUp, _, cx| this.move_selection(-1, cx)))
            .on_action(cx.listener(|this, _: &RowDown, _, cx| this.move_selection(1, cx)))
            .on_action(cx.listener(|this, _: &RowOpen, _, cx| this.open_selected(cx)))
            .flex()
            .flex_col()
            .flex_1()
            .min_h(px(0.))
            .overflow_y_scroll();
        for (index, row) in rows.iter().enumerate() {
            let id = Self::row_id(spec, row);
            let selected = self.selected.as_deref() == Some(id.as_str());
            let base = if selected { t.accent } else if index % 2 == 1 { t.row_alt } else { t.bg };
            let text = if selected { t.on_accent } else { t.fg };
            let mut line = div().id(("row", index)).flex().flex_none().items_center().h(px(28.)).px_3().gap_3().bg(rgb(base)).text_color(rgb(text));
            for column in spec.columns {
                let value = get(row, column.key);
                let leaf = column.key.rsplit('.').next().unwrap_or(column.key);
                let shown = show(leaf, value, row);
                let cell: AnyElement = if column.badge && !shown.is_empty() {
                    badge(shown.clone(), tone_for(value.as_str().unwrap_or(&shown))).into_any_element()
                } else if shown.is_empty() {
                    div().text_color(rgb(if selected { t.on_accent } else { t.muted })).child("—").into_any_element()
                } else if matches!(leaf, "assetTag" | "sku" | "code" | "reference") {
                    div().truncate().font_family(ui::mono_font()).text_size(px(12.)).child(shown).into_any_element()
                } else {
                    div().truncate().child(shown).into_any_element()
                };
                let wrapper = div().flex().overflow_hidden().child(cell);
                line = line.child(if column.width > 0. { wrapper.w(px(column.width)).flex_none() } else { wrapper.flex_1() });
            }
            let inline = matches!(spec.open, Open::Inline { .. }).then(|| row.clone());
            let section_index = self.section;
            line = line.on_click(cx.listener(move |this, event: &ClickEvent, window, cx| {
                window.focus(&this.table_focus);
                this.selected = Some(id.clone());
                if event.click_count() >= 2 {
                    this.open_record(section_index, id.clone(), inline.clone(), cx);
                }
                cx.notify();
            }));
            body = body.child(line);
        }
        if rows.is_empty() {
            let search = self.search.read(cx).text();
            body = body.child(if self.page.loading {
                Self::empty_state(SECTIONS[self.section].key, "Loading…")
            } else if let Some(error) = &self.page.error {
                div().p_6().child(ui::error_text(error.clone())).into_any_element()
            } else if !search.is_empty() {
                Self::empty_state("search", format!("Nothing matches “{search}”"))
            } else {
                Self::empty_state(SECTIONS[self.section].key, format!("No {}", SECTIONS[self.section].label.to_lowercase()))
            });
        }
        page = page.child(body);

        let mut footer = div()
            .flex()
            .flex_none()
            .items_center()
            .h(px(36.))
            .px_3()
            .gap_2()
            .bg(rgb(t.sidebar))
            .border_t_1()
            .border_color(rgb(t.border))
            .child(ui::muted(format!("{} shown", rows.len())))
            .child(div().flex_1());
        if self.page.cursor.is_some() {
            footer = footer.child(
                disabled(button("more", "Load More", Kind::Secondary), self.page.loading).on_click(cx.listener(move |this, _: &ClickEvent, _, cx| {
                    let args = this.list_args(spec, cx);
                    this.load_list(spec, args, true, cx);
                })),
            );
        }
        page.child(footer).into_any_element()
    }

    /// The main object of a record result: the result itself, or the nested record it wraps.
    fn primary(value: &Value) -> &Value {
        const WRAPPED: &[&str] = &["asset", "project", "trip", "checklist", "license", "contract", "receipt", "user", "person", "location", "category", "vehicle"];
        let named = |v: &Value| ["name", "title", "assetTag", "displayName", "reference", "sku"].iter().any(|k| v.get(*k).is_some_and(Value::is_string));
        if named(value) {
            return value;
        }
        WRAPPED.iter().find_map(|k| value.get(*k).filter(|v| v.is_object())).unwrap_or(value)
    }

    fn record_title(value: &Value) -> (String, Option<String>) {
        let main = Self::primary(value);
        let name = ["name", "title", "displayName", "personName", "recipientName", "purpose"].iter().find_map(|k| str_at(main, k));
        let code = ["assetTag", "sku", "code", "reference"].iter().find_map(|k| str_at(main, k));
        match (name, code) {
            (Some(name), Some(code)) if name != code => (name, Some(code)),
            (Some(name), _) => (name, None),
            (None, Some(code)) => (code, None),
            (None, None) => ("Details".into(), None),
        }
    }

    fn render_record(&self, spec: &'static ListSpec, cx: &mut Context<Self>) -> AnyElement {
        if let Some(status) = Self::status_line(&self.record) {
            return status;
        }
        let Some(value) = self.record.value.clone() else { return div().into_any_element() };
        let nested: &'static [(&'static str, Action)] = match &spec.open {
            Open::Detail { nested, .. } => nested,
            Open::Inline { .. } => &[],
        };
        let t = theme();
        let main = Self::primary(&value).clone();
        let (name, code) = Self::record_title(&value);
        let mut sub = div().flex().items_center().gap_2();
        if let Some(code) = code {
            sub = sub.child(div().font_family(ui::mono_font()).text_color(rgb(t.muted)).child(code));
        }
        for key in ["statusLabel", "status", "state", "lifecycle", "renewalState"] {
            if let Some(text) = str_at(&main, key) {
                let raw = if key == "statusLabel" { str_at(&main, "status").unwrap_or_else(|| text.clone()) } else { text.clone() };
                sub = sub.child(badge(if key == "statusLabel" { text } else { ui::label(&text) }, tone_for(&raw)));
                break;
            }
        }
        if bool_at(&main, "isArchived") {
            sub = sub.child(badge("Archived", Tone::Warn));
        }
        let header = div().flex().flex_col().gap_1().child(ui::title(name)).child(sub);
        let (mut left, mut right) = self.render_cards(&main, nested, "Details", cx);
        if main != value {
            // The wrapper's own fields and lists (tasks, members, seats…).
            let mut rest = value.clone();
            if let Some(map) = rest.as_object_mut() {
                map.retain(|_, v| *v != main);
            }
            let (l, r) = self.render_cards(&rest, nested, "Summary", cx);
            left.extend(l);
            right.extend(r);
        }
        Self::scroll_page("record", div().flex().flex_col().gap_5().child(header).child(Self::columns(left, right)))
    }

    fn render_object(&self, parts: &'static [ObjectPart], cx: &mut Context<Self>) -> AnyElement {
        let mut page = div().flex().flex_col().gap_6();
        for (index, part) in parts.iter().enumerate() {
            let mut block = div().flex().flex_col().gap_3();
            if parts.len() > 1 {
                block = block.child(div().text_size(px(17.)).font_weight(FontWeight::SEMIBOLD).child(part.title));
            }
            match self.parts.get(index) {
                Some(Ok(value)) => {
                    let (left, right) = self.render_cards(value, part.nested, "Settings", cx);
                    block = block.child(Self::columns(left, right));
                }
                Some(Err(message)) if message == "Loading…" => block = block.child(ui::muted(message.clone())),
                Some(Err(message)) => block = block.child(ui::error_text(message.clone())),
                None => {}
            }
            page = page.child(block);
        }
        Self::scroll_page("object", page)
    }

    fn kpi(&self, id: &'static str, title: String, value: String, icon_name: &str, target: &'static str, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme();
        card()
            .id(id)
            .flex_1()
            .min_w(px(170.))
            .gap_1p5()
            .cursor_pointer()
            .hover(move |s| s.bg(rgb(t.raised)))
            .child(icon(icon_name, 20., t.highlight))
            .child(div().text_size(px(24.)).font_weight(FontWeight::SEMIBOLD).child(value))
            .child(ui::muted(title))
            .on_click(cx.listener(move |this, _: &ClickEvent, _, cx| this.go_key(target, cx)))
    }

    fn render_dashboard(&self, cx: &mut Context<Self>) -> AnyElement {
        if let Some(status) = Self::status_line(&self.page) {
            return status;
        }
        let Some(value) = self.page.value.clone() else { return div().into_any_element() };
        let name = str_at(&self.access, "user.displayName").unwrap_or_default();
        let first = name.split(' ').next().unwrap_or(&name).to_string();
        let company = str_at(&self.access, "company.brandName").filter(|b| !b.is_empty()).or_else(|| str_at(&self.access, "company.name")).unwrap_or_default();
        let mut page = div().flex().flex_col().gap_5().child(div().flex().flex_col().gap_0p5().child(ui::title(format!("Hello, {first}"))).child(ui::muted(company)));
        let n = |key: &str| ui::number(value.pointer(key).and_then(Value::as_f64).unwrap_or(0.));
        let mut tiles = div().flex().flex_wrap().gap_4();
        if value.get("assetKpis").is_some_and(Value::is_object) {
            tiles = tiles
                .child(self.kpi("kpi-active", "Active assets".into(), n("/assetKpis/active"), "assets", "assets", cx))
                .child(self.kpi("kpi-assigned", "Assigned".into(), n("/assetKpis/assigned"), "people", "assets", cx))
                .child(self.kpi("kpi-stock", "In stock".into(), n("/assetKpis/inStock"), "inventory", "assets", cx))
                .child(self.kpi("kpi-absent", "Missing from source".into(), n("/assetKpis/sourceAbsent"), "discovery", "discovery", cx));
        }
        if value.get("alertSummary").is_some_and(Value::is_object) {
            let urgent = value.pointer("/alertSummary/urgentUnread").and_then(Value::as_f64).unwrap_or(0.);
            let title = if urgent > 0. { format!("Unread ({} urgent)", ui::number(urgent)) } else { "Unread alerts".into() };
            tiles = tiles.child(self.kpi("kpi-alerts", title, n("/alertSummary/unread"), "alerts", "inbox", cx));
        }
        page = page.child(tiles);

        let mut left = Vec::new();
        let mut right = Vec::new();
        if let Some(tasks) = value.get("tasks").and_then(Value::as_array).filter(|t| !t.is_empty()) {
            let mut list = card_titled("Needs attention", Some("lifecycle"));
            for (index, task) in tasks.iter().enumerate() {
                let href = str_at(task, "href").unwrap_or_default();
                let target = href.trim_start_matches('/').split(['/', '?']).next().unwrap_or("").to_string();
                let section = SECTIONS.iter().position(|s| s.key.eq_ignore_ascii_case(&target) || s.label.eq_ignore_ascii_case(&target)).filter(|s| self.visible.contains(s));
                let mut line = div()
                    .id(("task", index))
                    .flex()
                    .items_center()
                    .justify_between()
                    .py_1()
                    .child(str_at(task, "title").unwrap_or_default())
                    .child(badge(ui::number(task.get("count").and_then(Value::as_f64).unwrap_or(0.)), Tone::Warn));
                if let Some(section) = section {
                    line = line.cursor_pointer().on_click(cx.listener(move |this, _: &ClickEvent, _, cx| this.go(section, cx)));
                }
                list = list.child(line);
            }
            left.push(list.into_any_element());
        }
        if let Some(latest) = value.pointer("/alertSummary/latest").and_then(Value::as_array).filter(|l| !l.is_empty()) {
            let mut list = card_titled("Latest alerts", Some("alerts"));
            for alert in latest {
                let severity = str_at(alert, "severity").unwrap_or_default();
                list = list.child(
                    div()
                        .flex()
                        .gap_2()
                        .items_center()
                        .py_1()
                        .child(badge(ui::label(&severity), tone_for(&severity)))
                        .child(div().flex_1().truncate().child(str_at(alert, "title").unwrap_or_default()))
                        .child(ui::caption(show("createdAt", get(alert, "createdAt"), alert))),
                );
            }
            left.push(list.into_any_element());
        }
        if let Some(financial) = value.get("financial").and_then(Value::as_object).filter(|f| !f.is_empty()) {
            if let Some(rows) = record::fields(financial, &value["financial"]) {
                right.push(card_titled("Financial snapshot", Some("budgets")).child(rows).into_any_element());
            }
        }
        if let Some(integrations) = value.get("integrations").and_then(Value::as_array).filter(|i| !i.is_empty()) {
            let mut list = card_titled("Integrations", Some("integrations"));
            for item in integrations {
                let status = str_at(item, "lastStatus").unwrap_or_else(|| if bool_at(item, "enabled") { "on".into() } else { "off".into() });
                list = list.child(div().flex().items_center().justify_between().py_1().child(ui::label(&str_at(item, "provider").unwrap_or_default())).child(badge(ui::label(&status), tone_for(&status))));
            }
            right.push(list.into_any_element());
        }
        Self::scroll_page("dashboard", page.child(Self::columns(left, right)))
    }

    fn render_inbox(&self, cx: &mut Context<Self>) -> AnyElement {
        let t = theme();
        if let Some(status) = Self::status_line(&self.page) {
            return status;
        }
        let items = self.page.value.as_ref().and_then(|v| v.get("page")).and_then(Value::as_array).cloned().unwrap_or_default();
        if items.is_empty() {
            return Self::empty_state("inbox", "You're all caught up");
        }
        let mut list = div().id("inbox").flex().flex_col().size_full().overflow_y_scroll();
        for (index, item) in items.iter().enumerate() {
            let id = str_at(item, "id").unwrap_or_default();
            let read = bool_at(item, "isRead");
            let severity = str_at(item, "severity").unwrap_or_default();
            let (id_read, id_dismiss) = (id.clone(), id.clone());
            let dot = if read { alpha(t.bg, 0.) } else { rgb(t.info).into() };
            list = list.child(
                div()
                    .flex()
                    .gap_3()
                    .px_4()
                    .py_3()
                    .border_b_1()
                    .border_color(rgb(t.border))
                    .child(div().mt(px(6.)).w(px(8.)).h(px(8.)).rounded_full().flex_none().bg(dot))
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .flex_1()
                            .gap_1()
                            .child(
                                div()
                                    .flex()
                                    .items_center()
                                    .gap_2()
                                    .child(div().flex_1().font_weight(if read { FontWeight::NORMAL } else { FontWeight::SEMIBOLD }).child(str_at(item, "title").unwrap_or_default()))
                                    .child(badge(ui::label(&severity), tone_for(&severity)))
                                    .child(ui::caption(show("createdAt", get(item, "createdAt"), item))),
                            )
                            .child(ui::muted(str_at(item, "body").unwrap_or_default()))
                            .child(
                                div()
                                    .flex()
                                    .gap_3()
                                    .child(button(("read", index), if read { "Mark as Unread" } else { "Mark as Read" }, Kind::Ghost).on_click(cx.listener(move |this, _: &ClickEvent, _, cx| {
                                        let path = if read { "notifications:markUnread" } else { "notifications:markRead" };
                                        this.call("mutation", path, json!({ "notificationId": id_read }), cx)
                                    })))
                                    .child(button(("dismiss", index), "Dismiss", Kind::Ghost).on_click(cx.listener(move |this, _: &ClickEvent, _, cx| {
                                        this.call("mutation", "notifications:dismiss", json!({ "notificationId": id_dismiss }), cx)
                                    }))),
                            ),
                    ),
            );
        }
        list.into_any_element()
    }

    fn render_scan(&self, cx: &mut Context<Self>) -> AnyElement {
        let t = theme();
        let mut page = div()
            .flex()
            .flex_col()
            .gap_4()
            .max_w(px(640.))
            .child(div().flex().flex_col().gap_1().child(ui::title("Scan")).child(ui::muted("Scan a label with a barcode scanner, or type an asset tag, serial, SKU or location code, then press Return.")))
            .child(div().w(px(420.)).child(self.search.clone()));
        if self.page.loading || self.page.error.is_some() {
            if let Some(status) = Self::status_line(&self.page) {
                page = page.child(status);
            }
        }
        if let Some(value) = &self.page.value {
            let matches = value.get("matches").and_then(Value::as_array).cloned().unwrap_or_default();
            if matches.is_empty() {
                page = page.child(ui::muted("Nothing has that code."));
            } else {
                let mut list = card();
                for (index, hit) in matches.iter().enumerate() {
                    let kind = str_at(hit, "kind").unwrap_or_default();
                    let (section, id) = match kind.as_str() {
                        "stock" => ("inventory", str_at(hit, "stockItemId")),
                        "location" => ("locations", str_at(hit, "locationId")),
                        _ => ("assets", str_at(hit, "assetId")),
                    };
                    let label = [str_at(hit, "assetTag").or_else(|| str_at(hit, "sku")).or_else(|| str_at(hit, "code")), str_at(hit, "name")].into_iter().flatten().collect::<Vec<_>>().join(" · ");
                    let mut line = div().id(("hit", index)).flex().items_center().gap_2().py_1().child(icon(section, 16., t.highlight)).child(div().flex_1().child(label)).child(badge(ui::label(&kind), Tone::Info));
                    if let (Some(section), Some(id)) = (index_of(section).filter(|s| self.visible.contains(s)), id) {
                        line = line.cursor_pointer().child(icon("chevron-right", 13., t.muted)).on_click(cx.listener(move |this, _: &ClickEvent, _, cx| this.open_record(section, id.clone(), None, cx)));
                    }
                    list = list.child(line);
                }
                page = page.child(list);
            }
        }
        Self::scroll_page("scan", page)
    }

    fn render_reports(&self, cx: &mut Context<Self>) -> AnyElement {
        let t = theme();
        let mut page = div().flex().flex_col().size_full().child(
            div().flex().flex_none().items_center().px_3().py_2().bg(rgb(t.sidebar)).border_b_1().border_color(rgb(t.border)).child(self.segmented("family", &REPORT_FAMILIES, self.report_family, cx, |this, key, cx| {
                this.report_family = key;
                this.load_page(cx);
            })),
        );
        if let Some(status) = Self::status_line(&self.page) {
            return page.child(status).into_any_element();
        }
        if let Some(value) = &self.page.value {
            let headers: Vec<String> = value.get("headers").and_then(Value::as_array).map(|h| h.iter().filter_map(Value::as_str).map(str::to_owned).collect()).unwrap_or_default();
            let rows = value.get("rows").and_then(Value::as_array).cloned().unwrap_or_default();
            let mut head = div().flex().flex_none().items_center().h(px(28.)).px_3().gap_3().border_b_1().border_color(rgb(t.border)).text_size(px(12.)).font_weight(FontWeight::MEDIUM).text_color(rgb(t.muted));
            for header in &headers {
                head = head.child(div().flex_1().truncate().child(header.clone()));
            }
            let mut body = div().id("report-rows").flex().flex_col().overflow_y_scroll().flex_1().min_h(px(0.));
            for (index, row) in rows.iter().take(500).enumerate() {
                let mut line = div().flex().flex_none().items_center().h(px(28.)).px_3().gap_3().bg(rgb(if index % 2 == 1 { t.row_alt } else { t.bg }));
                for cell in row.as_array().into_iter().flatten() {
                    let text = match cell {
                        Value::String(s) => s.clone(),
                        other => show("", other, &Value::Null),
                    };
                    line = line.child(div().flex_1().truncate().child(text));
                }
                body = body.child(line);
            }
            let note = if bool_at(value, "capped") { format!("{} rows shown. Export for the full report.", rows.len()) } else { format!("{} rows", rows.len()) };
            page = page.child(head).child(body).child(div().flex().flex_none().items_center().h(px(36.)).px_3().bg(rgb(t.sidebar)).border_t_1().border_color(rgb(t.border)).child(ui::muted(note)));
        }
        page.into_any_element()
    }

    fn render_account(&self, cx: &mut Context<Self>) -> AnyElement {
        let env = self.client.env();
        let name = str_at(&self.access, "user.displayName").unwrap_or_default();
        let email = str_at(&self.access, "user.email").unwrap_or_default();
        let roles = self.access.get("roles").and_then(Value::as_array).map(|r| r.iter().filter_map(|r| str_at(r, "name")).collect::<Vec<_>>().join(", ")).unwrap_or_default();
        let mut page = div().flex().flex_col().gap_4().max_w(px(720.)).child(ui::title("Account"));
        if bool_at(&self.access, "mustChangePassword") {
            page = page.child(card().child(ui::error_text("Your administrator set a temporary password. Choose a new one to continue.")));
        }
        let env_tone = if env == Env::Production { Tone::Good } else { Tone::Warn };
        page = page.child(
            card_titled("Profile", Some("account"))
                .child(Self::info_row("Name", div().child(name)))
                .child(Self::info_row("Email", div().child(email)))
                .child(Self::info_row("Role", div().child(roles)))
                .child(Self::info_row("Company", div().child(format!("{}.nidus.sh", self.client.session.company))))
                .child(Self::info_row("Connected to", badge(format!("{} · {}", env.label(), env.deployment()), env_tone)))
                .child(div().flex().gap_2().pt_1().child(button("edit-name", "Change Name…", Kind::Secondary).on_click(cx.listener(|this, _: &ClickEvent, window, cx| {
                    let record = this.access.clone();
                    this.open_form(&crate::forms::DISPLAY_NAME, record, window, cx)
                })))),
        );
        let password_user = self.page.value.as_ref().map_or(true, |v| bool_at(v, "passwordUser"));
        if password_user && !self.demo {
            page = page.child(
                card_titled("Password", Some("ownerRecovery"))
                    .child(self.current_password.clone())
                    .child(self.new_password.clone())
                    .child(div().flex().justify_end().child(disabled(button("change-password", "Change Password", Kind::Primary), self.busy_action).on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.change_password(cx))))),
            );
        }
        if let Some(security) = &self.page.value {
            let mut sec = card_titled("Security", Some("entra"));
            if let Some(rows) = security.as_object().and_then(|m| record::fields(m, security)) {
                sec = sec.child(rows);
            }
            page = page.child(sec.child(ui::caption("Set up two-step verification and passkeys on the web (Account → Security).")));
        }
        page = page.child(
            card_titled("Help", Some("support"))
                .child(
                    div()
                        .flex()
                        .gap_2()
                        .child(button("guide", "Nidus User Guide", Kind::Secondary).on_click(cx.listener(|_, _: &ClickEvent, _, cx| cx.open_url("https://nidus.sh/doc"))))
                        .child(button("open-web", "Open Nidus on the Web", Kind::Secondary).on_click(cx.listener(|this, _: &ClickEvent, _, cx| cx.open_url(&this.web_origin()))))
                        .child(button("report-bug", "Report a Bug…", Kind::Secondary).on_click(cx.listener(|this, _: &ClickEvent, window, cx| this.open_form(&crate::forms::BUG_REPORT, json!({}), window, cx)))),
                )
                .child(ui::caption(format!("Nidus for IT {} · {}", env!("CARGO_PKG_VERSION"), std::env::consts::OS))),
        );
        page = page.child(div().flex().child(button("sign-out", if self.demo { "Leave Demo" } else { "Sign Out" }, Kind::Danger).on_click(cx.listener(|_, _: &ClickEvent, _, cx| cx.emit(ShellEvent::SignedOut { message: None })))));
        Self::scroll_page("account", page)
    }

    fn render_branding(&self, cx: &mut Context<Self>) -> AnyElement {
        let company = self.access.get("company").cloned().unwrap_or_default();
        let swatch = |hex: Option<String>| {
            let color = hex.as_deref().and_then(|h| u32::from_str_radix(h.trim_start_matches('#'), 16).ok()).unwrap_or(0x888888);
            div().flex().items_center().gap_2().child(div().w(px(16.)).h(px(16.)).rounded(px(4.)).bg(rgb(color)).border_1().border_color(rgb(theme().border))).child(hex.unwrap_or_default())
        };
        let page = div().flex().flex_col().gap_4().max_w(px(720.)).child(ui::title("Branding")).child(
            card_titled("Company look", Some("branding"))
                .child(Self::info_row("Company name", div().child(str_at(&company, "name").unwrap_or_default())))
                .child(Self::info_row("Brand name", div().child(str_at(&company, "brandName").unwrap_or_default())))
                .child(Self::info_row("Primary color", swatch(str_at(&company, "primaryColor"))))
                .child(Self::info_row("Accent color", swatch(str_at(&company, "accentColor"))))
                .child(div().flex().gap_2().pt_1().child(button("edit-branding", "Edit…", Kind::Secondary).on_click(cx.listener(|this, _: &ClickEvent, window, cx| {
                    let record = this.access.clone();
                    this.open_form(&crate::forms::BRANDING, record, window, cx)
                }))))
                .child(ui::caption("Upload a logo or favicon on the web (Admin → Branding).")),
        );
        Self::scroll_page("branding", page)
    }

    fn render_imports(&self, cx: &mut Context<Self>) -> AnyElement {
        let mut page = div().flex().flex_col().gap_4().max_w(px(860.)).child(
            div().flex().flex_col().gap_1().child(ui::title("Import")).child(ui::muted("Add or update assets or stock from a CSV file. Nothing is saved until you import, and a row with a problem stops the whole file.")),
        );
        let writes_assets = self.can(&["assets.write"]);
        let writes_stock = self.can(&["inventory.write"]) && self.has_feature("inventory");
        page = page.child(
            div()
                .flex()
                .gap_2()
                .when(writes_assets, |d| d.child(button("import-assets", "Choose Assets CSV…", Kind::Secondary).on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.pick_import(false, cx)))))
                .when(writes_stock, |d| d.child(button("import-stock", "Choose Stock CSV…", Kind::Secondary).on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.pick_import(true, cx)))))
                .child(button("template", "Get a Template", Kind::Ghost).on_click(cx.listener(|this, _: &ClickEvent, _, cx| cx.open_url(&format!("{}/imports", this.web_origin()))))),
        );
        if let Some(run) = &self.import {
            let mut box_ = card_titled(format!("{} ({})", run.file, if run.stock { "stock" } else { "assets" }), Some("imports"));
            match &run.preview {
                None => box_ = box_.child(ui::muted("Checking the file…")),
                Some(preview) => {
                    let n = |k: &str| ui::number(preview.get(k).and_then(Value::as_f64).unwrap_or(0.));
                    box_ = box_
                        .child(Self::info_row("Rows", div().child(n("rowCount"))))
                        .child(Self::info_row("New", div().child(n("created"))))
                        .child(Self::info_row("Updated", div().child(n("updated"))))
                        .child(Self::info_row("Unchanged", div().child(n("unchanged"))));
                    let issues = preview.get("issues").and_then(Value::as_array).cloned().unwrap_or_default();
                    if !issues.is_empty() {
                        box_ = box_.child(ui::error_text(format!("Fix {} problems before importing:", issues.len()))).child(self.nested_table("issues".into(), "issues", &issues, &[], cx));
                    }
                    let ok = bool_at(preview, "ok");
                    box_ = box_.child(
                        div()
                            .flex()
                            .justify_end()
                            .gap_2()
                            .child(button("import-cancel", "Cancel", Kind::Secondary).on_click(cx.listener(|this, _: &ClickEvent, _, cx| {
                                this.import = None;
                                cx.notify();
                            })))
                            .child(disabled(button("import-go", format!("Import {} Rows", n("rowCount")), Kind::Primary), !ok || self.busy_action).on_click(cx.listener(move |this, _: &ClickEvent, _, cx| {
                                if ok {
                                    this.commit_import(cx);
                                }
                            }))),
                    );
                }
            }
            page = page.child(box_);
        }
        if let Some(recent) = self.page.value.as_ref().and_then(|v| v.get("runs")).and_then(Value::as_array).filter(|r| !r.is_empty()) {
            page = page.child(card_titled("Recent imports", None).child(self.nested_table("runs".into(), "runs", recent, &[], cx)));
        }
        Self::scroll_page("imports", page)
    }

    // MARK: Chrome

    fn brand_mark(&self) -> AnyElement {
        let primary = str_at(&self.access, "company.primaryColor").and_then(|h| u32::from_str_radix(h.trim_start_matches('#'), 16).ok());
        let name = str_at(&self.access, "company.brandName").filter(|n| !n.is_empty()).or_else(|| str_at(&self.access, "company.name")).unwrap_or_else(|| "N".into());
        match primary {
            Some(color) => div()
                .w(px(30.))
                .h(px(30.))
                .flex_none()
                .rounded(px(7.))
                .bg(rgb(color))
                .flex()
                .items_center()
                .justify_center()
                .text_color(rgb(if ui::readable(0xffffff, color, 3.) == 0xffffff { 0xffffff } else { 0x1d1d1f }))
                .font_weight(FontWeight::BOLD)
                .child(name.chars().next().unwrap_or('N').to_uppercase().to_string())
                .into_any_element(),
            None => nest_mark(30.).into_any_element(),
        }
    }

    fn render_sidebar(&self, cx: &mut Context<Self>) -> AnyElement {
        let t = theme();
        let company = str_at(&self.access, "company.brandName").filter(|n| !n.is_empty()).or_else(|| str_at(&self.access, "company.name")).unwrap_or_else(|| self.client.session.company.clone());
        let mut header = div()
            .flex()
            .items_center()
            .gap_2p5()
            .px_2()
            .py_2()
            .child(self.brand_mark())
            .child(
                div()
                    .flex()
                    .flex_col()
                    .flex_1()
                    .overflow_hidden()
                    .child(div().font_weight(FontWeight::SEMIBOLD).truncate().child(company))
                    .child(div().text_size(px(11.)).text_color(rgb(t.muted)).truncate().child(str_at(&self.access, "user.displayName").unwrap_or_default())),
            );
        if self.demo {
            header = header.child(badge("Demo", Tone::Warn));
        }
        let mut list = div().id("nav").flex().flex_col().flex_1().min_h(px(0.)).overflow_y_scroll().px_2().pb_2();
        let mut last_group = None;
        for &index in &self.visible {
            let section = &SECTIONS[index];
            if section.key == "account" {
                continue;
            }
            let collapsed = self.collapsed.iter().any(|g| g == section.group.label());
            if last_group != Some(section.group) {
                last_group = Some(section.group);
                let group = section.group;
                list = list.child(
                    div()
                        .id(SharedString::from(format!("group-{}", group.label())))
                        .flex()
                        .flex_none()
                        .items_center()
                        .justify_between()
                        .mt_3()
                        .mb_0p5()
                        .px_2()
                        .h(px(20.))
                        .cursor_pointer()
                        .text_size(px(11.))
                        .font_weight(FontWeight::BOLD)
                        .text_color(rgb(t.muted))
                        .child(group.label())
                        .child(icon(if collapsed { "chevron-right" } else { "chevron-down" }, 11., t.muted))
                        .on_click(cx.listener(move |this, _: &ClickEvent, _, cx| this.toggle_group(group, cx))),
                );
            }
            if collapsed {
                continue;
            }
            let active = index == self.section;
            let (text, glyph) = if active { (t.on_accent, t.on_accent) } else { (t.fg, t.accent) };
            let mut item = div()
                .id(("nav", index))
                .flex()
                .flex_none()
                .items_center()
                .gap_2()
                .h(px(28.))
                .px_2()
                .rounded(px(6.))
                .cursor_pointer()
                .text_color(rgb(text))
                .when(active, |d| d.bg(rgb(t.accent)))
                .when(!active, |d| d.hover(move |s| s.bg(alpha(t.raised, 0.8))))
                .child(icon(section.key, 16., glyph))
                .child(div().flex_1().truncate().child(section.label))
                .on_click(cx.listener(move |this, _: &ClickEvent, _, cx| this.go(index, cx)));
            if section.key == "inbox" && self.unread > 0 {
                item = item.child(div().text_size(px(12.)).text_color(rgb(if active { t.on_accent } else { t.muted })).child(self.unread.to_string()));
            }
            list = list.child(item);
        }
        let env = self.client.env();
        let mut sidebar = div().flex().flex_col().w(px(230.)).flex_none().h_full().bg(rgb(t.sidebar)).border_r_1().border_color(rgb(t.border)).child(div().px_2().pt_2().child(header)).child(list);
        if env != Env::Production {
            sidebar = sidebar.child(div().p_3().border_t_1().border_color(rgb(t.border)).child(badge(format!("{} · {}", env.label(), env.deployment()), Tone::Warn)));
        }
        sidebar.into_any_element()
    }

    fn record_actions(&self) -> &'static [Action] {
        match &SECTIONS[self.section].page {
            Page::List(spec) => match &spec.open {
                Open::Detail { actions, .. } | Open::Inline { actions } => actions,
            },
            _ => &[],
        }
    }

    fn render_toolbar(&self, cx: &mut Context<Self>) -> AnyElement {
        let t = theme();
        let section = &SECTIONS[self.section];
        let in_record = matches!(self.route, Route::Record { .. });
        let title = match (&self.route, &self.record.value) {
            (Route::Record { .. }, Some(value)) => {
                let (name, code) = Self::record_title(value);
                code.unwrap_or(name)
            }
            _ => section.label.to_string(),
        };
        let mut bar = div().flex().flex_none().items_center().gap_1().h(px(52.)).px_3().border_b_1().border_color(rgb(t.border)).bg(rgb(t.bg));
        if !self.back.is_empty() {
            bar = bar.child(tool("back", "chevron-left").on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.go_back(cx))));
        }
        bar = bar.child(div().pl_1().text_size(px(15.)).font_weight(FontWeight::BOLD).truncate().child(title)).child(div().flex_1().min_w(px(12.)));

        match (&section.page, in_record) {
            (Page::List(spec), false) => {
                for (index, action) in self.visible_actions(spec.toolbar, &Value::Null).into_iter().enumerate() {
                    bar = bar.child(
                        div().ml_1().child(disabled(button(("toolbar", index), action.label, Kind::Secondary), self.busy_action).on_click(cx.listener(move |this, _: &ClickEvent, window, cx| this.perform(action, Value::Null, window, cx)))),
                    );
                }
                if let Some(form) = spec.create {
                    let writable = self.can(match section.key {
                        "inventory" => &["inventory.write"],
                        "assets" | "licenses" | "contracts" | "locations" | "categories" => &["assets.write"],
                        "projects" => &["projects.write"],
                        "users" => &["admin.access"],
                        _ => &[],
                    });
                    if writable {
                        bar = bar.child(tool("create", "plus").on_click(cx.listener(move |this, _: &ClickEvent, window, cx| this.open_form(form, json!({}), window, cx))));
                    }
                }
                if section.key == "assets" && self.has_section("imports") {
                    bar = bar.child(tool("import", "imports").on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.go_key("imports", cx))));
                }
                bar = bar.child(div().w(px(220.)).mx_1().child(self.search.clone()));
            }
            (Page::List(_), true) => {
                if let Some(value) = &self.record.value {
                    let (more, shown): (Vec<_>, Vec<_>) = self.visible_actions(self.record_actions(), value).into_iter().partition(|a| a.danger);
                    for (index, action) in shown.into_iter().enumerate() {
                        let record = value.clone();
                        bar = bar.child(
                            div().ml_1().child(disabled(button(("record-action", index), action.label, Kind::Secondary), self.busy_action).on_click(cx.listener(move |this, _: &ClickEvent, window, cx| this.perform(action, record.clone(), window, cx)))),
                        );
                    }
                    if !more.is_empty() {
                        bar = bar.child(tool("more", "ellipsis").on_click(cx.listener(|this, _: &ClickEvent, _, cx| {
                            this.menu = if this.menu == Some(Menu::More) { None } else { Some(Menu::More) };
                            cx.notify();
                        })));
                    }
                }
            }
            (Page::Inbox, _) => {
                bar = bar.child(button("mark-all", "Mark All Read", Kind::Secondary).on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.call("mutation", "notifications:markAllRead", json!({}), cx))));
            }
            (Page::Object(parts), _) => {
                for (p, part) in parts.iter().enumerate() {
                    if let Some(Ok(value)) = self.parts.get(p) {
                        for (index, action) in self.visible_actions(part.actions, value).into_iter().enumerate() {
                            let record = value.clone();
                            let id = SharedString::from(format!("part-{p}-{index}"));
                            bar = bar.child(div().ml_1().child(disabled(button(id, action.label, Kind::Secondary), self.busy_action).on_click(cx.listener(move |this, _: &ClickEvent, window, cx| this.perform(action, record.clone(), window, cx)))));
                        }
                    }
                }
            }
            _ => {}
        }
        bar.child(div().w(px(6.)))
            .child(tool("find", "search").on_click(cx.listener(|this, _: &ClickEvent, window, cx| this.open_find(window, cx))))
            .child(tool("reload", "reload").on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.reload(cx))))
            .child(tool("account-menu", "account").on_click(cx.listener(|this, _: &ClickEvent, _, cx| {
                this.menu = if this.menu == Some(Menu::Account) { None } else { Some(Menu::Account) };
                cx.notify();
            })))
            .into_any_element()
    }

    fn menu_item(id: impl Into<gpui::ElementId>, label: impl Into<SharedString>, danger: bool) -> gpui::Stateful<gpui::Div> {
        let t = theme();
        div()
            .id(id)
            .px(px(10.))
            .h(px(24.))
            .flex()
            .items_center()
            .rounded(px(4.))
            .cursor_pointer()
            .text_color(rgb(if danger { t.danger } else { t.fg }))
            .hover(move |s| s.bg(rgb(t.accent)).text_color(rgb(t.on_accent)))
            .child(label.into())
    }

    fn render_menu(&self, cx: &mut Context<Self>) -> Option<AnyElement> {
        let menu = self.menu?;
        let t = theme();
        let mut panel = div()
            .id("menu")
            .absolute()
            .top(px(46.))
            .right(px(if menu == Menu::Account { 10. } else { 80. }))
            .min_w(px(220.))
            .p_1()
            .rounded(px(8.))
            .bg(rgb(if t.dark { 0x2c2c2e } else { 0xffffff }))
            .border_1()
            .border_color(rgb(t.border))
            .shadow_lg()
            .flex()
            .flex_col();
        match menu {
            Menu::Account => {
                panel = panel
                    .child(div().px(px(10.)).pt_1().font_weight(FontWeight::SEMIBOLD).child(str_at(&self.access, "user.displayName").unwrap_or_default()))
                    .child(div().px(px(10.)).pb_1().text_size(px(12.)).text_color(rgb(t.muted)).child(str_at(&self.access, "user.email").unwrap_or_default()))
                    .child(div().my_1().child(ui::separator()))
                    .child(Self::menu_item("m-settings", "Account Settings…", false).on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.go_key("account", cx))))
                    .child(Self::menu_item("m-bug", "Report a Bug…", false).on_click(cx.listener(|this, _: &ClickEvent, window, cx| this.open_form(&crate::forms::BUG_REPORT, json!({}), window, cx))));
                if self.has_section("imports") {
                    panel = panel.child(Self::menu_item("m-import", "Import CSV…", false).on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.go_key("imports", cx))));
                }
                panel = panel
                    .child(Self::menu_item("m-guide", "Nidus User Guide", false).on_click(cx.listener(|this, _: &ClickEvent, _, cx| {
                        this.menu = None;
                        cx.open_url("https://nidus.sh/doc");
                        cx.notify();
                    })))
                    .child(div().my_1().child(ui::separator()))
                    .child(Self::menu_item("m-signout", if self.demo { "Leave Demo" } else { "Sign Out" }, false).on_click(cx.listener(|_, _: &ClickEvent, _, cx| cx.emit(ShellEvent::SignedOut { message: None }))));
            }
            Menu::More => {
                let value = self.record.value.clone()?;
                for (index, action) in self.visible_actions(self.record_actions(), &value).into_iter().filter(|a| a.danger).enumerate() {
                    let record = value.clone();
                    panel = panel.child(Self::menu_item(("m-more", index), action.label, true).on_click(cx.listener(move |this, _: &ClickEvent, window, cx| this.perform(action, record.clone(), window, cx))));
                }
            }
        }
        Some(
            div()
                .absolute()
                .top_0()
                .left_0()
                .size_full()
                .child(div().id("menu-dismiss").absolute().top_0().left_0().size_full().on_click(cx.listener(|this, _: &ClickEvent, _, cx| {
                    this.menu = None;
                    cx.notify();
                })))
                .child(panel)
                .into_any_element(),
        )
    }

    /// A Mac alert: icon, bold title, message, buttons.
    fn alert_panel(title: String, message: String, buttons: AnyElement) -> AnyElement {
        let t = theme();
        div()
            .w(px(300.))
            .p_5()
            .rounded(px(12.))
            .bg(rgb(if t.dark { 0x2c2c2e } else { 0xf6f6f6 }))
            .border_1()
            .border_color(rgb(t.border))
            .shadow_2xl()
            .flex()
            .flex_col()
            .items_center()
            .gap_2()
            .child(nest_mark(52.))
            .child(div().mt_1().font_weight(FontWeight::BOLD).text_center().child(title))
            .child(div().text_size(px(12.)).text_center().child(message))
            .child(div().mt_2().w_full().child(buttons))
            .into_any_element()
    }

    fn render_overlay(&self, cx: &mut Context<Self>) -> Option<AnyElement> {
        let t = theme();
        let (content, top): (AnyElement, bool) = match self.overlay.as_ref()? {
            Overlay::Form(form) => (form.clone().into_any_element(), true),
            Overlay::Confirm { message, .. } => (
                Self::alert_panel(
                    "Are you sure?".into(),
                    message.clone(),
                    div()
                        .flex()
                        .gap_2()
                        .child(ui::large(button("confirm-no", "Cancel", Kind::Secondary)).on_click(cx.listener(|this, _: &ClickEvent, _, cx| {
                            this.overlay = None;
                            cx.notify();
                        })))
                        .child(ui::large(button("confirm-yes", "Continue", Kind::Danger)).on_click(cx.listener(|this, _: &ClickEvent, _, cx| {
                            if let Some(Overlay::Confirm { kind, path, args, .. }) = this.overlay.take() {
                                this.call(kind, path, args, cx);
                            }
                        })))
                        .into_any_element(),
                ),
                false,
            ),
            Overlay::Alert { title, message } => (
                Self::alert_panel(
                    title.clone(),
                    message.clone(),
                    ui::large(button("alert-ok", "OK", Kind::Primary))
                        .on_click(cx.listener(|this, _: &ClickEvent, _, cx| {
                            this.overlay = None;
                            cx.notify();
                        }))
                        .into_any_element(),
                ),
                false,
            ),
            Overlay::Find => {
                let mut panel = div().w(px(560.)).p_3().rounded(px(12.)).bg(rgb(t.bg)).border_1().border_color(rgb(t.border)).shadow_2xl().flex().flex_col().gap_2().child(self.find.clone());
                match &self.find_results {
                    None if self.find.read(cx).text().trim().chars().count() >= 2 => panel = panel.child(div().px_1().child(ui::caption("Press Return to search."))),
                    None => panel = panel.child(div().px_1().child(ui::caption("Find an asset, stock item, location or person."))),
                    Some(hits) if hits.is_empty() => panel = panel.child(div().px_1().child(ui::muted("No matches."))),
                    Some(hits) => {
                        for (index, (title, detail, section, id)) in hits.iter().cloned().enumerate() {
                            panel = panel.child(
                                div()
                                    .id(("find", index))
                                    .flex()
                                    .items_center()
                                    .gap_2()
                                    .px_2()
                                    .h(px(30.))
                                    .rounded(px(6.))
                                    .cursor_pointer()
                                    .hover(move |s| s.bg(rgb(t.raised)))
                                    .child(icon(SECTIONS[section].key, 16., t.highlight))
                                    .child(div().flex_1().truncate().child(title))
                                    .child(ui::caption(detail))
                                    .on_click(cx.listener(move |this, _: &ClickEvent, window, cx| {
                                        this.overlay = None;
                                        window.focus(&this.focus);
                                        this.open_record(section, id.clone(), None, cx);
                                    })),
                            );
                        }
                    }
                }
                (panel.into_any_element(), true)
            }
        };
        let dismissable = matches!(self.overlay, Some(Overlay::Find));
        let layer = div().id("overlay").absolute().top_0().left_0().size_full().flex().justify_center().bg(alpha(0x000000, if t.dark { 0.45 } else { 0.22 }));
        let layer = if top { layer.items_start().pt(px(60.)) } else { layer.items_center() };
        Some(
            layer
                .when(dismissable, |d| {
                    d.on_click(cx.listener(|this, _: &ClickEvent, _, cx| {
                        this.overlay = None;
                        cx.notify();
                    }))
                })
                .child(div().id("overlay-panel").on_click(|_, _, cx| cx.stop_propagation()).child(content))
                .into_any_element(),
        )
    }
}

/// The Nidus nest mark on its dark tile (apps/web/public/favicon.svg).
pub fn nest_mark(size: f32) -> impl IntoElement {
    div()
        .relative()
        .flex_none()
        .w(px(size))
        .h(px(size))
        .rounded(px(size * 7. / 32.))
        .bg(rgb(0x18181b))
        .child(gpui::svg().path("nest/top.svg").absolute().top_0().left_0().w(px(size)).h(px(size)).text_color(rgb(0xf59e0b)))
        .child(gpui::svg().path("nest/bottom.svg").absolute().top_0().left_0().w(px(size)).h(px(size)).text_color(rgb(0xfafafa)))
}

impl Render for Shell {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme();
        let section = &SECTIONS[self.section];
        let in_record = matches!(self.route, Route::Record { .. });
        let content = match (&section.page, in_record) {
            (Page::List(spec), true) => self.render_record(spec, cx),
            (Page::List(spec), false) => self.render_list(spec, cx),
            (Page::Object(parts), _) => self.render_object(parts, cx),
            (Page::Dashboard, _) => self.render_dashboard(cx),
            (Page::Inbox, _) => self.render_inbox(cx),
            (Page::Scan, _) => self.render_scan(cx),
            (Page::Reports, _) => self.render_reports(cx),
            (Page::Account, _) => self.render_account(cx),
            (Page::Imports, _) => self.render_imports(cx),
            (Page::Branding, _) => self.render_branding(cx),
        };
        let main = div().flex().flex_col().flex_1().min_w(px(0.)).h_full().bg(rgb(t.bg)).child(self.render_toolbar(cx)).child(div().flex_1().min_h(px(0.)).overflow_hidden().child(content));
        let mut root = div()
            .id("shell")
            .track_focus(&self.focus)
            .on_action(cx.listener(|this, _: &Reload, _, cx| this.reload(cx)))
            .on_action(cx.listener(|this, _: &Find, window, cx| this.open_find(window, cx)))
            .on_action(cx.listener(|this, _: &NewRecord, window, cx| this.new_record(window, cx)))
            .on_action(cx.listener(|this, _: &Back, _, cx| this.go_back(cx)))
            .on_action(cx.listener(|this, _: &Dismiss, window, cx| {
                if this.menu.take().is_some() || this.overlay.take().is_some() {
                    window.focus(&this.focus);
                    cx.notify();
                }
            }))
            .on_action(cx.listener(|this, _: &Go1, _, cx| this.go_key(GO_KEYS[0], cx)))
            .on_action(cx.listener(|this, _: &Go2, _, cx| this.go_key(GO_KEYS[1], cx)))
            .on_action(cx.listener(|this, _: &Go3, _, cx| this.go_key(GO_KEYS[2], cx)))
            .on_action(cx.listener(|this, _: &Go4, _, cx| this.go_key(GO_KEYS[3], cx)))
            .on_action(cx.listener(|this, _: &Go5, _, cx| this.go_key(GO_KEYS[4], cx)))
            .on_action(cx.listener(|this, _: &Go6, _, cx| this.go_key(GO_KEYS[5], cx)))
            .on_action(cx.listener(|this, _: &Go7, _, cx| this.go_key(GO_KEYS[6], cx)))
            .on_action(cx.listener(|this, _: &Go8, _, cx| this.go_key(GO_KEYS[7], cx)))
            .on_action(cx.listener(|this, _: &Go9, _, cx| this.go_key(GO_KEYS[8], cx)))
            .relative()
            .flex()
            .size_full()
            .bg(rgb(t.bg))
            .text_color(rgb(t.fg))
            .child(self.render_sidebar(cx))
            .child(main);
        if let Some(menu) = self.render_menu(cx) {
            root = root.child(menu);
        }
        if let Some(overlay) = self.render_overlay(cx) {
            root = root.child(overlay);
        }
        root
    }
}
