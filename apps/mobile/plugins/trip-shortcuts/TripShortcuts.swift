import AppIntents
import Foundation

// Siri, Spotlight, the Action button and Shortcuts can start, add a stop to and end a
// GPS trip (#96). Each intent opens the app on a `nidus://shortcut/…` link; the JS trip
// tracker does the work (`src/lib/trip-shortcuts.ts`). Added to the app target by
// `plugins/trip-shortcuts`.

private func shortcutLink(_ action: String) -> OpenURLIntent {
    OpenURLIntent(URL(string: "nidus://shortcut/trip-\(action)")!)
}

struct StartTripIntent: AppIntent {
    static let title: LocalizedStringResource = "Start a GPS trip"
    static let description = IntentDescription("Starts tracking a drive in Nidus Mileage.")

    func perform() async throws -> some IntentResult & OpensIntent {
        .result(opensIntent: shortcutLink("start"))
    }
}

struct AddTripStopIntent: AppIntent {
    static let title: LocalizedStringResource = "Add a trip stop"
    static let description = IntentDescription("Adds where you are now as a stop on the GPS trip being tracked.")

    func perform() async throws -> some IntentResult & OpensIntent {
        .result(opensIntent: shortcutLink("stop"))
    }
}

struct EndTripIntent: AppIntent {
    static let title: LocalizedStringResource = "End GPS trip"
    static let description = IntentDescription("Ends the GPS trip being tracked and opens it to save.")

    func perform() async throws -> some IntentResult & OpensIntent {
        .result(opensIntent: shortcutLink("end"))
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
