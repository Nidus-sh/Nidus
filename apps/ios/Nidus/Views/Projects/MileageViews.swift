import SwiftUI

// Mileage (#90, #96) on iOS: your trips this month, quick trip entry with an
// odometer or receipt photo, and the trip detail with submit and delete.

struct MileageListView: View {
    @Environment(SessionStore.self) private var store
    @State private var list: TripList?
    @State private var runner = FormRunner()
    @State private var monthsBack = 0
    @State private var logging = false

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
            Section("Trips") {
                ForEach(list?.trips ?? []) { trip in
                    NavigationLink(value: Route.trip(trip.id)) { TripRow(trip: trip) }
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
        await runner.run { list = try await store.convex.myTrips(from: range.from, to: range.to) }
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
            let route = [trip.from, trip.to].compactMap { $0 }.joined(separator: " → ")
            Text([Day.label(trip.day), "\(trip.distance.formatted(.number.precision(.fractionLength(0...1)))) \(trip.unit)", route.nilIfBlank, trip.projectName]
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
                    if let to = trip.to { LabeledContent("To", value: to) }
                    if let amount = trip.reimbursementMinor, let currency = trip.currency {
                        LabeledContent("Reimbursement", value: formatMinor(amount, currency))
                    } else {
                        LabeledContent("Reimbursement", value: "No rate for this day")
                    }
                    if let expense = trip.expenseMinor, let currency = trip.expenseCurrency {
                        LabeledContent("Tolls and parking", value: formatMinor(expense, currency))
                    }
                    if let projectId = trip.projectId {
                        NavigationLink(value: Route.project(projectId)) { LabeledContent("Project", value: trip.projectName ?? "Project") }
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
    @State private var from = ""
    @State private var to = ""
    @State private var useOdometer = false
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

    private var counted: Double? {
        let oneWay: Double?
        if useOdometer {
            guard let start = Double(odometerStart), let end = Double(odometerEnd), end > start else { return nil }
            oneWay = end - start
        } else {
            oneWay = Double(distance.replacingOccurrences(of: ",", with: "."))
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
                            if let reading = vehicles.first(where: { $0.id == id })?.odometer, odometerStart.isEmpty {
                                useOdometer = true
                                odometerStart = reading.formatted(.number.grouping(.never))
                            }
                        }
                    }
                }
                Section("Route") {
                    TextField("From", text: $from)
                    TextField("To", text: $to)
                }
                Section {
                    Picker("Measure by", selection: $useOdometer) {
                        Text("Distance").tag(false)
                        Text("Odometer").tag(true)
                    }
                    .pickerStyle(.segmented)
                    if useOdometer {
                        TextField("Odometer start", text: $odometerStart).keyboardType(.decimalPad)
                        TextField("Odometer end", text: $odometerEnd).keyboardType(.decimalPad)
                    } else {
                        TextField("Distance one way (\(unit))", text: $distance).keyboardType(.decimalPad)
                    }
                    Toggle("Round trip", isOn: $roundTrip)
                } footer: {
                    if let counted { Text("Counts \(counted.formatted(.number.precision(.fractionLength(0...1)))) \(unit).") }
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
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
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
                config = try? await store.convex.mileageConfig()
                if config?.vehicles == true { vehicles = (try? await store.convex.vehicles()) ?? [] }
            }
            .fullScreenCover(isPresented: $takingPhoto) {
                PhotoCaptureView(title: "Odometer or receipt", limit: 4) { images in photos.append(contentsOf: images) }
            }
            .avoidsDuoKeyboard()
        }
    }

    private var canSave: Bool { purpose.nilIfBlank != nil && counted != nil && !runner.busy }

    private func save(submit: Bool) async {
        let tollsMinor = Double(tolls.replacingOccurrences(of: ",", with: ".")).map { Int(($0 * 100).rounded()) }
        let input = TripInput(
            day: Day.string(day),
            projectId: project,
            vehicleId: vehicle,
            fromText: from.nilIfBlank,
            toText: to.nilIfBlank,
            distance: useOdometer ? nil : Double(distance.replacingOccurrences(of: ",", with: ".")),
            odometerStart: useOdometer ? Double(odometerStart) : nil,
            odometerEnd: useOdometer ? Double(odometerEnd) : nil,
            roundTrip: roundTrip,
            purpose: purpose,
            notes: notes.nilIfBlank,
            expenseMinor: tollsMinor.flatMap { $0 > 0 ? $0 : nil },
            expenseCurrency: nil,
            submit: submit ? true : nil
        )
        let ok = await runner.run {
            let saved = try await store.convex.createTrip(input)
            for (index, image) in photos.enumerated() {
                guard let jpeg = image.resizedForUpload().jpegData(compressionQuality: 0.72) else { continue }
                try await store.convex.uploadTripFile(jpeg, contentType: "image/jpeg", fileName: "trip-\(index + 1).jpg", kind: "photo", to: saved.tripId)
            }
        }
        if ok {
            onSaved()
            dismiss()
        }
    }
}
