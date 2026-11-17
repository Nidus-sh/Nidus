import AppIntents

/// Start a GPS trip from Siri, Spotlight, the Action button or a Shortcut (#96).
nonisolated struct StartTripIntent: AppIntent {
    static let title: LocalizedStringResource = "Start a GPS trip"
    static let description = IntentDescription("Starts tracking a drive in Nidus Mileage.")
    static let supportedModes: IntentModes = .foreground(.immediate)

    init() {}

    func perform() async throws -> some IntentResult & ProvidesDialog {
        .result(dialog: IntentDialog(stringLiteral: await TripShortcut.start()))
    }
}

@MainActor
private enum TripShortcut {
    /// Starts a trip and says what happened.
    static func start() async -> String {
        let tracker = TripTracker.shared
        // Opened from cold: give the saved sign-in a moment to load the company's modules.
        for _ in 0..<24 where !tracker.mileageAvailable {
            try? await Task.sleep(for: .milliseconds(250))
        }
        guard tracker.mileageAvailable else { return "Sign in to Nidus, with Mileage turned on, to track trips." }
        guard !tracker.isRunning else { return "A trip is already being tracked." }
        tracker.start(unit: tracker.defaultUnit)
        return "Tracking your trip. Pause, add stops and end it from the Lock Screen."
    }
}

struct NidusShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: StartTripIntent(),
            phrases: ["Start a trip in \(.applicationName)", "Track a drive in \(.applicationName)"],
            shortTitle: "Start GPS trip",
            systemImageName: "car"
        )
        AppShortcut(
            intent: AddTripStopIntent(),
            phrases: ["Add a stop in \(.applicationName)"],
            shortTitle: "Add trip stop",
            systemImageName: "mappin.and.ellipse"
        )
        AppShortcut(
            intent: EndTripIntent(),
            phrases: ["End my trip in \(.applicationName)"],
            shortTitle: "End GPS trip",
            systemImageName: "flag.checkered"
        )
    }
}
