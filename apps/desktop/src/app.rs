//! The root view: restores a saved session, shows company sign-in, then the
//! shell (sidebar plus content). Phase 1 ships Assets; other sections are placeholders.

use gpui::{
    AsyncApp, ClickEvent, Context, Div, FocusHandle, FontWeight, KeyDownEvent, Window, div,
    prelude::*, px, rgb,
};
use serde_json::json;

use crate::api::{AssetSummary, Page};
use crate::backend::{self, AppError, Session};
use crate::session;

const BG: u32 = 0x111318;
const PANEL: u32 = 0x1a1d24;
const BORDER: u32 = 0x2a2f3a;
const FG: u32 = 0xe7e9ee;
const MUTED: u32 = 0x8b93a1;
const ACCENT: u32 = 0x3b82f6;
const DANGER: u32 = 0xf87171;

/// Sidebar sections. The flag marks sections built in this release.
const NAV: &[(&str, bool)] = &[
    ("Dashboard", false),
    ("Assets", true),
    ("Inventory", false),
    ("Invoices", false),
    ("People", false),
    ("Projects", false),
    ("Alerts", false),
];

#[derive(Clone, Copy, PartialEq, Eq)]
enum Stage {
    Restoring,
    SignIn,
    Ready,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Field {
    Company,
    Email,
    Password,
}

impl Field {
    fn next(self, backwards: bool) -> Self {
        match (self, backwards) {
            (Field::Company, false) => Field::Email,
            (Field::Email, false) => Field::Password,
            (Field::Password, false) => Field::Company,
            (Field::Company, true) => Field::Password,
            (Field::Email, true) => Field::Company,
            (Field::Password, true) => Field::Email,
        }
    }
}

pub struct NidusApp {
    focus: FocusHandle,
    stage: Stage,
    session: Option<Session>,
    jwt: Option<String>,
    company: String,
    email: String,
    password: String,
    field: Field,
    busy: bool,
    error: Option<String>,
    section: usize,
    assets: Vec<AssetSummary>,
    assets_loading: bool,
    assets_error: Option<String>,
}

impl NidusApp {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let focus = cx.focus_handle();
        window.focus(&focus);
        let mut app = Self {
            focus,
            stage: Stage::SignIn,
            session: None,
            jwt: None,
            company: String::new(),
            email: String::new(),
            password: String::new(),
            field: Field::Company,
            busy: false,
            error: None,
            section: 1,
            assets: Vec::new(),
            assets_loading: false,
            assets_error: None,
        };
        app.restore(cx);
        app
    }

    /// Reuses the saved session if the server still accepts it.
    fn restore(&mut self, cx: &mut Context<Self>) {
        let Some(saved) = session::load() else { return };
        self.stage = Stage::Restoring;
        cx.spawn(async move |this, cx: &mut AsyncApp| {
            let result = cx
                .background_executor()
                .spawn(async move { backend::convex_token(&saved).map(|jwt| (saved, jwt)) })
                .await;
            let _ = this.update(cx, |this, cx| {
                match result {
                    Ok((session, jwt)) => {
                        this.session = Some(session);
                        this.jwt = Some(jwt);
                        this.stage = Stage::Ready;
                        this.load_assets(cx);
                    }
                    Err(error) => {
                        if !error.is_unauthorized() {
                            this.error = Some(error.message);
                        }
                        session::clear();
                        this.stage = Stage::SignIn;
                    }
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn sign_in(&mut self, cx: &mut Context<Self>) {
        if self.busy {
            return;
        }
        let company = self.company.trim().to_lowercase();
        let email = self.email.trim().to_string();
        let password = self.password.clone();
        if company.is_empty() || email.is_empty() || password.is_empty() {
            self.error = Some("Enter your company, email and password.".into());
            cx.notify();
            return;
        }
        self.busy = true;
        self.error = None;
        cx.notify();
        cx.spawn(async move |this, cx: &mut AsyncApp| {
            let result = cx
                .background_executor()
                .spawn(async move {
                    let session = backend::sign_in_password(&company, &email, &password)?;
                    let jwt = backend::convex_token(&session)?;
                    Ok::<_, AppError>((session, jwt))
                })
                .await;
            let _ = this.update(cx, |this, cx| {
                this.busy = false;
                match result {
                    Ok((session, jwt)) => {
                        session::save(&session);
                        this.session = Some(session);
                        this.jwt = Some(jwt);
                        this.password.clear();
                        this.stage = Stage::Ready;
                        this.load_assets(cx);
                    }
                    Err(error) => this.error = Some(error.message),
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn sign_out(&mut self, cx: &mut Context<Self>) {
        if let Some(session) = self.session.take() {
            session::clear();
            cx.background_executor()
                .spawn(async move { backend::sign_out(&session) })
                .detach();
        }
        self.jwt = None;
        self.assets.clear();
        self.assets_error = None;
        self.stage = Stage::SignIn;
        cx.notify();
    }

    fn load_assets(&mut self, cx: &mut Context<Self>) {
        let (Some(session), Some(jwt)) = (self.session.clone(), self.jwt.clone()) else {
            return;
        };
        self.assets_loading = true;
        self.assets_error = None;
        cx.spawn(async move |this, cx: &mut AsyncApp| {
            let result = cx
                .background_executor()
                .spawn(async move {
                    let args = json!({
                        "paginationOpts": { "numItems": 100, "cursor": null },
                        "query": null,
                        "includeArchived": false,
                        "status": null,
                    });
                    backend::query_authed::<Page<AssetSummary>>(&session, &jwt, "assets:listPage", args)
                })
                .await;
            let _ = this.update(cx, |this, cx| {
                this.assets_loading = false;
                match result {
                    Ok((page, jwt)) => {
                        this.jwt = Some(jwt);
                        this.assets = page.page;
                    }
                    Err(error) => this.assets_error = Some(error.message),
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn active_text(&mut self) -> &mut String {
        match self.field {
            Field::Company => &mut self.company,
            Field::Email => &mut self.email,
            Field::Password => &mut self.password,
        }
    }

    fn on_key(&mut self, event: &KeyDownEvent, _window: &mut Window, cx: &mut Context<Self>) {
        if self.stage != Stage::SignIn || self.busy {
            return;
        }
        let modifiers = event.keystroke.modifiers;
        match event.keystroke.key.as_str() {
            "tab" => self.field = self.field.next(modifiers.shift),
            "enter" => self.sign_in(cx),
            "backspace" => {
                self.active_text().pop();
            }
            "escape" => self.error = None,
            _ => {
                if !(modifiers.control || modifiers.platform) {
                    if let Some(text) = event.keystroke.key_char.clone() {
                        self.active_text().push_str(&text);
                    }
                }
            }
        }
        cx.notify();
    }

    fn render_sign_in(&self, cx: &mut Context<Self>) -> Div {
        let password_mask = "•".repeat(self.password.chars().count());
        let field = |label: &'static str, id: &'static str, value: String, shown: bool, active: bool| {
            let text = if value.is_empty() { String::new() } else { value };
            div()
                .flex()
                .flex_col()
                .gap_1()
                .child(div().text_sm().text_color(rgb(MUTED)).child(label))
                .child(
                    div()
                        .id(id)
                        .px_3()
                        .py_2()
                        .rounded_md()
                        .border_1()
                        .border_color(if active { rgb(ACCENT) } else { rgb(BORDER) })
                        .bg(rgb(BG))
                        .min_h(px(36.))
                        .child(if shown { text } else { String::new() }),
                )
        };
        let company = self.company.clone();
        let email = self.email.clone();
        let mut card = div()
            .flex()
            .flex_col()
            .gap_4()
            .w(px(380.))
            .p_6()
            .rounded_lg()
            .bg(rgb(PANEL))
            .border_1()
            .border_color(rgb(BORDER))
            .child(div().text_xl().font_weight(FontWeight::BOLD).child("Sign in to Nidus"))
            .child(field("Company", "company", company, true, self.field == Field::Company))
            .child(field("Email", "email", email, true, self.field == Field::Email))
            .child(field("Password", "password", password_mask, true, self.field == Field::Password));
        if let Some(error) = &self.error {
            card = card.child(div().text_sm().text_color(rgb(DANGER)).child(error.clone()));
        }
        card = card.child(
            div()
                .id("sign-in")
                .px_4()
                .py_2()
                .rounded_md()
                .bg(rgb(ACCENT))
                .text_color(rgb(0xffffff))
                .cursor_pointer()
                .child(if self.busy { "Signing in…" } else { "Sign in" })
                .on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.sign_in(cx))),
        );
        card = card.child(
            div()
                .text_xs()
                .text_color(rgb(MUTED))
                .child("Tab moves between fields. Microsoft sign-in and two-step verification come in a later release."),
        );
        div()
            .flex()
            .size_full()
            .items_center()
            .justify_center()
            .child(card)
    }

    fn render_shell(&self, cx: &mut Context<Self>) -> Div {
        let company = self
            .session
            .as_ref()
            .map(|session| session.company.clone())
            .unwrap_or_default();
        let mut sidebar = div()
            .flex()
            .flex_col()
            .gap_1()
            .w(px(220.))
            .h_full()
            .p_3()
            .bg(rgb(PANEL))
            .border_r_1()
            .border_color(rgb(BORDER))
            .child(div().text_lg().font_weight(FontWeight::BOLD).child("Nidus for IT"))
            .child(div().text_sm().text_color(rgb(MUTED)).mb_3().child(company));
        for (index, (label, built)) in NAV.iter().enumerate() {
            let active = index == self.section;
            sidebar = sidebar.child(
                div()
                    .id(("nav", index))
                    .px_3()
                    .py_2()
                    .rounded_md()
                    .cursor_pointer()
                    .bg(if active { rgb(BORDER) } else { rgb(PANEL) })
                    .text_color(if *built { rgb(FG) } else { rgb(MUTED) })
                    .child(*label)
                    .on_click(cx.listener(move |this, _: &ClickEvent, _, cx| {
                        this.section = index;
                        cx.notify();
                    })),
            );
        }
        sidebar = sidebar.child(div().flex_1()).child(
            div()
                .id("sign-out")
                .px_3()
                .py_2()
                .rounded_md()
                .cursor_pointer()
                .text_color(rgb(MUTED))
                .child("Sign out")
                .on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.sign_out(cx))),
        );

        let (title, built) = NAV[self.section];
        let content = if built && title == "Assets" {
            self.render_assets(cx)
        } else {
            div()
                .flex()
                .flex_col()
                .gap_2()
                .child(div().text_xl().font_weight(FontWeight::BOLD).child(title))
                .child(
                    div()
                        .text_color(rgb(MUTED))
                        .child("This section is coming in a later release. Use the web app for now."),
                )
        };
        div()
            .flex()
            .size_full()
            .child(sidebar)
            .child(div().flex_1().h_full().p_6().child(content))
    }

    fn render_assets(&self, _cx: &mut Context<Self>) -> Div {
        let status = if self.assets_loading {
            "Loading assets…".to_string()
        } else if let Some(error) = &self.assets_error {
            error.clone()
        } else {
            format!("{} assets", self.assets.len())
        };
        let header = div()
            .flex()
            .gap_3()
            .py_2()
            .text_sm()
            .text_color(rgb(MUTED))
            .child(div().w(px(120.)).child("Tag"))
            .child(div().flex_1().child("Name"))
            .child(div().w(px(150.)).child("Status"))
            .child(div().w(px(160.)).child("Location"))
            .child(div().w(px(180.)).child("Assignee"));
        let mut rows = div().flex().flex_col().id("asset-rows").flex_1().overflow_y_scroll();
        for asset in &self.assets {
            let name = match (&asset.make, &asset.model) {
                (Some(make), Some(model)) => format!("{} {} · {}", make, model, asset.name),
                _ => asset.name.clone(),
            };
            rows = rows.child(
                div()
                    .flex()
                    .gap_3()
                    .py_2()
                    .border_b_1()
                    .border_color(rgb(BORDER))
                    .child(div().w(px(120.)).truncate().child(asset.asset_tag.clone()))
                    .child(div().flex_1().truncate().child(name))
                    .child(div().w(px(150.)).truncate().text_color(rgb(MUTED)).child(asset.status_label.clone()))
                    .child(
                        div()
                            .w(px(160.))
                            .truncate()
                            .text_color(rgb(MUTED))
                            .child(asset.location_name.clone().unwrap_or_default()),
                    )
                    .child(
                        div()
                            .w(px(180.))
                            .truncate()
                            .text_color(rgb(MUTED))
                            .child(asset.assignee_name.clone().unwrap_or_default()),
                    ),
            );
        }
        div()
            .flex()
            .flex_col()
            .size_full()
            .gap_3()
            .child(div().text_xl().font_weight(FontWeight::BOLD).child("Assets"))
            .child(div().text_sm().text_color(rgb(MUTED)).child(status))
            .child(header)
            .child(rows)
    }
}

impl Render for NidusApp {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let body = match self.stage {
            Stage::Restoring => div()
                .flex()
                .size_full()
                .items_center()
                .justify_center()
                .text_color(rgb(MUTED))
                .child("Opening Nidus…"),
            Stage::SignIn => self.render_sign_in(cx),
            Stage::Ready => self.render_shell(cx),
        };
        div()
            .id("root")
            .track_focus(&self.focus)
            .on_key_down(cx.listener(Self::on_key))
            .size_full()
            .bg(rgb(BG))
            .text_color(rgb(FG))
            .child(body)
    }
}
