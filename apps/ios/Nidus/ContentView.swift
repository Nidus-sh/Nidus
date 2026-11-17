import SwiftUI

struct ContentView: View {
    @Environment(SessionStore.self) private var store
    @State private var linkWhileSignedIn: String?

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
        // A company created in the app is confirmed from its emailed link (#100, Universal Link).
        .onOpenURL { url in
            guard let token = SessionStore.signupToken(in: url) else { return }
            if store.phase == .signedIn {
                linkWhileSignedIn = token
            } else {
                store.pendingSignupToken = token
            }
        }
        .onChange(of: store.phase) { _, phase in
            // The link arrived while a saved session was still restoring.
            if phase == .signedIn, let token = store.pendingSignupToken {
                store.pendingSignupToken = nil
                linkWhileSignedIn = token
            }
        }
        .alert(
            "Open your new company?",
            isPresented: Binding(get: { linkWhileSignedIn != nil }, set: { if !$0 { linkWhileSignedIn = nil } })
        ) {
            Button("Sign out and continue") {
                let token = linkWhileSignedIn
                linkWhileSignedIn = nil
                Task {
                    if store.isDemo { await store.exitDemo() } else { await store.signOut() }
                    store.pendingSignupToken = token
                }
            }
            Button("Cancel", role: .cancel) { linkWhileSignedIn = nil }
        } message: {
            Text("You're signed in to \(store.access?.company?.brandName ?? "another company"). Sign out to finish setting up the company you created.")
        }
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
