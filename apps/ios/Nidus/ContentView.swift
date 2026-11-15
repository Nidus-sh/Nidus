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
            if store.phase == .signedIn { await PushRegistration.start(store) }
        }
    }
}

#Preview {
    ContentView()
        .environment(SessionStore())
}
