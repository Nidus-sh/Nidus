import SwiftUI

@main
struct NidusApp: App {
    @UIApplicationDelegateAdaptor(NidusAppDelegate.self) private var appDelegate
    @State private var store = SessionStore()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environment(store)
                // App Store renewals and purchases finished elsewhere (#100).
                .task { AppStorePurchases.shared.start() }
        }
    }
}
