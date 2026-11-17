import ActivityKit
import AppIntents
import Foundation

// Shared by the app and the widget extension: the GPS trip Live Activity's
// data and the intents behind its Pause, Add stop and End buttons. The
// buttons' intents run in the app's process, where `TripControl.handler`
// reaches the trip tracker; the extension only needs them to draw the buttons.

nonisolated struct TripActivityAttributes: ActivityAttributes {
    nonisolated struct ContentState: Codable, Hashable {
        /// Distance so far, in `unit`.
        var distance: Double
        var unit: String
        /// The trip's start moved later by the time spent paused, so a timer from it shows driving time.
        var timerStart: Date
        /// Set while paused: the timer stops here.
        var pausedAt: Date?
        var stops: Int
        /// Name of the last stop added, if any.
        var lastStop: String?
        /// The trip ended and waits to be saved in the app.
        var ended = false
    }

    var startedAt: Date
}

nonisolated enum TripAction: Sendable {
    case pause, resume, addStop, end
}

/// Where the Live Activity's buttons land. The app sets `handler` at launch.
@MainActor
enum TripControl {
    static var handler: ((TripAction) async -> Void)?

    static func handle(_ action: TripAction) async {
        if let handler {
            await handler(action)
        } else {
            // Nothing is tracking (the extension, or an activity left from before): clear it.
            for activity in Activity<TripActivityAttributes>.activities {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
        }
    }
}

nonisolated struct PauseTripIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Pause trip"
    static let supportedModes: IntentModes = .background
    init() {}
    func perform() async throws -> some IntentResult {
        await TripControl.handle(.pause)
        return .result()
    }
}

nonisolated struct ResumeTripIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Resume trip"
    static let supportedModes: IntentModes = .background
    init() {}
    func perform() async throws -> some IntentResult {
        await TripControl.handle(.resume)
        return .result()
    }
}

nonisolated struct AddTripStopIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Add stop"
    static let supportedModes: IntentModes = .background
    init() {}
    func perform() async throws -> some IntentResult {
        await TripControl.handle(.addStop)
        return .result()
    }
}

nonisolated struct EndTripIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "End trip"
    static let supportedModes: IntentModes = .background
    init() {}
    func perform() async throws -> some IntentResult {
        await TripControl.handle(.end)
        return .result()
    }
}
