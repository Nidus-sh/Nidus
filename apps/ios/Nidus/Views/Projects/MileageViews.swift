import SwiftUI

// Mileage (#90, #96) on iOS: your trips this month, quick trip entry with an
// odometer or receipt photo, and the trip detail with submit and delete.

struct MileageListView: View {
    @Environment(SessionStore.self) private var store
    @State private var list: TripList?
    @State private var runner = FormRunner()
    @State private var monthsBack = 0
    @State private var logging = false
    private var tracker: TripTracker { .shared }

    private var range: (from: String, to: String) {
        let calendar = Calendar.current
        let start = calendar.date(from: calendar.dateComponents([.year, .month], from: Date())) ?? Date()
        let from = calendar.date(byAdding: .month, value: -monthsBack, to: start) ?? start
        let to = calendar.date(byAdding: DateComponents(month: 1, day: -1), to: from) ?? from
        return (Day.string(from), Day.string(to))
    }

    var body: some View {
        List {
            ErrorSection(message: runner.error)
            GPSTripSection(tracker: tracker) { logging = true }
            Section {
                Picker("Month", selection: $monthsBack) {
                    ForEach(0..<12, id: \.self) { back in
                        Text(monthLabel(back)).tag(back)
                    }
                }
                if let totals = list?.totals {
                    LabeledContent("Trips", value: totals.trips.whole)
                    LabeledContent("Distance", value: "\(totals.distance.formatted(.number.precision(.fractionLength(0...1)))) \(totals.unit)")
                    ForEach(totals.money, id: \.currency) { money in
                        LabeledContent("Reimbursement", value: formatMinor(money.reimbursementMinor + money.expenseMinor, money.currency))
                    }
                }
            }
            DraftsSection(kind: .trip) { await load() }
            Section("Trips") {
                ForEach(list?.trips ?? []) { trip in
                    RouteLink(Route.trip(trip.id)) { TripRow(trip: trip) }
                }
            }
        }
        .overlay {
            if list?.trips.isEmpty == true { ContentUnavailableView("No trips this month", systemImage: "car", description: Text("Tap + to log one.")) }
            else if list == nil, runner.error == nil { ProgressView() }
        }
        .navigationTitle("Mileage")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) { Button("Log trip", systemImage: "plus") { logging = true } }
        }
        .task(id: monthsBack) { await load() }
        .refreshable { await load() }
        .sheet(isPresented: $logging) { TripFormView(projectId: nil) { Task { await load() } } }
    }

    private func monthLabel(_ back: Int) -> String {
        let date = Calendar.current.date(byAdding: .month, value: -back, to: Date()) ?? Date()
        return date.formatted(.dateTime.month(.wide).year())
    }

    private func load() async {
        let range = range
        await store.syncDrafts()
        await runner.run { list = try await store.convex.myTrips(from: range.from, to: range.to) }
    }
}

/// Start a GPS trip in one tap, or control the one in progress (#96).
struct GPSTripSection: View {
    let tracker: TripTracker
    var openForm: () -> Void

    var body: some View {
        Section {
            switch tracker.phase {
            case .starting, .tracking, .paused:
                ActiveTripSummary(tracker: tracker, unit: tracker.unit)
                TripControls(tracker: tracker)
            case .stopped:
                Button(action: openForm) {
                    Label("Save the tracked trip (\(TripFormat.distance(tracker.distance(in: tracker.unit), tracker.unit)))", systemImage: "square.and.pencil")
                }
                Button("Discard tracked trip", role: .destructive) { tracker.reset() }
            default:
                Button { tracker.start(unit: tracker.defaultUnit) } label: {
                    Label("Start a GPS trip", systemImage: "location.circle.fill").font(.body.weight(.semibold))
                }
                if tracker.phase == .denied {
                    Text("Location is off for Nidus. Turn it on in Settings to track trips.").font(.caption).foregroundStyle(.secondary)
                }
            }
        } header: {
            Text("GPS")
        } footer: {
            if !tracker.isRunning, tracker.phase != .stopped {
                Text("Counts the drive with GPS. It shows on the Lock Screen and in the Dynamic Island, where you can pause, add a stop and end it.")
            }
        }
    }
}

struct TripRow: View {
    let trip: Trip
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(trip.purpose).font(.body.weight(.medium)).lineLimit(1)
                Spacer()
                EntryStatusBadge(status: trip.status)
            }
            Text([Day.label(trip.day), "\(trip.distance.formatted(.number.precision(.fractionLength(0...1)))) \(trip.unit)", trip.route.nilIfBlank, trip.projectName]
                .compactMap { $0 }.joined(separator: " · "))
                .font(.caption).foregroundStyle(.secondary).lineLimit(2)
        }
    }
}

struct TripDetailView: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let tripId: ConvexID
    @State private var detail: TripDetail?
    @State private var runner = FormRunner()
    @State private var takingPhoto = false

    var body: some View {
        List {
            ErrorSection(message: runner.error)
            if let detail {
                let trip = detail.trip
                Section {
                    HStack { EntryStatusBadge(status: trip.status); Spacer(); Text(Day.label(trip.day) ?? trip.day).foregroundStyle(.secondary) }
                    LabeledContent("Driver", value: trip.driverName)
                    LabeledContent("Distance", value: "\(trip.distance.formatted(.number.precision(.fractionLength(0...1)))) \(trip.unit)\(trip.roundTrip ? " (round trip)" : "")")
                    if let start = trip.odometerStart, let end = trip.odometerEnd {
                        LabeledContent("Odometer", value: "\(start.formatted()) → \(end.formatted())")
                    }
                    if let from = trip.from { LabeledContent("From", value: from) }
                    ForEach(Array((trip.stops ?? []).enumerated()), id: \.offset) { index, stop in
                        LabeledContent("Stop \(index + 1)", value: legLabel(stop.name, leg: trip.legDistances?[safe: index], unit: trip.unit))
                    }
                    if let to = trip.to {
                        LabeledContent("To", value: legLabel(to, leg: trip.legDistances?[safe: trip.stops?.count ?? 0], unit: trip.unit))
                    }
                    if let amount = trip.reimbursementMinor, let currency = trip.currency {
                        LabeledContent("Reimbursement", value: formatMinor(amount, currency))
                    } else {
                        LabeledContent("Reimbursement", value: "No rate for this day")
                    }
                    if let expense = trip.expenseMinor, let currency = trip.expenseCurrency {
                        LabeledContent("Tolls and parking", value: formatMinor(expense, currency))
                    }
                    if let projectId = trip.projectId {
                        RouteLink(Route.project(projectId)) { LabeledContent("Project", value: trip.projectName ?? "Project") }
                    }
                    if let vehicle = trip.vehicleName { LabeledContent("Vehicle", value: vehicle) }
                    if let notes = trip.notes { Text(notes) }
                    if trip.status == .rejected, let reason = trip.rejectReason {
                        Label("Rejected: \(reason)", systemImage: "xmark.octagon").foregroundStyle(.red)
                    }
                }
                Section("Photos and receipts") {
                    ForEach(detail.attachments) { file in
                        if let url = file.url.flatMap(URL.init(string:)) {
                            Link(destination: url) { Label(file.fileName, systemImage: file.kind == "photo" ? "photo" : "doc") }
                        } else {
                            Label(file.fileName, systemImage: "doc")
                        }
                    }
                    if detail.can.edit {
                        Button { takingPhoto = true } label: { Label("Add odometer or receipt photo", systemImage: "camera") }
                    }
                }
                if detail.can.submit {
                    Section {
                        Button { Task { await act { try await store.convex.decideTrip(tripId, decision: "submit") } } } label: {
                            Label("Submit for approval", systemImage: "paperplane")
                        }
                    }
                }
                if detail.can.edit {
                    Section {
                        Button("Delete trip", role: .destructive) {
                            Task {
                                if await runner.run({ try await store.convex.deleteTrip(tripId) }) { dismiss() }
                            }
                        }
                    }
                }
            }
        }
        .overlay { if detail == nil, runner.error == nil { ProgressView() } }
        .navigationTitle(detail?.trip.purpose ?? "Trip")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
        .fullScreenCover(isPresented: $takingPhoto) {
            PhotoCaptureView(title: "Odometer or receipt", limit: 4) { images in
                Task { await upload(images) }
            }
        }
    }

    private func legLabel(_ place: String, leg: Double?, unit: String) -> String {
        guard let leg else { return place }
        return "\(place) (\(leg.formatted(.number.precision(.fractionLength(0...1)))) \(unit))"
    }

    private func upload(_ images: [UIImage]) async {
        await act {
            for (index, image) in images.enumerated() {
                guard let jpeg = image.resizedForUpload().jpegData(compressionQuality: 0.72) else { continue }
                try await store.convex.uploadTripFile(jpeg, contentType: "image/jpeg", fileName: "trip-\(Int(Date().timeIntervalSince1970))-\(index + 1).jpg", kind: "photo", to: tripId)
            }
        }
    }

    private func act(_ action: () async throws -> Void) async {
        if await runner.run(action) { await load() }
    }

    private func load() async {
        await runner.run { detail = try await store.convex.trip(tripId) }
    }
}

/// Quick trip entry (#96): distance or odometer, round trip, project, vehicle,
/// and odometer or receipt photos uploaded once the trip is saved.
struct TripFormView: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    var projectId: ConvexID?
    var onSaved: () -> Void

    @State private var config: MileageConfig?
    @State private var vehicles: [VehicleRow] = []
    @State private var day = Date()
    @State private var project: ConvexID?
    @State private var vehicle: ConvexID?
    @State private var from = PlaceDraft()
    @State private var to = PlaceDraft()
    @State private var stops: [StopDraft] = []
    /// Company locations to pick from (#103).
    @State private var places: [TripPlace] = []
    @State private var picking: PlaceSlot?
    @State private var calculating = false
    /// The distance fields as Apple Maps filled them, to tell approvers when they were not changed.
    @State private var calculated: [String]?
    /// Distance of the last leg (last stop → to), when typed per leg.
    @State private var lastLeg = ""
    @State private var measure: Measure = .distance
    /// The one GPS trip, shared with the Live Activity and the rest of the app.
    private var tracker: TripTracker { .shared }
    @State private var confirmingCancel = false
    /// Tracked stops swiped away, so they are not copied back.
    @State private var removedStops: Set<UUID> = []
    @State private var locating: RouteEnd?
    @State private var distance = ""
    @State private var odometerStart = ""
    @State private var odometerEnd = ""
    @State private var roundTrip = false
    @State private var purpose = ""
    @State private var notes = ""
    @State private var tolls = ""
    @State private var photos: [UIImage] = []
    @State private var takingPhoto = false
    @State private var runner = FormRunner()

    private var unit: String {
        vehicles.first { $0.id == vehicle }?.unit ?? config?.unit ?? store.modules?.distanceUnit ?? "mi"
    }

    enum Measure: Hashable { case distance, odometer, gps }
    enum RouteEnd { case from, to }

    /// Which route row the place picker fills.
    enum PlaceSlot: Identifiable, Hashable {
        case from, to, stop(UUID)
        var id: Self { self }
    }

    private var useOdometer: Bool { measure == .odometer }

    /// The GPS distance once tracking stopped, in the form's unit, to 0.1.
    private var tracked: Double? {
        guard measure == .gps, tracker.phase == .stopped else { return nil }
        let value = (tracker.distance(in: unit) * 10).rounded() / 10
        return value > 0 ? value : nil
    }

    struct StopDraft: Identifiable {
        /// A tracked stop keeps its tracker id, so its place fills in when found.
        var id = UUID()
        var place = PlaceDraft()
        var leg = ""
    }

    /// Every place in order, once each is filled in.
    private var route: [PlaceDraft]? {
        let all = [from] + stops.map(\.place) + [to]
        return all.allSatisfy { !$0.isEmpty } ? all : nil
    }

    /// The distance fields Apple Maps fills: each leg, or the one distance.
    private var distanceFields: [String] {
        perLeg ? stops.map(\.leg) + [lastLeg] : [distance]
    }

    /// With stops, distance mode asks for each leg and adds them up.
    private var perLeg: Bool { measure == .distance && !stops.isEmpty }

    /// Every leg's distance, or nil while one is missing.
    private var legs: [Double]? {
        let values = (stops.map(\.leg) + [lastLeg]).map(number)
        guard values.allSatisfy({ ($0 ?? 0) > 0 }) else { return nil }
        return values.compactMap { $0 }
    }

    private func number(_ text: String) -> Double? {
        Double(text.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: "."))
    }

    private var counted: Double? {
        let oneWay: Double?
        if measure == .gps {
            oneWay = tracked
        } else if useOdometer {
            guard let start = Double(odometerStart), let end = Double(odometerEnd), end > start else { return nil }
            oneWay = end - start
        } else if perLeg {
            oneWay = legs?.reduce(0, +)
        } else {
            oneWay = number(distance)
        }
        guard let oneWay, oneWay > 0 else { return nil }
        return roundTrip ? oneWay * 2 : oneWay
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    DatePicker("Date", selection: $day, displayedComponents: .date)
                    TextField("What was it for?", text: $purpose)
                    if config?.projects == true {
                        ProjectPicker(projectId: $project, required: config?.entriesNeedProject == true)
                    }
                    if config?.vehicles == true, !vehicles.isEmpty {
                        Picker("Vehicle", selection: $vehicle) {
                            Text("No vehicle").tag(ConvexID?.none)
                            ForEach(vehicles) { row in Text(row.plate.map { "\(row.name) · \($0)" } ?? row.name).tag(Optional(row.id)) }
                        }
                        .onChange(of: vehicle) { _, id in
                            if let reading = vehicles.first(where: { $0.id == id })?.odometer, odometerStart.isEmpty, measure != .gps {
                                measure = .odometer
                                odometerStart = reading.formatted(.number.grouping(.never))
                            }
                        }
                    }
                }
                Section {
                    HStack {
                        RouteMarker(systemImage: "circle.circle", label: "From")
                        PlaceButton(place: from, placeholder: "From") { picking = .from }
                        currentPlaceButton(.from)
                    }
                    ForEach(Array($stops.enumerated()), id: \.element.wrappedValue.id) { index, stop in
                        StopRow(index: index, stop: stop, unit: unit, showsLeg: perLeg) { picking = .stop(stop.wrappedValue.id) }
                    }
                    .onDelete { offsets in
                        removedStops.formUnion(offsets.map { stops[$0].id })
                        stops.remove(atOffsets: offsets)
                    }
                    HStack {
                        RouteMarker(systemImage: "flag.checkered", label: "To")
                        PlaceButton(place: to, placeholder: "To") { picking = .to }
                        if perLeg { legField($lastLeg) } else { currentPlaceButton(.to) }
                    }
                    if stops.count < 10 {
                        Button { withAnimation { stops.append(StopDraft()) } } label: {
                            Label("Add stop", systemImage: "plus.circle")
                        }
                    }
                } header: {
                    Text("Route")
                } footer: {
                    if perLeg {
                        Text("Enter the distance of each leg, from the place above. They are added up. Swipe a stop to remove it.")
                    } else if !stops.isEmpty {
                        Text("Swipe a stop to remove it.")
                    }
                }
                Section {
                    Picker("Measure by", selection: $measure) {
                        Text("Distance").tag(Measure.distance)
                        Text("Odometer").tag(Measure.odometer)
                        Text("GPS").tag(Measure.gps)
                    }
                    .pickerStyle(.segmented)
                    .disabled(tracker.isRunning)
                    if measure == .gps {
                        LabeledContent("Distance", value: tracked.map { "\($0.formatted(.number.precision(.fractionLength(1)))) \(unit)" } ?? "Track the drive below")
                    } else if useOdometer {
                        TextField("Odometer start", text: $odometerStart).keyboardType(.decimalPad)
                        TextField("Odometer end", text: $odometerEnd).keyboardType(.decimalPad)
                    } else if perLeg {
                        LabeledContent("Distance one way", value: legs.map { "\($0.reduce(0, +).formatted(.number.precision(.fractionLength(0...1)))) \(unit)" } ?? "Enter every leg")
                    } else {
                        TextField("Distance one way (\(unit))", text: $distance).keyboardType(.decimalPad)
                    }
                    if measure == .distance {
                        Button { Task { await calculate() } } label: {
                            HStack {
                                Label("Calculate driving distance", systemImage: "car")
                                if calculating { Spacer(); ProgressView() }
                            }
                        }
                        .disabled(route == nil || calculating)
                    }
                    Toggle("Round trip", isOn: $roundTrip)
                } footer: {
                    VStack(alignment: .leading, spacing: 4) {
                        if let counted { Text("Counts \(counted.formatted(.number.precision(.fractionLength(0...1)))) \(unit).") }
                        if measure == .distance {
                            Text(calculatedUnchanged ? "Driving distance from Apple Maps. Check it before you save." : "Pick every place to calculate the driving distance with Apple Maps.")
                        }
                        if measure == .gps { Text("GPS counts the whole drive. Turn on Round trip only if you tracked one way.") }
                    }
                }
                if measure == .gps {
                    TripTrackerSection(tracker: tracker, unit: unit, projectId: project)
                }
                Section {
                    TextField("Tolls and parking (optional)", text: $tolls).keyboardType(.decimalPad)
                    TextField("Notes", text: $notes, axis: .vertical)
                    Button { takingPhoto = true } label: {
                        Label(photos.isEmpty ? "Add odometer or receipt photo" : "\(photos.count) photo\(photos.count == 1 ? "" : "s") to upload", systemImage: "camera")
                    }
                }
                ErrorSection(message: runner.error)
            }
            .disabled(runner.busy)
            .navigationTitle("Log a trip")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", role: .cancel) {
                        if tracker.isRunning || (measure == .gps && tracker.phase == .stopped) {
                            confirmingCancel = true
                        } else {
                            dismiss()
                        }
                    }
                    .confirmationDialog(
                        tracker.isRunning ? "The trip is still being tracked." : "This tracked trip is not saved yet.",
                        isPresented: $confirmingCancel,
                        titleVisibility: .visible
                    ) {
                        Button(tracker.isRunning ? "Keep tracking" : "Save it later") { dismiss() }
                        Button("Discard trip", role: .destructive) {
                            tracker.reset()
                            dismiss()
                        }
                        Button("Keep editing", role: .cancel) {}
                    } message: {
                        Text(tracker.isRunning
                            ? "Tracking goes on, on the Lock Screen and in Mileage. When you end the trip, Nidus opens it to save."
                            : "Mileage shows the tracked trip until you save or discard it.")
                    }
                }
                if config?.approvals == true {
                    ToolbarItem(placement: .primaryAction) {
                        Menu {
                            Button("Save draft") { Task { await save(submit: false) } }
                            Button("Save and submit") { Task { await save(submit: true) } }
                        } label: { Text("Save") }
                        .disabled(!canSave)
                    }
                } else {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Save", role: .confirm) { Task { await save(submit: false) } }.disabled(!canSave)
                    }
                }
            }
            .task {
                project = projectId
                if tracker.isRunning || tracker.phase == .stopped {
                    measure = .gps
                    if project == nil { project = tracker.projectId }
                    copyTrackedPlaces()
                }
                config = try? await store.convex.mileageConfig()
                if config?.vehicles == true { vehicles = (try? await store.convex.vehicles()) ?? [] }
                places = (try? await store.convex.tripPlaces()) ?? []
            }
            // Fills the distance on its own once every place is picked, unless one was typed.
            .task(id: route) {
                guard route != nil, measure == .distance, distanceFields.allSatisfy({ $0.nilIfBlank == nil }) else { return }
                await calculate()
            }
            .sheet(item: $picking) { slot in
                PlaceSearchSheet(title: title(of: slot), places: places, current: place(in: slot)) { picked in
                    setPlace(picked ?? PlaceDraft(), in: slot)
                }
            }
            .fullScreenCover(isPresented: $takingPhoto) {
                PhotoCaptureView(title: "Odometer or receipt", limit: 4) { images in photos.append(contentsOf: images) }
            }
            .onChange(of: tracker.revision) { _, _ in
                if measure == .gps { copyTrackedPlaces() }
            }
            .onAppear { tracker.formOpen = true }
            .onDisappear { tracker.formOpen = false }
            .interactiveDismissDisabled(tracker.isRunning || (measure == .gps && tracker.phase == .stopped))
            .avoidsDuoKeyboard()
        }
    }

    private var canSave: Bool {
        purpose.nilIfBlank != nil && counted != nil && !runner.busy && !tracker.isRunning && stops.allSatisfy { !$0.place.isEmpty }
    }

    private var calculatedUnchanged: Bool {
        measure == .distance && calculated != nil && calculated == distanceFields
    }

    private func title(of slot: PlaceSlot) -> String {
        switch slot {
        case .from: "From"
        case .to: "To"
        case .stop(let id): "Stop \((stops.firstIndex { $0.id == id } ?? 0) + 1)"
        }
    }

    private func place(in slot: PlaceSlot) -> PlaceDraft? {
        switch slot {
        case .from: from
        case .to: to
        case .stop(let id): stops.first { $0.id == id }?.place
        }
    }

    private func setPlace(_ place: PlaceDraft, in slot: PlaceSlot) {
        switch slot {
        case .from: from = place
        case .to: to = place
        case .stop(let id):
            if let index = stops.firstIndex(where: { $0.id == id }) { stops[index].place = place }
        }
    }

    /// Driving distance for every leg from Apple Maps (#103), into the distance fields.
    private func calculate() async {
        guard let route, !calculating else { return }
        calculating = true
        defer { calculating = false }
        do {
            let values = try await RouteDistance.legs(route, unit: unit)
            // The places may have changed while Apple Maps answered.
            guard route == self.route, measure == .distance else { return }
            let text = values.map { $0.formatted(.number.precision(.fractionLength(0...1)).grouping(.never)) }
            if perLeg {
                for index in stops.indices { stops[index].leg = text[index] }
                lastLeg = text[stops.count]
            } else {
                distance = text[0]
            }
            calculated = distanceFields
            runner.error = nil
        } catch {
            runner.error = error.localizedDescription
        }
    }

    /// A button that fills From or To with where the phone is now.
    private func currentPlaceButton(_ end: RouteEnd) -> some View {
        Button {
            Task {
                locating = end
                defer { locating = nil }
                guard let location = await TripTracker.currentLocation(), let name = await TripTracker.placeName(location) else {
                    runner.error = "Could not find where you are. Type the place instead."
                    return
                }
                if end == .from { from = .typed(name) } else { to = .typed(name) }
            }
        } label: {
            if locating == end { ProgressView() } else { Image(systemName: "location") }
        }
        .buttonStyle(.borderless)
        .disabled(locating != nil)
        .accessibilityLabel(end == .from ? "Use current place for From" : "Use current place for To")
    }

    /// Fills the route from the tracked trip: where it started, each stop added
    /// while driving, and where it ended. Places already picked are kept.
    private func copyTrackedPlaces() {
        if from.isEmpty, let place = tracker.origin?.place { from = place }
        for point in tracker.stops {
            if let index = stops.firstIndex(where: { $0.id == point.id }) {
                if stops[index].place.isEmpty, let place = point.place { stops[index].place = place }
            } else if !removedStops.contains(point.id), stops.count < TripTracker.maxStops {
                stops.append(StopDraft(id: point.id, place: point.place ?? PlaceDraft()))
            }
        }
        if to.isEmpty, tracker.phase == .stopped, let place = tracker.destination?.place { to = place }
    }

    private func legField(_ text: Binding<String>) -> some View {
        LegField(text: text, unit: unit)
    }

    private func save(submit: Bool) async {
        let tollsMinor = Double(tolls.replacingOccurrences(of: ",", with: ".")).map { Int(($0 * 100).rounded()) }
        let input = TripInput(
            day: Day.string(day),
            projectId: project,
            vehicleId: vehicle,
            fromLocationId: from.locationId,
            fromText: from.locationId == nil ? from.savedText : nil,
            toLocationId: to.locationId,
            toText: to.locationId == nil ? to.savedText : nil,
            stops: stops.isEmpty ? nil : stops.map { TripInput.StopInput(locationId: $0.place.locationId, text: $0.place.locationId == nil ? $0.place.savedText : nil) },
            legDistances: perLeg ? legs : nil,
            distance: measure == .gps ? tracked : useOdometer || perLeg ? nil : number(distance),
            odometerStart: useOdometer ? Double(odometerStart) : nil,
            odometerEnd: useOdometer ? Double(odometerEnd) : nil,
            roundTrip: roundTrip,
            purpose: purpose,
            notes: measure == .gps
                ? [notes.nilIfBlank, "Distance tracked by GPS."].compactMap { $0 }.joined(separator: "\n")
                : calculatedUnchanged
                    ? [notes.nilIfBlank, "Driving distance from Apple Maps."].compactMap { $0 }.joined(separator: "\n")
                    : notes.nilIfBlank,
            expenseMinor: tollsMinor.flatMap { $0 > 0 ? $0 : nil },
            expenseCurrency: nil,
            submit: submit ? true : nil
        )
        let jpegs = photos.compactMap { $0.resizedForUpload().jpegData(compressionQuality: 0.72) }
        let ok = await runner.run {
            let saved: TripSaved
            do {
                saved = try await store.convex.createTrip(input)
            } catch let error as NidusError where error == .network {
                // Offline (#96): keep it on the device and send it when Nidus is reachable.
                guard let account = store.draftAccount else { throw error }
                try store.drafts.addTrip(input, photos: jpegs, account: account)
                return
            }
            for (index, jpeg) in jpegs.enumerated() {
                try await store.convex.uploadTripFile(jpeg, contentType: "image/jpeg", fileName: "trip-\(index + 1).jpg", kind: "photo", to: saved.tripId)
            }
        }
        if ok {
            if measure == .gps { tracker.reset() }
            onSaved()
            dismiss()
        }
    }
}

/// One stop in the trip form: the place and, when legs are typed, the
/// distance from the place above. Its own view, so typing re-renders only
/// this row and the field keeps focus.
private struct StopRow: View {
    let index: Int
    @Binding var stop: TripFormView.StopDraft
    let unit: String
    let showsLeg: Bool
    var pick: () -> Void

    var body: some View {
        HStack {
            RouteMarker(systemImage: "mappin.circle", label: "Stop \(index + 1)")
            PlaceButton(place: stop.place, placeholder: "Stop \(index + 1)", pick: pick)
            if showsLeg { LegField(text: $stop.leg, unit: unit) }
        }
    }
}

/// A route row's place: a company location or an address. Tapping it opens the place picker (#103).
private struct PlaceButton: View {
    let place: PlaceDraft
    let placeholder: String
    var pick: () -> Void

    var body: some View {
        Button(action: pick) {
            VStack(alignment: .leading, spacing: 2) {
                if place.isEmpty {
                    Text(placeholder).foregroundStyle(.tertiary)
                } else {
                    Text(place.name).foregroundStyle(.primary)
                    if let address = place.address?.nilIfBlank, address != place.name {
                        Text(address).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(place.isEmpty ? placeholder : "\(placeholder): \(place.name)")
        .accessibilityHint("Pick a location or type an address")
    }
}

/// The icon at the start of each route row, so filled-in places still read as from, stop or to.
private struct RouteMarker: View {
    let systemImage: String
    let label: String

    var body: some View {
        Image(systemName: systemImage)
            .foregroundStyle(.tint)
            .frame(width: 24)
            .accessibilityLabel(label)
    }
}

private struct LegField: View {
    @Binding var text: String
    let unit: String

    var body: some View {
        TextField(unit, text: $text)
            .keyboardType(.decimalPad)
            .multilineTextAlignment(.trailing)
            .frame(width: 90)
            .accessibilityLabel("Leg distance in \(unit)")
    }
}

extension Array {
    /// The element at `index`, or nil when it is out of range.
    subscript(safe index: Int) -> Element? {
        indices.contains(index) ? self[index] : nil
    }
}
