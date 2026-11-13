import CoreLocation
import MapKit
import Observation
import SwiftUI

/// GPS trip tracking (#96): Start counts the distance driven from Core
/// Location until Stop. It keeps counting with the screen locked or the app in
/// the background (a background activity session and the `location`
/// background mode), using only When In Use permission. Nothing is sent while
/// tracking: the route stays on the device and only the distance and the
/// start and end places go into the trip form.
@Observable
final class TripTracker {
    enum Phase: Equatable {
        case idle
        case starting
        case tracking
        case stopped
        case denied
        case unavailable(String)
    }

    private(set) var phase: Phase = .idle
    /// Distance counted so far, in meters.
    private(set) var meters: Double = 0
    private(set) var startedAt: Date?
    private(set) var endedAt: Date?
    /// True when the person allowed only approximate location: distances would be wrong.
    private(set) var approximate = false
    private(set) var firstLocation: CLLocation?
    private(set) var lastLocation: CLLocation?

    private var task: Task<Void, Never>?
    private var service: CLServiceSession?
    private var background: CLBackgroundActivitySession?
    /// Last point a distance was counted from.
    private var anchor: CLLocation?

    var isRunning: Bool { phase == .starting || phase == .tracking }

    func distance(in unit: String) -> Double {
        unit == "km" ? meters / 1000 : meters / 1609.344
    }

    func start() {
        guard !isRunning else { return }
        reset()
        phase = .starting
        startedAt = Date()
        service = CLServiceSession(authorization: .whenInUse)
        background = CLBackgroundActivitySession()
        UIApplication.shared.isIdleTimerDisabled = true
        task = Task { [weak self] in
            do {
                for try await update in CLLocationUpdate.liveUpdates(.automotiveNavigation) {
                    guard let self, !Task.isCancelled else { return }
                    if update.authorizationDenied || update.authorizationDeniedGlobally {
                        self.phase = .denied
                        self.end()
                        return
                    }
                    self.approximate = update.accuracyLimited
                    if let location = update.location { self.add(location) }
                }
            } catch {
                self?.phase = .unavailable(error.localizedDescription)
                self?.end()
            }
        }
    }

    func stop() {
        guard isRunning else { return }
        phase = .stopped
        endedAt = Date()
        end()
    }

    func reset() {
        end()
        phase = .idle
        meters = 0
        startedAt = nil
        endedAt = nil
        approximate = false
        firstLocation = nil
        lastLocation = nil
        anchor = nil
    }

    /// Adds the move since the last counted point. Fixes worse than 65 m are
    /// skipped, and moves shorter than the fix's own error wait until they add
    /// up, so standing still does not count.
    private func add(_ location: CLLocation) {
        guard location.horizontalAccuracy >= 0, location.horizontalAccuracy <= 65 else { return }
        if phase == .starting { phase = .tracking }
        if firstLocation == nil { firstLocation = location }
        lastLocation = location
        guard let anchor else {
            self.anchor = location
            return
        }
        let step = location.distance(from: anchor)
        let elapsed = location.timestamp.timeIntervalSince(anchor.timestamp)
        // Over 90 m/s is a bad fix, not driving.
        if elapsed > 0, step / elapsed > 90 { return }
        guard step >= max(10, location.horizontalAccuracy / 2) else { return }
        meters += step
        self.anchor = location
    }

    private func end() {
        task?.cancel()
        task = nil
        background?.invalidate()
        background = nil
        service?.invalidate()
        service = nil
        UIApplication.shared.isIdleTimerDisabled = false
    }

    /// One good fix of where the phone is now, or nil when location is off or
    /// no fix comes within `timeout`.
    static func currentLocation(timeout: Duration = .seconds(15)) async -> CLLocation? {
        let session = CLServiceSession(authorization: .whenInUse)
        defer { session.invalidate() }
        return await withTaskGroup(of: CLLocation?.self) { group in
            group.addTask {
                do {
                    for try await update in CLLocationUpdate.liveUpdates() {
                        if update.authorizationDenied || update.authorizationDeniedGlobally { return nil }
                        if let location = update.location, location.horizontalAccuracy >= 0, location.horizontalAccuracy <= 100 {
                            return location
                        }
                    }
                } catch {}
                return nil
            }
            group.addTask {
                try? await Task.sleep(for: timeout)
                return nil
            }
            let first = await group.next() ?? nil
            group.cancelAll()
            return first
        }
    }

    /// A short name for where a location is ("1 Infinite Loop, Cupertino"), or nil.
    static func placeName(_ location: CLLocation) async -> String? {
        guard let request = MKReverseGeocodingRequest(location: location),
              let item = try? await request.mapItems.first
        else { return nil }
        return item.address?.shortAddress ?? item.name
    }
}

/// The GPS section of the trip form: start, live distance, stop.
struct TripTrackerSection: View {
    let tracker: TripTracker
    let unit: String

    var body: some View {
        Section {
            switch tracker.phase {
            case .idle:
                Button { tracker.start() } label: { Label("Start tracking", systemImage: "location.circle") }
            case .starting, .tracking:
                TimelineView(.periodic(from: .now, by: 1)) { context in
                    VStack(alignment: .leading, spacing: 4) {
                        Text(distanceText)
                            .font(.title2.monospacedDigit().weight(.semibold))
                        Text(tracker.phase == .starting ? "Finding your location…" : "Tracking for \(elapsed(until: context.date))")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
                Button(role: .destructive) { tracker.stop() } label: { Label("Stop", systemImage: "stop.circle") }
            case .stopped:
                LabeledContent("Tracked", value: distanceText)
                if let end = tracker.endedAt { LabeledContent("Time", value: elapsed(until: end)) }
                Button { tracker.start() } label: { Label("Track again", systemImage: "arrow.clockwise") }
            case .denied:
                Label("Location is off for Nidus. Turn it on in Settings to track trips.", systemImage: "location.slash")
                    .foregroundStyle(.secondary)
                if let url = URL(string: UIApplication.openSettingsURLString) {
                    Link("Open Settings", destination: url)
                }
            case .unavailable(let message):
                Label("Location is not available: \(message)", systemImage: "location.slash")
                    .foregroundStyle(.secondary)
                Button { tracker.start() } label: { Label("Try again", systemImage: "arrow.clockwise") }
            }
            if tracker.approximate {
                Label("Precise location is off, so the distance is not reliable. Turn on Precise Location for Nidus in Settings.", systemImage: "exclamationmark.triangle")
                    .font(.caption)
                    .foregroundStyle(.orange)
            }
        } header: {
            Text("GPS")
        } footer: {
            Text("Counts the distance you drive until you tap Stop, also with the screen locked. Your route stays on this device; only the distance and the start and end places are saved with the trip.")
        }
    }

    private var distanceText: String {
        "\(tracker.distance(in: unit).formatted(.number.precision(.fractionLength(1)))) \(unit)"
    }

    private func elapsed(until end: Date) -> String {
        guard let start = tracker.startedAt else { return "" }
        return Duration.seconds(max(0, end.timeIntervalSince(start))).formatted(.time(pattern: .hourMinuteSecond))
    }
}
