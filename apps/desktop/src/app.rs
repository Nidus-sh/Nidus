//! The root view: restores the saved session for the chosen deployment, shows
//! sign-in, loads the person's access (`authz:getMyAccess`, refreshing role
//! sync once like the web access gate), then shows the shell.

use gpui::{div, prelude::*, rgb, Context, Entity, Window};
use serde_json::{json, Value};

use crate::backend::{self, AppError, Client, Session};
use crate::model::str_at;
use crate::session;
use crate::shell::{Shell, ShellEvent};
use crate::signin::{SignInEvent, SignInView};
use crate::ui::{self, theme};

enum Stage {
    Loading(String),
    SignIn(Entity<SignInView>),
    Ready(Entity<Shell>),
}

pub struct NidusApp {
    stage: Stage,
    /// A `nidus://` link that arrived before the sign-in view existed.
    early_link: Option<String>,
}

struct Access {
    access: Value,
    features: Option<Vec<String>>,
}

/// `authz:getMyAccess`; a first sign-in is "pending" until role sync runs, so refresh once.
fn load_access(client: &Client) -> backend::Result<Access> {
    let mut access = client.query("authz:getMyAccess", json!({}))?;
    let status = |a: &Value| str_at(a, "status").unwrap_or_default();
    if status(&access) == "signedOut" {
        return Err(AppError { status: Some(401), ..AppError::new("Your session ended. Sign in again.") });
    }
    let mut refresh_message = None;
    if matches!(status(&access).as_str(), "pending" | "denied") {
        if let Ok(result) = client.call("action", "entra:refreshMyAccess", json!({})) {
            refresh_message = str_at(&result, "message");
        }
        access = client.query("authz:getMyAccess", json!({}))?;
    }
    if status(&access) != "allowed" {
        let message = refresh_message.unwrap_or_else(|| match status(&access).as_str() {
            "pending" => "Your account is waiting for a role. Ask your Nidus admin to give you access.".into(),
            "denied" => "Your account has no Nidus role. Ask your Nidus admin for access.".into(),
            other => format!("You cannot use this company ({other})."),
        });
        return Err(AppError::new(message));
    }
    let features = client
        .query("companyModules:mine", json!({}))
        .ok()
        .and_then(|m| m.get("features").and_then(Value::as_array).map(|f| f.iter().filter_map(Value::as_str).map(str::to_owned).collect()));
    Ok(Access { access, features })
}

impl NidusApp {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        // Follow the system's light or dark appearance, like the Mac app.
        ui::set_dark(is_dark(window.appearance()));
        cx.observe_window_appearance(window, |_, window, _| {
            ui::set_dark(is_dark(window.appearance()));
            window.refresh();
        })
        .detach();
        let mut app = Self { stage: Stage::Loading("Opening Nidus…".into()), early_link: None };
        let prefs = session::load_prefs();
        // Debug builds only: `NIDUS_AUTODEMO=1` opens the dev demo at launch (for screenshots).
        if cfg!(debug_assertions) && std::env::var("NIDUS_AUTODEMO").is_ok() {
            if let Ok(session) = backend::sign_in_demo(backend::Env::Development) {
                app.open_session(session, true, false, window, cx);
                return app;
            }
        }
        match session::load(prefs.env) {
            Some(saved) => app.open_session(saved, false, true, window, cx),
            None => app.show_sign_in(None, window, cx),
        }
        app
    }

    /// A `nidus://` link from the browser.
    pub fn handle_url(&mut self, url: String, cx: &mut Context<Self>) {
        match &self.stage {
            Stage::SignIn(view) => view.update(cx, |view, cx| view.handle_url(&url, cx)),
            _ => self.early_link = Some(url),
        }
    }

    fn show_sign_in(&mut self, notice: Option<String>, window: &mut Window, cx: &mut Context<Self>) {
        ui::set_brand(None, None);
        let view = cx.new(|cx| SignInView::new(notice, window, cx));
        cx.subscribe_in(&view, window, |this, _, event: &SignInEvent, window, cx| match event {
            SignInEvent::SignedIn { session, demo } => this.open_session(session.clone(), *demo, false, window, cx),
        })
        .detach();
        if let Some(url) = self.early_link.take() {
            view.update(cx, |view, cx| view.handle_url(&url, cx));
        }
        self.stage = Stage::SignIn(view);
        cx.notify();
    }

    fn open_session(&mut self, session: Session, demo: bool, restoring: bool, _window: &mut Window, cx: &mut Context<Self>) {
        self.stage = Stage::Loading(if restoring { "Opening Nidus…".into() } else { "Signing in…".into() });
        cx.notify();
        let client = Client::new(session.clone());
        cx.spawn_in(_window, async move |this, cx| {
            let job = client.clone();
            let result = cx
                .background_executor()
                .spawn(async move {
                    if restoring {
                        job.verify()?;
                    }
                    load_access(&job)
                })
                .await;
            let _ = this.update_in(cx, |this, window, cx| match result {
                Ok(access) => {
                    // The demo is shared by every visitor: nothing of it is saved.
                    let mut notice = None;
                    if !demo && !restoring && !session::save(&session) {
                        notice = Some("This computer's credential store refused the session, so you will sign in again next time.");
                    }
                    let shell = cx.new(|cx| Shell::new(client.clone(), demo, access.access, access.features, window, cx));
                    cx.subscribe_in(&shell, window, move |this, _, event: &ShellEvent, window, cx| match event {
                        ShellEvent::SignedOut { message } => this.sign_out(message.clone(), demo, window, cx),
                        ShellEvent::SessionChanged(session) => {
                            if !demo {
                                session::save(session);
                            }
                        }
                    })
                    .detach();
                    if let Some(notice) = notice {
                        shell.update(cx, |shell, cx| shell.show_toast(notice, true, cx));
                    }
                    this.stage = Stage::Ready(shell);
                    cx.notify();
                }
                Err(error) => {
                    if error.is_unauthorized() {
                        session::clear(client.env());
                    }
                    let message = if restoring && !error.is_unauthorized() && error.status.is_none() {
                        // Offline at launch: keep the saved session and let the person retry.
                        format!("{} The saved sign-in was kept.", error.message)
                    } else {
                        error.message.clone()
                    };
                    if !restoring && !error.is_unauthorized() {
                        // Signed in but not allowed: do not keep the session.
                        let session = client.session.clone();
                        std::thread::spawn(move || backend::sign_out(&session));
                        session::clear(client.env());
                    }
                    this.show_sign_in(Some(message), window, cx);
                }
            });
        })
        .detach();
    }

    fn sign_out(&mut self, message: Option<String>, _demo: bool, window: &mut Window, cx: &mut Context<Self>) {
        if let Stage::Ready(shell) = &self.stage {
            let session = shell.read(cx).session();
            session::clear(session.env);
            if message.is_none() {
                cx.background_executor().spawn(async move { backend::sign_out(&session) }).detach();
            }
        }
        self.show_sign_in(message, window, cx);
    }
}

fn is_dark(appearance: gpui::WindowAppearance) -> bool {
    matches!(appearance, gpui::WindowAppearance::Dark | gpui::WindowAppearance::VibrantDark)
}

impl Render for NidusApp {
    fn render(&mut self, _window: &mut Window, _cx: &mut Context<Self>) -> impl IntoElement {
        let t = theme();
        let body = match &self.stage {
            Stage::Loading(text) => div().flex().size_full().items_center().justify_center().child(ui::muted(text.clone())).into_any_element(),
            Stage::SignIn(view) => view.clone().into_any_element(),
            Stage::Ready(shell) => shell.clone().into_any_element(),
        };
        div()
            .id("root")
            .on_action(|_: &crate::FocusNext, window, _| window.focus_next())
            .on_action(|_: &crate::FocusPrev, window, _| window.focus_prev())
            .size_full()
            .font_family(ui::system_font())
            .text_size(gpui::px(13.))
            .bg(rgb(t.bg))
            .text_color(rgb(t.fg))
            .child(body)
    }
}
