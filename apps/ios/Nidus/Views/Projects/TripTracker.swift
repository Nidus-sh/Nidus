import ActivityKit
import CoreLocation
import MapKit
import Observation
import SwiftUI

/// GPS trip tracking (#96): Start counts the distance driven from Core
/// Location until End. One trip at a time, shared by the whole app
/// (`TripTracker.shared`), so it keeps going when the trip form closes, and
/// a Live Activity shows it on the Lock Screen and in the Dynamic Island
/// with Pause, Add stop and End. It keeps counting with the screen locked or
/// the app in the background (a background activity session and the
/// `location` background mode), using only When In Use permission.
///
/// Nothing is sent while tracking: the route stays on the device. The trip in
/// progress is kept in UserDefaults so it survives the app being stopped, and
/// only the distance and the start, stop and end places go into the trip form.
/// Each place is the company location within about 200 feet when the person
/// keeps Account → Trips → "Use company locations" on, else the address
/// where they were.
@Observable
final class TripTracker {
    static let shared = TripTracker()

    /// UserDefaults key of Account → Trips → Use company locations (on by default).
    static let useCompanyLocationsKey = "nidus.trips.useCompanyLocations"
    /// About 200 feet: a place this close to a company location is that location.
    static let nearbyRadius: CLLocationDistance = 61
    /// The trip form takes at most 10 stops.
    static let maxStops = 10

    enum Phase: Equatable, Codable {
        case idle
        case starting
        case tracking
        case paused
        case stopped
        case denied
        case unavailable(String)
    }

    /// A place on the tracked route: where it was and, once looked up, its name.
    struct Point: Identifiable, Codable, Equatable {
        var id = UUID()
        var latitude: Double
        var longitude: Double
        var at: Date
        var place: PlaceDraft?

        init(_ location: CLLocation) {
            latitude = location.coordinate.latitude
            longitude = location.coordinate.longitude
            at = location.timestamp
        }

        var location: CLLocation { CLLocation(latitude: latitude, longitude: longitude) }
    }

    private(set) var phase: Phase = .idle
    /// Distance counted so far, in meters.
    private(set) var meters: Double = 0
    private(set) var startedAt: Date?
    private(set) var endedAt: Date?
    private(set) var pausedAt: Date?
    /// Time spent paused before the current pause, in seconds.
    private(set) var pausedTotal: TimeInterval = 0
    /// True when the person allowed only approximate location: distances would be wrong.
    private(set) var approximate = false
    /// The unit the trip was started in (the Live Activity shows it).
    private(set) var unit = "mi"
    /// The project the trip was started from, for the trip form.
    private(set) var projectId: ConvexID?
    private(set) var origin: Point?
    private(set) var stops: [Point] = []
    private(set) var destination: Point?
    private(set) var lastLocation: CLLocation?
    /// Goes up when a place is added or named, so the trip form can copy it.
    private(set) var revision = 0

    /// A trip form is showing this trip, so the app does not open another one.
    var formOpen = false
    /// Set by the signed-in app: the company's locations, for naming places.
    var loadPlaces: (() async -> [TripPlace])?
    /// Set by the signed-in app: whether Mileage is on, and its distance unit.
    var mileageAvailable = false
    var defaultUnit = "mi"

    private var task: Task<Void, Never>?
    private var service: CLServiceSession?
    private var background: CLBackgroundActivitySession?
    /// Last point a distance was counted from.
    private var anchor: CLLocation?
    private var places: [TripPlace]?
    private var warming: Task<Void, Never>?
    private var activity: Activity<TripActivityAttributes>?
    private var shownDistance: Double = -1
    private var shownAt = Date.distantPast
    private var savedAt = Date.distantPast

    var isRunning: Bool { phase == .starting || phase == .tracking || phase == .paused }
    var isPaused: Bool { phase == .paused }
    var canAddStop: Bool { isRunning && stops.count < Self.maxStops }

    func distance(in unit: String) -> Double {
        unit == "km" ? meters / 1000 : meters / 1609.344
    }

    /// Driving time: from the start to now (or the end), less the time paused.
    func elapsed(at date: Date) -> TimeInterval {
        guard let startedAt else { return 0 }
        let end = endedAt ?? pausedAt ?? date
        return max(0, end.timeIntervalSince(startedAt) - pausedTotal)
    }

    // MARK: Controls

    func start(unit: String, projectId: ConvexID? = nil) {
        guard !isRunning else { return }
        reset()
        phase = .starting
        startedAt = Date()
        self.unit = unit
        self.projectId = projectId
        beginUpdates()
        startActivity()
        warmUpPlaces()
        save()
    }

    func pause() {
        guard phase == .starting || phase == .tracking else { return }
        pausedAt = Date()
        phase = .paused
        changed()
    }

    func resume() {
        guard phase == .paused, let pausedAt else { return }
        pausedTotal += Date().timeIntervalSince(pausedAt)
        self.pausedAt = nil
        // What was driven while paused does not count.
        anchor = nil
        phase = lastLocation == nil ? .starting : .tracking
        changed()
    }

    /// Adds a stop where the phone is now, then names it.
    func addStop() async {
        guard canAddStop else { return }
        var location = lastLocation
        if location == nil { location = await Self.currentLocation() }
        guard let location, canAddStop else { return }
        let point = Point(location)
        stops.append(point)
        revision += 1
        changed()
        let place = await resolvePlace(location)
        guard let index = stops.firstIndex(where: { $0.id == point.id }) else { return }
        stops[index].place = place
        revision += 1
        changed()
    }

    /// Ends the trip. The trip form then takes the distance and places.
    func stop() {
        guard isRunning else { return }
        // Ended while paused: the trip ended when the pause began.
        endedAt = pausedAt ?? Date()
        pausedAt = nil
        phase = .stopped
        end()
        if let last = lastLocation {
            let point = Point(last)
            destination = point
            revision += 1
            Task {
                let place = await resolvePlace(last)
                guard destination?.id == point.id else { return }
                destination?.place = place
                revision += 1
                save()
            }
        }
        finishActivity()
        save()
    }

    /// Forgets the trip (saved or discarded).
    func reset() {
        end()
        warming?.cancel()
        warming = nil
        endAllActivities()
        phase = .idle
        meters = 0
        startedAt = nil
        endedAt = nil
        pausedAt = nil
        pausedTotal = 0
        approximate = false
        projectId = nil
        origin = nil
        stops = []
        destination = nil
        lastLocation = nil
        anchor = nil
        places = nil
        revision += 1
        UserDefaults.standard.removeObject(forKey: Self.snapshotKey)
    }

    /// A Live Activity button.
    func perform(_ action: TripAction) async {
        switch action {
        case .pause: pause()
        case .resume: resume()
        case .addStop: await addStop()
        case .end:
            if isRunning { stop() } else { endAllActivities() }
        }
    }

    // MARK: Location

    private func beginUpdates() {
        service = CLServiceSession(authorization: .whenInUse)
        background = CLBackgroundActivitySession()
        task = Task { [weak self] in
            do {
                for try await update in CLLocationUpdate.liveUpdates(.automotiveNavigation) {
                    guard let self, !Task.isCancelled else { return }
                    if update.authorizationDenied || update.authorizationDeniedGlobally {
                        self.fail(.denied)
                        return
                    }
                    self.approximate = update.accuracyLimited
                    if let location = update.location { self.add(location) }
                }
            } catch {
                self?.fail(.unavailable(error.localizedDescription))
            }
        }
    }

    private func fail(_ phase: Phase) {
        self.phase = phase
        end()
        endAllActivities()
        UserDefaults.standard.removeObject(forKey: Self.snapshotKey)
    }

    /// Adds the move since the last counted point. Fixes worse than 65 m are
    /// skipped, and moves shorter than the fix's own error wait until they add
    /// up, so standing still does not count. While paused, only where the
    /// phone is gets kept (for Add stop).
    private func add(_ location: CLLocation) {
        guard location.horizontalAccuracy >= 0, location.horizontalAccuracy <= 65 else { return }
        lastLocation = location
        if origin == nil {
            let point = Point(location)
            origin = point
            revision += 1
            Task {
                let place = await resolvePlace(location)
                guard origin?.id == point.id else { return }
                origin?.place = place
                revision += 1
                save()
            }
        }
        guard phase != .paused else { return }
        if phase == .starting { phase = .tracking; changed() }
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
        updateActivity()
        if Date().timeIntervalSince(savedAt) > 15 { save() }
    }

    private func end() {
        task?.cancel()
        task = nil
        background?.invalidate()
        background = nil
        service?.invalidate()
        service = nil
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

    // MARK: Places

    static var usesCompanyLocations: Bool {
        UserDefaults.standard.object(forKey: useCompanyLocationsKey) as? Bool ?? true
    }

    /// The company location within about 200 feet when that setting is on,
    /// else the address there, else the coordinates.
    func resolvePlace(_ location: CLLocation) async -> PlaceDraft {
        if Self.usesCompanyLocations, let place = await nearbyCompanyPlace(location) {
            return PlaceDraft(name: place.name, address: place.address, locationId: place.id)
        }
        if let name = await Self.placeName(location) { return .typed(name) }
        let c = location.coordinate
        return .typed("\(c.latitude.formatted(.number.precision(.fractionLength(5)))), \(c.longitude.formatted(.number.precision(.fractionLength(5))))")
    }

    /// The closest company location within `nearbyRadius`, from its address.
    func nearbyCompanyPlace(_ location: CLLocation) async -> TripPlace? {
        let places = await companyPlaces()
        var best: (place: TripPlace, meters: Double)?
        var lookups = 0
        for place in places {
            guard let address = place.address?.nilIfBlank else { continue }
            var spot = PlaceCoordinates.shared.cached(address)
            if spot == nil, lookups < 25 {
                lookups += 1
                spot = await PlaceCoordinates.shared.lookUp(address)
            }
            guard let spot else { continue }
            let meters = location.distance(from: spot)
            if meters <= Self.nearbyRadius, meters < best?.meters ?? .infinity { best = (place, meters) }
        }
        return best?.place
    }

    private func companyPlaces() async -> [TripPlace] {
        if let places { return places }
        guard let loadPlaces else { return [] }
        let loaded = await loadPlaces()
        places = loaded
        return loaded
    }

    /// Looks up the company locations' addresses while driving, so stops are named quickly.
    private func warmUpPlaces() {
        guard Self.usesCompanyLocations else { return }
        warming?.cancel()
        warming = Task { [weak self] in
            guard let self else { return }
            let addresses = await self.companyPlaces().compactMap { $0.address?.nilIfBlank }
            await PlaceCoordinates.shared.warm(addresses)
        }
    }

    // MARK: Live Activity

    private var activityState: TripActivityAttributes.ContentState {
        TripActivityAttributes.ContentState(
            distance: (distance(in: unit) * 10).rounded(.down) / 10,
            unit: unit,
            timerStart: (startedAt ?? Date()).addingTimeInterval(pausedTotal),
            pausedAt: phase == .stopped ? endedAt : pausedAt,
            stops: stops.count,
            lastStop: stops.last?.place?.name,
            ended: phase == .stopped
        )
    }

    private func startActivity() {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        endAllActivities()
        activity = try? Activity.request(
            attributes: TripActivityAttributes(startedAt: startedAt ?? Date()),
            content: ActivityContent(state: activityState, staleDate: nil)
        )
        shownDistance = activityState.distance
        shownAt = Date()
    }

    /// Shows the new distance when its tenth changes; `force` for anything else.
    private func updateActivity(force: Bool = false) {
        guard let activity else { return }
        let state = activityState
        guard force || state.distance != shownDistance || Date().timeIntervalSince(shownAt) > 120 else { return }
        shownDistance = state.distance
        shownAt = Date()
        Task { await activity.update(ActivityContent(state: state, staleDate: nil)) }
    }

    /// The ended trip stays on the Lock Screen for a while, as a reminder to save it.
    private func finishActivity() {
        guard let activity else { return }
        let state = activityState
        self.activity = nil
        Task { await activity.end(ActivityContent(state: state, staleDate: nil), dismissalPolicy: .after(Date().addingTimeInterval(30 * 60))) }
    }

    private func endAllActivities() {
        activity = nil
        for running in Activity<TripActivityAttributes>.activities {
            Task { await running.end(nil, dismissalPolicy: .immediate) }
        }
    }

    /// After a relaunch: the activity still on screen, or a new one.
    private func reattachActivity() {
        activity = Activity<TripActivityAttributes>.activities.first
        if activity == nil { startActivity() }
    }

    // MARK: Saved trip

    private static let snapshotKey = "nidus.trips.active"

    private struct Snapshot: Codable {
        var phase: Phase
        var meters: Double
        var startedAt: Date?
        var endedAt: Date?
        var pausedAt: Date?
        var pausedTotal: TimeInterval
        var unit: String
        var projectId: ConvexID?
        var origin: Point?
        var stops: [Point]
        var destination: Point?
        var last: Point?
    }

    /// After a change the Live Activity and the saved trip should show.
    private func changed() {
        updateActivity(force: true)
        save()
    }

    private func save() {
        guard isRunning || phase == .stopped else { return }
        savedAt = Date()
        let snapshot = Snapshot(
            phase: phase, meters: meters, startedAt: startedAt, endedAt: endedAt, pausedAt: pausedAt,
            pausedTotal: pausedTotal, unit: unit, projectId: projectId, origin: origin, stops: stops,
            destination: destination, last: lastLocation.map { Point($0) }
        )
        if let data = try? JSONEncoder().encode(snapshot) {
            UserDefaults.standard.set(data, forKey: Self.snapshotKey)
        }
    }

    /// At launch: picks up a trip the system stopped the app during, and keeps tracking it.
    func restore() {
        guard phase == .idle,
              let data = UserDefaults.standard.data(forKey: Self.snapshotKey),
              let snapshot = try? JSONDecoder().decode(Snapshot.self, from: data)
        else { return }
        meters = snapshot.meters
        startedAt = snapshot.startedAt
        endedAt = snapshot.endedAt
        pausedAt = snapshot.pausedAt
        pausedTotal = snapshot.pausedTotal
        unit = snapshot.unit
        projectId = snapshot.projectId
        origin = snapshot.origin
        stops = snapshot.stops
        destination = snapshot.destination
        if let last = snapshot.last {
            lastLocation = CLLocation(
                coordinate: CLLocationCoordinate2D(latitude: last.latitude, longitude: last.longitude),
                altitude: 0, horizontalAccuracy: 10, verticalAccuracy: -1, timestamp: last.at
            )
        }
        revision += 1
        switch snapshot.phase {
        case .starting, .tracking, .paused:
            phase = snapshot.phase == .paused ? .paused : (lastLocation == nil ? .starting : .tracking)
            // The drive since the app stopped counts as a straight line from the last point.
            anchor = phase == .tracking ? lastLocation : nil
            beginUpdates()
            reattachActivity()
            updateActivity(force: true)
        case .stopped:
            phase = .stopped
        default:
            UserDefaults.standard.removeObject(forKey: Self.snapshotKey)
        }
    }
}

/// Coordinates of company location addresses, looked up with Apple Maps and
/// kept on the device, to tell when a stop is at a company location.
final class PlaceCoordinates {
    static let shared = PlaceCoordinates()
    private let key = "nidus.trips.placeCoordinates"
    private var cache: [String: [Double]]
    /// Addresses Apple Maps could not find this run, so they are not asked again.
    private var missing: Set<String> = []

    private init() {
        cache = UserDefaults.standard.dictionary(forKey: key) as? [String: [Double]] ?? [:]
    }

    private func normalized(_ address: String) -> String {
        address.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    func cached(_ address: String) -> CLLocation? {
        guard let pair = cache[normalized(address)], pair.count == 2 else { return nil }
        return CLLocation(latitude: pair[0], longitude: pair[1])
    }

    func lookUp(_ address: String) async -> CLLocation? {
        if let cached = cached(address) { return cached }
        let key = normalized(address)
        guard !missing.contains(key),
              let request = MKGeocodingRequest(addressString: address),
              let item = try? await request.mapItems.first
        else {
            missing.insert(key)
            return nil
        }
        let location = item.location
        cache[key] = [location.coordinate.latitude, location.coordinate.longitude]
        UserDefaults.standard.set(cache, forKey: self.key)
        return location
    }

    func warm(_ addresses: [String]) async {
        for address in addresses where cached(address) == nil {
            if Task.isCancelled { return }
            _ = await lookUp(address)
        }
    }
}

/// The GPS section of the trip form: start, live distance, pause, stops, end.
struct TripTrackerSection: View {
    let tracker: TripTracker
    let unit: String
    var projectId: ConvexID?

    var body: some View {
        Section {
            switch tracker.phase {
            case .idle:
                Button { tracker.start(unit: unit, projectId: projectId) } label: { Label("Start tracking", systemImage: "location.circle") }
            case .starting, .tracking, .paused:
                ActiveTripSummary(tracker: tracker, unit: unit)
                TripControls(tracker: tracker)
            case .stopped:
                LabeledContent("Tracked", value: distanceText)
                if let end = tracker.endedAt { LabeledContent("Time", value: TripFormat.time(tracker.elapsed(at: end))) }
                Button { tracker.start(unit: unit, projectId: projectId) } label: { Label("Track again", systemImage: "arrow.clockwise") }
            case .denied:
                Label("Location is off for Nidus. Turn it on in Settings to track trips.", systemImage: "location.slash")
                    .foregroundStyle(.secondary)
                if let url = URL(string: UIApplication.openSettingsURLString) {
                    Link("Open Settings", destination: url)
                }
                Button { tracker.start(unit: unit, projectId: projectId) } label: { Label("Try again", systemImage: "arrow.clockwise") }
            case .unavailable(let message):
                Label("Location is not available: \(message)", systemImage: "location.slash")
                    .foregroundStyle(.secondary)
                Button { tracker.start(unit: unit, projectId: projectId) } label: { Label("Try again", systemImage: "arrow.clockwise") }
            }
            if tracker.approximate {
                Label("Precise location is off, so the distance is not reliable. Turn on Precise Location for Nidus in Settings.", systemImage: "exclamationmark.triangle")
                    .font(.caption)
                    .foregroundStyle(.orange)
            }
        } header: {
            Text("GPS")
        } footer: {
            Text("Counts the distance you drive until you tap End, also with the screen locked. Pause stops counting; Stop adds where you are as a stop. Your route stays on this device; only the distance and places are saved with the trip.")
        }
    }

    private var distanceText: String {
        TripFormat.distance(tracker.distance(in: unit), unit)
    }
}

/// Distance and driving time of the trip in progress.
struct ActiveTripSummary: View {
    let tracker: TripTracker
    let unit: String

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            VStack(alignment: .leading, spacing: 4) {
                Text(TripFormat.distance(tracker.distance(in: unit), unit))
                    .font(.title2.monospacedDigit().weight(.semibold))
                Text(status(at: context.date))
                    .font(.caption)
                    .foregroundStyle(tracker.isPaused ? .orange : .secondary)
                if let last = tracker.stops.last {
                    Text("Stop \(tracker.stops.count): \(last.place?.name ?? "Finding the place…")")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }
        }
    }

    private func status(at date: Date) -> String {
        let time = TripFormat.time(tracker.elapsed(at: date))
        switch tracker.phase {
        case .starting: return "Finding your location…"
        case .paused: return "Paused at \(time)"
        default: return "Tracking for \(time)"
        }
    }
}

/// Pause or Resume, Stop (add a stop) and End, as a row of buttons.
struct TripControls: View {
    let tracker: TripTracker
    @State private var addingStop = false

    var body: some View {
        HStack(spacing: 8) {
            if tracker.isPaused {
                Button { tracker.resume() } label: { Label("Resume", systemImage: "play.fill").frame(maxWidth: .infinity) }
            } else {
                Button { tracker.pause() } label: { Label("Pause", systemImage: "pause.fill").frame(maxWidth: .infinity) }
            }
            Button {
                Task {
                    addingStop = true
                    await tracker.addStop()
                    addingStop = false
                }
            } label: {
                Label("Stop", systemImage: "mappin.and.ellipse").frame(maxWidth: .infinity)
            }
            .disabled(!tracker.canAddStop || addingStop)
            .accessibilityLabel("Add a stop here")
            Button(role: .destructive) { tracker.stop() } label: {
                Label("End", systemImage: "flag.checkered").frame(maxWidth: .infinity)
            }
        }
        .buttonStyle(.bordered)
        .labelStyle(.titleAndIcon)
        .font(.subheadline.weight(.semibold))
    }
}

enum TripFormat {
    static func distance(_ value: Double, _ unit: String) -> String {
        "\(value.formatted(.number.precision(.fractionLength(1)))) \(unit)"
    }

    static func time(_ seconds: TimeInterval) -> String {
        Duration.seconds(max(0, seconds)).formatted(.time(pattern: .hourMinuteSecond))
    }
}
