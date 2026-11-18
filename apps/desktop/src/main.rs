//! Nidus for Windows and Linux: a native GPUI client for the Nidus API.

mod api;
mod app;
mod backend;
mod session;

use gpui::{App, AppContext, Application, Bounds, TitlebarOptions, WindowBounds, WindowOptions, px, size};

fn main() {
    Application::new().run(|cx: &mut App| {
        let bounds = Bounds::centered(None, size(px(1120.), px(760.)), cx);
        cx.open_window(
            WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(bounds)),
                titlebar: Some(TitlebarOptions {
                    title: Some("Nidus for IT".into()),
                    ..Default::default()
                }),
                ..Default::default()
            },
            |window, cx| cx.new(|cx| app::NidusApp::new(window, cx)),
        )
        .expect("open the Nidus window");
        cx.activate(true);
    });
}
