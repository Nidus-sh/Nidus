import SwiftUI

struct ContentView: View {
    @Environment(SessionStore.self) private var store

    var body: some View {
        Group {
            switch store.phase {
            case .restoring:
                SplashView()
                    .transition(.opacity)
            case .signedOut:
                SignInView()
            case .signedIn:
                if store.access?.status == .passwordChangeRequired {
                    ChangePasswordView()
                } else {
                    AppShell()
                }
            }
        }
        .tint(store.theme.tint)
        .environment(\.brand, store.theme)
        .animation(.default, value: store.phase)
        .task { await store.restore() }
        .task(id: store.phase) {
            // Push alerts (APNs): ask once, after the person is signed in.
            if store.phase == .signedIn, !store.isDemo { await PushRegistration.start(store) }
        }
        // The demo ends when the app closes: its token is never saved, and closing the
        // last window (Mac, iPad) or quitting ends the server session too.
        .onReceive(NotificationCenter.default.publisher(for: UIScene.didDisconnectNotification)) { note in
            let others = UIApplication.shared.connectedScenes.filter { $0 !== note.object as AnyObject }
            if store.isDemo, others.isEmpty { Task { await store.exitDemo() } }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.willTerminateNotification)) { _ in
            if store.isDemo { Task { await store.exitDemo() } }
        }
    }
}

#Preview {
    ContentView()
        .environment(SessionStore())
}
