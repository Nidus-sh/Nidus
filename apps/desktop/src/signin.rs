//! Sign-in: pick Production or Development, enter the company, then sign in
//! with Microsoft (in the default browser) or email and password (with the
//! two-step code when the account has one). The public demo needs neither.

use std::time::Instant;

use gpui::{div, prelude::*, px, rgb, AsyncApp, ClickEvent, Context, Entity, EventEmitter, FocusHandle, Focusable, FontWeight, Window};

use crate::backend::{self, AppError, CompanyPreview, Env, PasswordOutcome, Session, SignInOptions};
use crate::input::{Submitted, TextInput};
use crate::session::{self, Pkce, Prefs};
use crate::ui::{self, alpha, button, disabled, icon, theme, Kind};

pub enum SignInEvent {
    SignedIn { session: Session, demo: bool },
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Step {
    Company,
    Methods,
    Code,
    Microsoft,
}

pub struct SignInView {
    focus: FocusHandle,
    env: Env,
    step: Step,
    company: Entity<TextInput>,
    email: Entity<TextInput>,
    password: Entity<TextInput>,
    code: Entity<TextInput>,
    link: Entity<TextInput>,
    slug: String,
    options: SignInOptions,
    preview: Option<CompanyPreview>,
    pending: Option<(Pkce, Instant)>,
    busy: bool,
    error: Option<String>,
    notice: Option<String>,
}

impl EventEmitter<SignInEvent> for SignInView {}

impl Focusable for SignInView {
    fn focus_handle(&self, _: &gpui::App) -> FocusHandle {
        self.focus.clone()
    }
}

impl SignInView {
    pub fn new(notice: Option<String>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let prefs = session::load_prefs();
        let company = cx.new(|cx| TextInput::new(cx, "acme").with_text(prefs.company.clone()));
        let email = cx.new(|cx| TextInput::new(cx, "you@company.com").with_text(prefs.email.clone()));
        let password = cx.new(|cx| TextInput::new(cx, "Password").masked());
        let code = cx.new(|cx| TextInput::new(cx, "6-digit code or a recovery code"));
        let link = cx.new(|cx| TextInput::new(cx, "nidus://sso?code=…"));
        cx.subscribe(&company, |this, _, _: &Submitted, cx| this.continue_company(cx)).detach();
        cx.subscribe(&email, |this, _, _: &Submitted, cx| this.sign_in_password(cx)).detach();
        cx.subscribe(&password, |this, _, _: &Submitted, cx| this.sign_in_password(cx)).detach();
        cx.subscribe(&code, |this, _, _: &Submitted, cx| this.sign_in_password(cx)).detach();
        cx.subscribe(&link, |this, link, _: &Submitted, cx| {
            let url = link.read(cx).text();
            this.handle_url(&url, cx);
        })
        .detach();
        window.focus(&company.focus_handle(cx));
        Self {
            focus: cx.focus_handle(),
            env: prefs.env,
            step: Step::Company,
            company,
            email,
            password,
            code,
            link,
            slug: String::new(),
            options: SignInOptions::default(),
            preview: None,
            pending: None,
            busy: false,
            error: None,
            notice,
        }
    }

    fn save_prefs(&self, cx: &Context<Self>) {
        let collapsed = session::load_prefs().collapsed;
        session::save_prefs(&Prefs { env: self.env, company: self.slug.clone(), email: self.email.read(cx).text().trim().to_string(), collapsed });
    }

    fn set_env(&mut self, env: Env, cx: &mut Context<Self>) {
        if self.busy || self.env == env {
            return;
        }
        self.env = env;
        self.step = Step::Company;
        self.error = None;
        self.pending = None;
        let mut prefs = session::load_prefs();
        prefs.env = env;
        session::save_prefs(&prefs);
        cx.notify();
    }

    fn continue_company(&mut self, cx: &mut Context<Self>) {
        if self.busy {
            return;
        }
        let slug = backend::normalize_company(&self.company.read(cx).text());
        if slug.is_empty() {
            self.error = Some("Enter your company's Nidus address, like acme or acme.nidus.sh.".into());
            cx.notify();
            return;
        }
        let env = self.env;
        self.busy = true;
        self.error = None;
        cx.notify();
        cx.spawn(async move |this, cx: &mut AsyncApp| {
            let lookup = slug.clone();
            let result = cx
                .background_executor()
                .spawn(async move {
                    let options = backend::sign_in_options(env, &lookup)?;
                    let preview = if options.found { backend::company_preview(env, &lookup) } else { None };
                    Ok::<_, AppError>((options, preview))
                })
                .await;
            let _ = this.update(cx, |this, cx| {
                this.busy = false;
                match result {
                    Ok((options, _)) if !options.found => {
                        this.error = Some(format!("No company “{slug}” on {}. Check the address.", env.label()));
                    }
                    Ok((options, preview)) => {
                        this.slug = slug;
                        this.options = options;
                        this.preview = preview;
                        this.step = Step::Methods;
                        this.save_prefs(cx);
                    }
                    Err(error) => this.error = Some(error.message),
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn sign_in_password(&mut self, cx: &mut Context<Self>) {
        if self.busy || !(self.step == Step::Methods || self.step == Step::Code) {
            return;
        }
        let email = self.email.read(cx).text().trim().to_string();
        let password = self.password.read(cx).text();
        let code = (self.step == Step::Code).then(|| self.code.read(cx).text());
        if email.is_empty() || password.is_empty() {
            self.error = Some("Enter your email and password.".into());
            cx.notify();
            return;
        }
        if code.as_deref().is_some_and(|c| c.trim().is_empty()) {
            self.error = Some("Enter the code from your authenticator app.".into());
            cx.notify();
            return;
        }
        let (env, slug) = (self.env, self.slug.clone());
        self.busy = true;
        self.error = None;
        self.save_prefs(cx);
        cx.notify();
        cx.spawn(async move |this, cx: &mut AsyncApp| {
            let result = cx
                .background_executor()
                .spawn(async move { backend::sign_in_password(env, &slug, &email, &password, code.as_deref()) })
                .await;
            let _ = this.update(cx, |this, cx| {
                this.busy = false;
                match result {
                    Ok(PasswordOutcome::NeedsCode) => {
                        if this.step == Step::Code {
                            this.error = Some("That code did not work. Try the newest one.".into());
                        }
                        this.step = Step::Code;
                    }
                    Ok(PasswordOutcome::SignedIn(session)) => {
                        this.password.update(cx, |p, cx| p.set_text("", cx));
                        this.code.update(cx, |c, cx| c.set_text("", cx));
                        cx.emit(SignInEvent::SignedIn { session, demo: false });
                    }
                    Err(error) => this.error = Some(error.message),
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn start_microsoft(&mut self, cx: &mut Context<Self>) {
        let pkce = Pkce::new();
        let url = backend::microsoft_start_url(self.env, &self.slug, &pkce.challenge);
        self.pending = Some((pkce, Instant::now()));
        self.step = Step::Microsoft;
        self.error = None;
        cx.open_url(&url);
        cx.notify();
    }

    /// A `nidus://sso?…` link from the browser (or pasted).
    pub fn handle_url(&mut self, url: &str, cx: &mut Context<Self>) {
        let Some(params) = crate::deeplink::sso_params(url.trim()) else {
            if self.step == Step::Microsoft {
                self.error = Some("That is not a Nidus sign-in link.".into());
                cx.notify();
            }
            return;
        };
        let value = |name: &str| params.iter().find(|(k, _)| k == name).map(|(_, v)| v.clone());
        let Some((pkce, started)) = self.pending.take() else {
            self.error = Some("That sign-in link is from an earlier attempt. Choose Sign in with Microsoft again.".into());
            cx.notify();
            return;
        };
        if started.elapsed().as_secs() > 10 * 60 {
            self.step = Step::Methods;
            self.error = Some("That sign-in took too long. Try again.".into());
            cx.notify();
            return;
        }
        if let Some(failure) = value("error") {
            self.step = Step::Methods;
            self.error = Some(backend::microsoft_error_message(&failure));
            cx.notify();
            return;
        }
        let Some(code) = value("code") else {
            self.step = Step::Methods;
            self.error = Some("Microsoft sign-in did not complete. Try again.".into());
            cx.notify();
            return;
        };
        let (env, slug) = (self.env, self.slug.clone());
        self.busy = true;
        cx.notify();
        cx.spawn(async move |this, cx: &mut AsyncApp| {
            let result = cx
                .background_executor()
                .spawn(async move { backend::exchange_microsoft_code(env, &slug, &code, &pkce.verifier) })
                .await;
            let _ = this.update(cx, |this, cx| {
                this.busy = false;
                match result {
                    Ok(session) => cx.emit(SignInEvent::SignedIn { session, demo: false }),
                    Err(error) => {
                        this.step = Step::Methods;
                        this.error = Some(error.message);
                    }
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn open_demo(&mut self, cx: &mut Context<Self>) {
        if self.busy {
            return;
        }
        let env = self.env;
        self.busy = true;
        self.error = None;
        cx.notify();
        cx.spawn(async move |this, cx: &mut AsyncApp| {
            let result = cx.background_executor().spawn(async move { backend::sign_in_demo(env) }).await;
            let _ = this.update(cx, |this, cx| {
                this.busy = false;
                match result {
                    Ok(session) => cx.emit(SignInEvent::SignedIn { session, demo: true }),
                    Err(error) => this.error = Some(error.message),
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn back(&mut self, cx: &mut Context<Self>) {
        self.step = match self.step {
            Step::Code | Step::Microsoft => Step::Methods,
            _ => Step::Company,
        };
        self.pending = None;
        self.error = None;
        cx.notify();
    }

    /// The Mac's segmented `Picker("Backend")`.
    fn render_env_picker(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme();
        let mut row = div().flex().p(px(2.)).gap(px(2.)).rounded(px(7.)).bg(rgb(t.raised));
        for env in Env::ALL {
            let active = env == self.env;
            row = row.child(
                div()
                    .id(env.key())
                    .flex_1()
                    .flex()
                    .justify_center()
                    .py(px(3.))
                    .rounded(px(5.))
                    .cursor_pointer()
                    .when(active, |d| d.bg(rgb(t.control)).shadow_xs())
                    .child(env.label())
                    .on_click(cx.listener(move |this, _: &ClickEvent, _, cx| this.set_env(env, cx))),
            );
        }
        let mut column = div().flex().flex_col().gap_1().child(row);
        if self.env == Env::Development {
            column = column.child(ui::caption(format!("Development data ({}). Not your company's real records.", self.env.deployment())));
        }
        column
    }

    fn hero(&self) -> impl IntoElement {
        let feature = |name: &str, text: &'static str| div().flex().items_center().gap_2().text_color(alpha(0xffffff, 0.9)).child(icon(name, 18., 0xffffff)).child(text);
        div()
            .flex()
            .flex_col()
            .flex_1()
            .h_full()
            .justify_end()
            .p(px(48.))
            .gap(px(18.))
            .bg(gpui::linear_gradient(
                135.,
                gpui::linear_color_stop(rgb(ui::NIDUS_PRIMARY), 0.),
                gpui::linear_color_stop(rgb(0x0d1f1c), 1.),
            ))
            .child(crate::shell::nest_mark(72.))
            .child(div().text_size(px(44.)).font_weight(FontWeight::BOLD).text_color(rgb(0xffffff)).child("Nidus"))
            .child(div().text_size(px(17.)).text_color(alpha(0xffffff, 0.85)).child("IT asset and inventory management.").child("Built by IT, for IT."))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap_2p5()
                    .pt_2()
                    .child(feature("assets", "Assets, stock, licenses and contracts"))
                    .child(feature("people", "People, custody and signed receipts"))
                    .child(feature("reports", "Reports, budgets and exports")),
            )
    }

    fn field(label: &'static str, input: &Entity<TextInput>) -> impl IntoElement {
        div().flex().flex_col().gap_1p5().child(div().text_size(px(12.)).font_weight(FontWeight::MEDIUM).child(label)).child(input.clone())
    }
}

impl Render for SignInView {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme();
        let brand = self.preview.as_ref().map(|p| p.brand_name.clone().filter(|b| !b.is_empty()).unwrap_or_else(|| p.name.clone()));
        let title = match (&self.step, brand) {
            (Step::Company, _) | (_, None) => "Sign in".to_string(),
            (_, Some(name)) => format!("Sign in to {name}"),
        };
        let mut form = div().flex().flex_col().gap(px(18.)).child(div().text_size(px(22.)).font_weight(FontWeight::SEMIBOLD).child(title));

        if let Some(notice) = &self.notice {
            form = form.child(ui::muted(notice.clone()));
        }

        let other_company = |cx: &mut Context<Self>| button("other-company", "Use a different company", Kind::Ghost).on_click(cx.listener(|this, _: &ClickEvent, _, cx| {
            this.step = Step::Company;
            this.pending = None;
            this.error = None;
            cx.notify();
        }));

        match self.step {
            Step::Company => {
                form = form
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .gap_1p5()
                            .child(div().text_size(px(12.)).font_weight(FontWeight::MEDIUM).child("Company"))
                            .child(div().flex().items_center().gap_1().child(div().flex_1().child(self.company.clone())).child(ui::muted(".nidus.sh"))),
                    )
                    .child(ui::large(disabled(button("continue", if self.busy { "Checking…" } else { "Continue" }, Kind::Primary), self.busy)).on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.continue_company(cx))));
            }
            Step::Methods | Step::Code => {
                if self.options.microsoft_enabled && self.step == Step::Methods {
                    form = form
                        .child(ui::muted("Sign in with your Microsoft work account in your default browser."))
                        .child(ui::large(disabled(button("microsoft", "Sign In with Microsoft", Kind::Primary), self.busy)).on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.start_microsoft(cx))));
                }
                if self.options.password_enabled {
                    let mut fields = div().flex().flex_col().gap_2p5();
                    if self.options.microsoft_enabled && self.step == Step::Methods {
                        fields = fields.child(ui::caption("Or use your Nidus password"));
                    }
                    fields = fields.child(Self::field("Email", &self.email)).child(Self::field("Password", &self.password));
                    if self.step == Step::Code {
                        fields = fields.child(Self::field("Verification code", &self.code)).child(ui::caption("Enter the code from your verification app, or a recovery code."));
                    }
                    form = form.child(fields);
                    let label = match (self.busy, self.step) {
                        (true, _) => "Signing In…",
                        (false, Step::Code) => "Verify",
                        _ => "Sign In",
                    };
                    let kind = if self.options.microsoft_enabled && self.step == Step::Methods { Kind::Secondary } else { Kind::Primary };
                    form = form.child(ui::large(disabled(button("password", label, kind), self.busy)).on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.sign_in_password(cx))));
                } else if !self.options.microsoft_enabled {
                    form = form.child(ui::muted("This company has no sign-in method turned on. Ask your Nidus admin."));
                }
                form = form.child(div().flex().child(other_company(cx)));
            }
            Step::Microsoft => {
                form = form
                    .child(div().flex().items_start().gap_2().child(icon("reload", 16., t.muted)).child(ui::muted("Finish signing in with Microsoft in your browser. Nidus opens again when you're done.")))
                    .child(ui::large(button("reopen", "Open the Browser Again", Kind::Primary)).on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.start_microsoft(cx))))
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .gap_1p5()
                            .child(ui::caption("If the browser shows a nidus:// link instead of opening Nidus, paste it here:"))
                            .child(div().flex().gap_2().child(div().flex_1().child(self.link.clone())).child(button("use-link", "Use Link", Kind::Secondary).on_click(cx.listener(|this, _: &ClickEvent, _, cx| {
                                let url = this.link.read(cx).text();
                                this.handle_url(&url, cx);
                            })))),
                    )
                    .child(div().flex().child(button("cancel", "Cancel", Kind::Ghost).on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.back(cx)))));
            }
        }

        if let Some(error) = &self.error {
            form = form.child(ui::error_text(error.clone()));
        }

        form = form
            .child(div().py_1p5().child(ui::separator()))
            .child(
                div()
                    .flex()
                    .items_center()
                    .justify_between()
                    .child(disabled(button("demo", "Try the Demo", Kind::Secondary), self.busy).on_click(cx.listener(|this, _: &ClickEvent, _, cx| this.open_demo(cx))))
                    .child(button("create", "Create a Company…", Kind::Secondary).on_click(cx.listener(|_, _: &ClickEvent, _, cx| cx.open_url("https://nidus.sh/start")))),
            )
            .child(self.render_env_picker(cx));

        div()
            .track_focus(&self.focus)
            .flex()
            .size_full()
            .child(self.hero())
            .child(div().w(px(500.)).flex_none().h_full().bg(rgb(t.bg)).flex().flex_col().justify_center().p(px(40.)).child(form))
    }
}
