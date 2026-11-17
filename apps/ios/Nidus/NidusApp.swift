import SwiftUI

@main
struct NidusApp: App {
    @UIApplicationDelegateAdaptor(NidusAppDelegate.self) private var appDelegate
    @State private var store = SessionStore()

    init() {
        // GPS trips (#96): the Live Activity's buttons reach the tracker, and a
        // trip the system stopped the app during carries on.
        TripControl.handler = { action in await TripTracker.shared.perform(action) }
        TripTracker.shared.restore()
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environment(store)
                // App Store renewals and purchases finished elsewhere (#100).
                .task { AppStorePurchases.shared.start() }
        }
    }
}
