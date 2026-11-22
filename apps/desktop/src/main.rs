//! Nidus for Windows and Linux: a native GPUI client for the Nidus API.

// A GUI app on Windows: no console window opens next to it.
#![cfg_attr(windows, windows_subsystem = "windows")]

mod app;
mod backend;
mod deeplink;
mod form_view;
mod forms;
mod icons;
mod input;
mod model;
mod record;
mod sections;
mod session;
mod shell;
mod signin;
mod ui;

use gpui::{actions, px, size, App, AppContext, Application, Bounds, KeyBinding, TitlebarOptions, WindowBounds, WindowOptions};

actions!(nidus, [Quit, FocusNext, FocusPrev]);

fn main() {
    // The browser opened `nidus://sso?…`: hand it to the running window and stop.
    let link = deeplink::url_from_args();
    if let Some(url) = &link {
        if deeplink::forward_to_running(url) {
            return;
        }
    }
    deeplink::register_scheme();
    let (sender, receiver) = async_channel::unbounded::<String>();
    deeplink::listen(sender.clone());
    if let Some(url) = link {
        let _ = sender.send_blocking(url);
    }

    let application = Application::new().with_assets(icons::Assets);
    // macOS hands links to the app directly (development builds only).
    let mac_links = sender.clone();
    application.on_open_urls(move |urls| {
        for url in urls {
            let _ = mac_links.send_blocking(url);
        }
    });
    application.run(move |cx: &mut App| {
        input::bind_keys(cx);
        shell::bind_keys(cx);
        cx.bind_keys([
            KeyBinding::new("secondary-q", Quit, None),
            KeyBinding::new("tab", FocusNext, None),
            KeyBinding::new("shift-tab", FocusPrev, None),
        ]);
        cx.on_action(|_: &Quit, cx| cx.quit());

        let bounds = Bounds::centered(None, size(px(1240.), px(820.)), cx);
        let window = cx
            .open_window(
                WindowOptions {
                    window_bounds: Some(WindowBounds::Windowed(bounds)),
                    window_min_size: Some(size(px(900.), px(600.))),
                    titlebar: Some(TitlebarOptions { title: Some("Nidus for IT".into()), ..Default::default() }),
                    app_id: Some("sh.nidus.desktop".into()),
                    ..Default::default()
                },
                |window, cx| cx.new(|cx| app::NidusApp::new(window, cx)),
            )
            .expect("open the Nidus window");

        cx.spawn(async move |cx| {
            while let Ok(url) = receiver.recv().await {
                let _ = window.update(cx, |root, window, cx| {
                    window.activate_window();
                    root.handle_url(url, cx);
                });
            }
        })
        .detach();
        cx.on_window_closed(|cx| {
            if cx.windows().is_empty() {
                cx.quit();
            }
        })
        .detach();
        cx.activate(true);
    });
}
