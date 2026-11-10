import SwiftUI

struct ContentView: View {
    @Environment(SessionStore.self) private var store

    var body: some View {
        Group {
            switch store.phase {
            case .restoring:
                ProgressView("Signing in…")
            case .signedOut:
                SignInView()
            case .signedIn:
                if store.access?.status == .passwordChangeRequired {
                    ChangePasswordView()
                } else {
                    MainTabView()
                }
            }
        }
        .tint(store.theme.tint)
        .environment(\.brand, store.theme)
        .animation(.default, value: store.phase)
        .task { await store.restore() }
    }
}

#Preview {
    ContentView()
        .environment(SessionStore())
}
