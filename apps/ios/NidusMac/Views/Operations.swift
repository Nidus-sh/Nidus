import AppKit
import SwiftUI
import UniformTypeIdentifiers

// MARK: - Discovery

struct DiscoveryView: View {
    @Environment(SessionStore.self) private var store
    @State private var bucket: DiscoveryBucket = .new
    @State private var search = ""
    @State private var selection = Set<ConvexID>()
    @State private var approving: DiscoveryCandidate?
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(id: "\(bucket.rawValue)|\(search)", load: { try await store.convex.discoveryQueue(bucket, search: search) }) { queue, reload in
            VStack(spacing: 0) {
                if let health = queue.health, !health.sources.isEmpty || queue.sampleSyncAllowed == true {
                    HStack(spacing: 20) {
                        ForEach(health.sources, id: \.provider) { source in
                            providerStatus(source.name, source.health)
                        }
                        Spacer()
                        if queue.sampleSyncAllowed == true {
                            Button("Load Sample Devices") { runner.run { try await store.convex.loadDiscoverySample(); await reload() } }
                        }
                    }
                    .padding(10)
                    .background(.bar)
                }
                Picker("", selection: $bucket) {
                    ForEach(DiscoveryBucket.allCases) { b in Text("\(b.label) \(count(queue.counts, b).whole)").tag(b) }
                }
                .pickerStyle(.segmented).labelsHidden().padding(10)
                Table(queue.candidates, selection: $selection) {
                    TableColumn("Device") { Text($0.displayName) }
                    TableColumn("Source") { Text(DeviceSourceName.label($0.source)) }.width(110)
                    TableColumn("Serial") { Text($0.serialRaw ?? "—").monospaced() }
                    TableColumn("Make / model") { Text([$0.manufacturer, $0.model].compactMap { $0 }.joined(separator: " ")) }
                    TableColumn("Match") { row in
                        if let assetId = row.proposedAssetId ?? row.linkedAssetId {
                            RouteButton(row.proposedAssetTag ?? "Asset", .asset(assetId))
                        } else if let flags = row.conflictFlags, !flags.isEmpty {
                            StatusBadge(text: flags.map(Fmt.title).joined(separator: ", "), tone: .warn)
                        }
                    }
                    TableColumn("Last seen") { Text(Fmt.relative($0.lastSeenAt)).foregroundStyle(.secondary) }.width(120)
                }
                .contextMenu(forSelectionType: ConvexID.self) { ids in
                    if store.can("discovery.approve") {
                        let rows = queue.candidates.filter { ids.contains($0.id) }
                        if rows.count == 1, let row = rows.first {
                            Button("Approve as New Asset…") { approving = row }
                            if let assetId = row.proposedAssetId { Button("Link to \(row.proposedAssetTag ?? "Proposed Asset")") { decide(rows, "approve_link", assetId: assetId, reload) } }
                        }
                        Button("Ignore") { decide(rows, "ignore", reload) }
                        if bucket == .ignored || bucket == .approved { Button("Reopen") { runner.run { for r in rows { try await store.convex.reopenCandidate(r.id) }; await reload() } } }
                    }
                }
                .overlay { if queue.candidates.isEmpty { ContentUnavailableView("Nothing here", systemImage: "dot.radiowaves.left.and.right") } }
            }
            .toolbar {
                // Starting a sync needs admin access on the server.
                if store.can("admin.access"), let sources = queue.health?.sources, !sources.isEmpty {
                    ToolbarItem {
                        Menu("Sync Now") {
                            ForEach(sources, id: \.provider) { source in
                                Button(source.name) {
                                    runner.run { try await store.convex.syncDiscovery(source.provider); runner.notice = "\(source.name) sync started." }
                                }
                            }
                        }
                    }
                }
            }
            .sheet(item: $approving) { candidate in ApproveCandidateSheet(candidate: candidate) { Task { await reload() } } }
        }
        .searchable(text: $search, prompt: "Name or serial")
        .runnerAlerts(runner)
    }

    private func count(_ c: DiscoveryQueue.Counts, _ b: DiscoveryBucket) -> Double {
        switch b {
        case .new: c.new
        case .proposed: c.proposed
        case .conflict: c.conflict
        case .ignored: c.ignored
        case .approved: c.approved
        case .absent: c.absent
        }
    }

    private func providerStatus(_ name: String, _ h: DiscoveryQueue.ProviderHealth) -> some View {
        HStack(spacing: 6) {
            Text(name).bold()
            if !h.configured { StatusBadge(text: "Not set up") }
            else if !h.enabled { StatusBadge(text: "Off") }
            else { StatusBadge(text: Fmt.title(h.lastStatus ?? "never synced"), tone: StatusBadge.tone(forStatus: h.lastStatus ?? "")) }
            if let at = h.lastFinishedAt { Text(Fmt.relative(at)).foregroundStyle(.secondary) }
            if let problem = h.problem ?? h.lastError { Text(problem).foregroundStyle(.red).lineLimit(1) }
        }
    }

    private func decide(_ rows: [DiscoveryCandidate], _ decision: String, assetId: ConvexID? = nil, _ reload: @escaping () async -> Void) {
        runner.run {
            for row in rows { try await store.convex.decide(row.id, decision: decision, assetId: assetId) }
            await reload()
        }
    }
}

private struct ApproveCandidateSheet: View {
    @Environment(SessionStore.self) private var store
    let candidate: DiscoveryCandidate
    let done: () -> Void
    @State private var category: ConvexID?
    @State private var tag = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Approve \(candidate.displayName)", action: "Create Asset", disabled: category == nil, runner: runner, submit: {
            try await store.convex.decide(candidate.id, decision: "approve_create", categoryId: category, assetTag: tag.blankAsNil)
            done()
        }) {
            CategoryPicker(title: "Category", selection: $category)
            TextField("Asset tag", text: $tag, prompt: Text("Next tag if empty"))
            LabeledContent("Serial", value: candidate.serialRaw ?? "—")
        }
    }
}

// MARK: - Support

struct SupportView: View {
    @Environment(SessionStore.self) private var store
    @State private var linking = false
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(load: { try await store.convex.supportOverview() }) { overview, reload in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if !overview.connector.enabled {
                        Label("Freshdesk is not connected. An admin can set it up under Integrations.", systemImage: "info.circle").foregroundStyle(.secondary)
                    }
                    if !overview.reviews.isEmpty {
                        Card(title: "Replacement reviews", systemImage: "exclamationmark.triangle") {
                            ForEach(overview.reviews) { review in
                                HStack {
                                    RouteButton("\(review.assetTag) · \(review.assetName)", .asset(review.assetId))
                                    Text("\(review.liveQualifyingTicketCount.whole) tickets").foregroundStyle(.secondary)
                                    Spacer()
                                    if store.can("support.write"), review.status == "open" {
                                        Button("Dismiss") { runner.run { try await store.convex.decideReview(review.id, recommend: false); await reload() } }
                                        Button("Recommend Replacement") { runner.run { try await store.convex.decideReview(review.id, recommend: true); await reload() } }
                                    } else {
                                        StatusBadge(text: Fmt.title(review.status))
                                    }
                                }
                            }
                        }
                    }
                    if !overview.recurringSignals.isEmpty {
                        Card(title: "Recurring issues", systemImage: "repeat") {
                            ForEach(overview.recurringSignals) { s in
                                HStack {
                                    RouteButton("\(s.assetTag) · \(s.assetName)", .asset(s.assetId))
                                    Spacer()
                                    Text("\(s.recurringIncidentCount.whole) \(s.recurringClassification.map(Fmt.title) ?? "") incidents").foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                    Card(title: "Tickets", systemImage: "lifepreserver") {
                        Table(overview.tickets) {
                            TableColumn("Ticket") { t in
                                if let href = t.href, let url = URL(string: href) { Link("#\(t.external.freshdeskTicketId)", destination: url) } else { Text("#\(t.external.freshdeskTicketId)") }
                            }
                            .width(80)
                            TableColumn("Subject") { Text($0.external.subject) }
                            TableColumn("Status") { Text($0.external.status) }.width(80)
                            TableColumn("Opened") { Text(Fmt.date($0.external.openedAt)) }.width(100)
                            TableColumn("Assets") { t in Text(t.itam.links.map(\.assetTag).joined(separator: ", ")) }
                            TableColumn("Type") { t in
                                if store.can("support.write") {
                                    Picker("", selection: Binding(get: { TicketClassification(rawValue: t.itam.classification) ?? .unclassified }, set: { value in
                                        runner.run { try await store.convex.classify(t.id, value); await reload() }
                                    })) {
                                        ForEach(TicketClassification.allCases) { Text($0.label).tag($0) }
                                    }
                                    .labelsHidden()
                                } else {
                                    Text(Fmt.title(t.itam.classification))
                                }
                            }
                            .width(150)
                        }
                        .frame(minHeight: 360)
                    }
                }
                .padding(24)
            }
            .toolbar {
                if store.can("support.write") {
                    ToolbarItem { Button("Link Ticket", systemImage: "link") { linking = true } }
                    ToolbarItem { Button("Sync", systemImage: "arrow.triangle.2.circlepath") { runner.run { try await store.convex.syncFreshdesk(); runner.notice = "Sync started." } } }
                }
            }
            .sheet(isPresented: $linking) { LinkTicketSheet { Task { await reload() } } }
        }
        .runnerAlerts(runner)
    }
}

private struct LinkTicketSheet: View {
    @Environment(SessionStore.self) private var store
    let done: () -> Void
    @State private var ticket = ""
    @State private var subject = ""
    @State private var tag = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Link a Ticket", action: "Link", disabled: ticket.trimmed.isEmpty || tag.trimmed.isEmpty, runner: runner, submit: {
            try await store.convex.linkTicket(ticket: ticket.trimmed, subject: subject.blankAsNil, assetTag: tag.trimmed)
            done()
        }) {
            TextField("Freshdesk ticket number", text: $ticket)
            TextField("Subject", text: $subject)
            TextField("Asset tag", text: $tag)
        }
    }
}

// MARK: - Reports

struct ReportsView: View {
    @Environment(SessionStore.self) private var store
    @State private var tab = 0

    var body: some View {
        VStack(spacing: 0) {
            Picker("", selection: $tab) {
                Text("Reports").tag(0)
                Text("Scheduled").tag(1)
                Text("Audit").tag(2)
            }
            .pickerStyle(.segmented).labelsHidden().padding(10)
            switch tab {
            case 0: ReportRunner()
            case 1: ReportSchedulesView()
            default: AuditLogView()
            }
        }
    }
}

private struct ReportRunner: View {
    @Environment(SessionStore.self) private var store
    @State private var family: ReportFamily = .assets
    @State private var filters = ReportFilters()
    @State private var result: ReportResult?
    @State private var saved: [SavedReport] = []
    @State private var saving = false
    @State private var runner = ActionRunner()

    var body: some View {
        HSplitView {
            Form {
                Picker("Report", selection: $family) { ForEach(ReportFamily.allCases) { Text($0.label).tag($0) } }
                Toggle("Include archived", isOn: Binding(get: { filters.includeArchived ?? false }, set: { filters.includeArchived = $0 }))
                if family == .assets || family == .financial {
                    Picker("Status", selection: $filters.assetStatus) {
                        Text("Any").tag(AssetStatus?.none)
                        ForEach(AssetStatus.allCases) { Text($0.label).tag(AssetStatus?.some($0)) }
                    }
                    Picker("Warranty ending within", selection: $filters.warrantyWithinDays) {
                        Text("Any").tag(Int?.none)
                        ForEach([30, 60, 90, 180, 365], id: \.self) { Text("\($0) days").tag(Int?.some($0)) }
                    }
                }
                LiveLocationPicker(title: "Location", selection: $filters.locationId)
                HStack {
                    Button("Run") { run() }.keyboardShortcut(.defaultAction)
                    Button("Save…") { saving = true }
                }
                if !saved.isEmpty {
                    Section("Saved") {
                        ForEach(saved) { report in
                            HStack {
                                Button(report.name) { family = report.family; filters = report.filters; run() }.buttonStyle(.link)
                                Spacer()
                                Button { runner.run { try await store.convex.removeSavedReport(report.id); await loadSaved() } } label: { Image(systemName: "trash") }.buttonStyle(.borderless)
                            }
                        }
                    }
                }
            }
            .formStyle(.grouped)
            .frame(minWidth: 280, idealWidth: 300, maxWidth: 360)
            Group {
                if let result {
                    VStack(alignment: .leading) {
                        HStack {
                            Text(result.title).font(.title2.weight(.semibold))
                            Spacer()
                            Button("CSV") { export(pdf: false) }
                            Button("PDF") { export(pdf: true) }
                        }
                        ForEach(result.summary, id: \.self) { Text($0).foregroundStyle(.secondary) }
                        if result.capped { Text("Showing the first rows only.").foregroundStyle(.orange) }
                        ReportTable(headers: result.headers, rows: result.rows)
                    }
                    .padding()
                } else {
                    ContentUnavailableView("Run a report", systemImage: "chart.bar", description: Text("Choose a report and filters, then Run."))
                }
            }
            .frame(minWidth: 480, maxWidth: .infinity, maxHeight: .infinity)
        }
        .task { await loadSaved() }
        .sheet(isPresented: $saving) {
            TextPromptSheet(title: "Save Report", label: "Name") { name in
                try await store.convex.saveReport(id: nil, name: name, family: family, filters: filters)
                await loadSaved()
            }
        }
        .runnerAlerts(runner)
    }

    private func loadSaved() async { saved = (try? await store.convex.savedReports()) ?? [] }

    private func run() {
        runner.run { result = try await store.convex.runReport(family, filters) }
    }

    private func export(pdf: Bool) {
        runner.run {
            let doc = try await store.convex.exportReport(family, filters, pdf: pdf)
            let data = pdf ? (Data(base64Encoded: doc.body) ?? Data(doc.body.utf8)) : Data(doc.body.utf8)
            MacFiles.save(data, suggestedName: doc.filename)
        }
    }
}

/// A plain table of string rows with numbered columns.
struct ReportTable: View {
    let headers: [String]
    let rows: [[String]]

    private struct Row: Identifiable { let id: Int; let cells: [String] }

    var body: some View {
        ScrollView([.horizontal, .vertical]) {
            Grid(alignment: .leading, horizontalSpacing: 14, verticalSpacing: 6) {
                GridRow { ForEach(headers.indices, id: \.self) { Text(headers[$0]).bold() } }
                Divider()
                ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                    GridRow { ForEach(row.indices, id: \.self) { Text(row[$0]).textSelection(.enabled) } }
                }
            }
            .padding(8)
        }
        .background(.background.secondary, in: .rect(cornerRadius: 8))
    }
}

nonisolated struct ReportSchedule: Decodable, Identifiable {
    let id: ConvexID
    let name: String
    let kind: String
    let format: String
    let includeArchived: Bool
    let assetStatus: String?
    let frequency: String
    let dayOfWeek: Double?
    let dayOfMonth: Double?
    let hourUtc: Double
    let cadence: String
    let emailOwner: Bool
    let enabled: Bool
    let allowed: Bool
    let nextRunAt: Double?
    let lastRunAt: Double?
    let lastStatus: String?
    let lastError: String?
}

enum ExportKinds {
    static let labels: [(String, String)] = [
        ("assets", "Assets"), ("stock", "Stock"), ("tickets", "Tickets"), ("locations", "Locations"), ("categories", "Categories"),
        ("month_end", "Month-end report"), ("mileage", "Mileage"), ("time_entries", "Time entries"), ("projects", "Projects"),
        ("mileage_report", "My mileage report"), ("time_report", "My time report"),
    ]
    static func label(_ kind: String) -> String { labels.first { $0.0 == kind }?.1 ?? Fmt.title(kind) }
}

private struct ReportSchedulesView: View {
    @Environment(SessionStore.self) private var store
    @State private var editing: EditBox<ReportSchedule?>?
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(load: { () async throws -> [ReportSchedule] in
            struct R: Decodable { let schedules: [ReportSchedule] }
            let r: R = try await store.convex.query("reportSchedules:listMine")
            return r.schedules
        }) { schedules, reload in
            Table(schedules) {
                TableColumn("Name") { Text($0.name) }
                TableColumn("Report") { Text("\(ExportKinds.label($0.kind)) (\($0.format.uppercased()))") }
                TableColumn("When") { Text($0.cadence) }
                TableColumn("Next") { Text(Fmt.dateTime($0.nextRunAt)) }.width(150)
                TableColumn("Last") { s in
                    HStack {
                        Text(Fmt.dateTime(s.lastRunAt))
                        if let st = s.lastStatus { StatusBadge(text: Fmt.title(st), tone: StatusBadge.tone(forStatus: st)) }
                    }
                }
                TableColumn("") { s in
                    HStack {
                        Button("Run Now") { runner.run { try await store.convex.call("mutation", "reportSchedules:runNow", Args(values: ["scheduleId": AnyEncodable(s.id)])); runner.notice = "Started. It will appear under Exports."; await reload() } }
                        Button("Edit") { editing = EditBox(value: s) }
                        Button { runner.run { try await store.convex.call("mutation", "reportSchedules:remove", Args(values: ["scheduleId": AnyEncodable(s.id)])); await reload() } } label: { Image(systemName: "trash") }
                    }
                    .buttonStyle(.borderless)
                }
                .width(200)
            }
            .overlay { if schedules.isEmpty { ContentUnavailableView("No scheduled reports", systemImage: "calendar.badge.clock") } }
            .toolbar { ToolbarItem { Button("New Schedule", systemImage: "plus") { editing = EditBox(value: nil) } } }
            .sheet(item: $editing) { box in ScheduleFormSheet(existing: box.value) { Task { await reload() } } }
        }
        .runnerAlerts(runner)
    }
}

private struct ScheduleFormSheet: View {
    @Environment(SessionStore.self) private var store
    let existing: ReportSchedule?
    let done: () -> Void
    @State private var name = ""
    @State private var kind = "assets"
    @State private var format = "xlsx"
    @State private var includeArchived = false
    @State private var frequency = "weekly"
    @State private var dayOfWeek = 1
    @State private var dayOfMonth = 1
    @State private var hour = 13
    @State private var emailOwner = true
    @State private var enabled = true
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: existing == nil ? "New Schedule" : "Edit Schedule", disabled: name.trimmed.isEmpty, runner: runner, submit: {
            var args = Args()
            args["name"] = name.trimmed
            args["kind"] = kind
            args["format"] = format
            args["includeArchived"] = includeArchived
            args["frequency"] = frequency
            if frequency == "weekly" { args["dayOfWeek"] = dayOfWeek } else { args["dayOfMonth"] = dayOfMonth }
            args["hourUtc"] = hour
            args["emailOwner"] = emailOwner
            if let existing {
                args["scheduleId"] = existing.id
                args["enabled"] = enabled
                try await store.convex.call("mutation", "reportSchedules:update", args)
            } else {
                try await store.convex.call("mutation", "reportSchedules:create", args)
            }
            done()
        }) {
            TextField("Name", text: $name)
            Picker("Report", selection: $kind) { ForEach(ExportKinds.labels, id: \.0) { Text($0.1).tag($0.0) } }
            Picker("Format", selection: $format) { Text("Excel").tag("xlsx"); Text("CSV").tag("csv"); Text("PDF").tag("pdf") }
            Toggle("Include archived", isOn: $includeArchived)
            Picker("Every", selection: $frequency) { Text("Week").tag("weekly"); Text("Month").tag("monthly") }.pickerStyle(.segmented)
            if frequency == "weekly" {
                Picker("On", selection: $dayOfWeek) { ForEach(0..<7, id: \.self) { Text(Calendar.current.weekdaySymbols[$0]).tag($0) } }
            } else {
                Picker("On day", selection: $dayOfMonth) { ForEach(1...28, id: \.self) { Text("\($0)").tag($0) } }
            }
            Picker("Hour (UTC)", selection: $hour) { ForEach(0..<24, id: \.self) { Text(String(format: "%02d:00", $0)).tag($0) } }
            Toggle("Email it to me", isOn: $emailOwner)
            if existing != nil { Toggle("On", isOn: $enabled) }
        }
        .onAppear {
            guard let e = existing else { return }
            name = e.name; kind = e.kind; format = e.format; includeArchived = e.includeArchived; frequency = e.frequency
            dayOfWeek = Int(e.dayOfWeek ?? 1); dayOfMonth = Int(e.dayOfMonth ?? 1); hour = Int(e.hourUtc); emailOwner = e.emailOwner; enabled = e.enabled
        }
    }
}

struct AuditLogView: View {
    @Environment(SessionStore.self) private var store
    @State private var tab = 0
    @State private var search = ""
    @State private var runner = ActionRunner()

    /// `reporting:recoveryHistory`: posture checks against the backup targets.
    struct Recovery: Decodable {
        struct Check: Decodable, Identifiable {
            let id: ConvexID
            let checkedAt: Double
            let posture: String
            let activeAssets: Double
            let archivedAssets: Double
            let attachmentCount: Double
            let attachmentsMissingStorage: Double
            let latestAuditAt: Double?
            let notes: String
        }
        let rpoHours: Double
        let rtoHours: Double
        let checks: [Check]
    }

    var body: some View {
        Loaded(load: { () async throws -> ([AuditEvent], Recovery?) in
            async let events = store.convex.auditLog()
            async let recovery: Recovery? = try? store.convex.query("reporting:recoveryHistory")
            return try await (events, recovery)
        }) { data, reload in
            let (events, recovery) = data
            VStack(spacing: 0) {
                HStack(spacing: 16) {
                    Picker("", selection: $tab) {
                        Text("Audit log").tag(0)
                        Text("Recovery checks").tag(1)
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                    .frame(width: 280)
                    if let recovery {
                        let latest = recovery.checks.first
                        LabeledContent("Posture") {
                            StatusBadge(text: latest.map { Fmt.title($0.posture) } ?? "Never checked", tone: tone(latest?.posture))
                        }
                        LabeledContent("RPO", value: "\(recovery.rpoHours.whole)h")
                        LabeledContent("RTO", value: "\(recovery.rtoHours.whole)h")
                    }
                    Spacer()
                }
                .padding(12)
                .background(.bar)
                if tab == 0 {
                    let term = search.trimmed.lowercased()
                    Table(term.isEmpty ? events : events.filter { "\($0.actorName) \($0.action) \($0.entityTable) \($0.detail)".lowercased().contains(term) }) {
                        TableColumn("When") { Text(Fmt.dateTime($0.createdAt)) }.width(160)
                        TableColumn("Who") { Text($0.actorName) }.width(160)
                        TableColumn("Action") { Text($0.action).monospaced() }.width(200)
                        TableColumn("Record") { Text($0.entityTable) }.width(110)
                        TableColumn("Detail") { Text($0.detail).foregroundStyle(.secondary) }
                    }
                    .searchable(text: $search, prompt: "Person, action, record")
                } else if let recovery {
                    Table(recovery.checks) {
                        TableColumn("Checked") { Text(Fmt.dateTime($0.checkedAt)) }.width(160)
                        TableColumn("Posture") { StatusBadge(text: Fmt.title($0.posture), tone: tone($0.posture)) }.width(90)
                        TableColumn("Assets") { Text("\($0.activeAssets.whole) active, \($0.archivedAssets.whole) archived").monospacedDigit() }
                        TableColumn("Files") { Text("\($0.attachmentCount.whole)\($0.attachmentsMissingStorage > 0 ? ", \($0.attachmentsMissingStorage.whole) missing" : "")").monospacedDigit() }
                        TableColumn("Last audit") { Text(Fmt.dateTime($0.latestAuditAt)) }.width(160)
                        TableColumn("Notes") { Text($0.notes).foregroundStyle(.secondary) }
                    }
                    .overlay {
                        if recovery.checks.isEmpty {
                            ContentUnavailableView("No checks yet", systemImage: "externaldrive.badge.checkmark",
                                                   description: Text("A check records posture against a provisional RPO of \(recovery.rpoHours.whole) hours and RTO of \(recovery.rtoHours.whole) hours."))
                        }
                    }
                }
            }
            .toolbar {
                if recovery != nil {
                    ToolbarItem {
                        Button("Run Recovery Check", systemImage: "externaldrive.badge.checkmark") {
                            runner.run {
                                struct R: Decodable { let posture: String }
                                let r: R = try await store.convex.mutation("reporting:recoveryCheck")
                                runner.notice = "Recovery posture: \(Fmt.title(r.posture))."
                                tab = 1
                                await reload()
                            }
                        }
                    }
                }
            }
        }
        .runnerAlerts(runner)
    }

    private func tone(_ posture: String?) -> StatusBadge.Tone {
        switch posture {
        case "within_rpo": .good
        case "no_activity": .warn
        case "gap": .bad
        default: .neutral
        }
    }
}

// MARK: - Budgets

nonisolated struct BudgetsView_Data: Decodable {
    struct Row: Decodable, Identifiable {
        let key: String
        let costCenter: String
        let currency: String
        let budgetId: ConvexID?
        let budgetMinor: Double?
        let notes: String?
        let actualMinor: Double
        let assetCount: Double
        let remainingMinor: Double?
        var id: String { key }
    }
    struct Unassigned: Decodable, Identifiable { let currency: String; let actualMinor: Double; let assetCount: Double; var id: String { currency } }
    let fiscalYear: Double
    let currentFiscalYear: Double
    let start: Double?
    let end: Double?
    let canEdit: Bool
    let rows: [Row]
    let unassigned: [Unassigned]
    let missingCost: Double
    let capped: Bool
}

struct BudgetsView: View {
    @Environment(SessionStore.self) private var store
    @State private var year: Int?
    @State private var editing: EditBox<BudgetsView_Data.Row?>?
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(id: year ?? 0, load: { () async throws -> BudgetsView_Data in
            var args = Args()
            args["fiscalYear"] = year
            return try await store.convex.query("fiscal:budgets", args)
        }) { data, reload in
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    Button { year = Int(data.fiscalYear) - 1 } label: { Image(systemName: "chevron.left") }
                    Text(verbatim: "Fiscal year \(Int(data.fiscalYear))").font(.headline)
                    Button { year = Int(data.fiscalYear) + 1 } label: { Image(systemName: "chevron.right") }
                    if let s = data.start, let e = data.end { Text("\(Fmt.utcDate(s)) – \(Fmt.utcDate(e - 86_400_000))").foregroundStyle(.secondary) }
                    Spacer()
                    if data.missingCost > 0 { Text("\(data.missingCost.whole) assets have no cost.").foregroundStyle(.orange) }
                }
                .buttonStyle(.borderless)
                .padding(10)
                .background(.bar)
                Table(data.rows) {
                    TableColumn("Cost center") { Text($0.costCenter.isEmpty ? "—" : $0.costCenter) }
                    TableColumn("Budget") { Text(Fmt.money($0.budgetMinor, $0.currency)).monospacedDigit() }
                    TableColumn("Spent") { Text(Fmt.money($0.actualMinor, $0.currency)).monospacedDigit() }
                    TableColumn("Remaining") { row in
                        Text(Fmt.money(row.remainingMinor, row.currency)).monospacedDigit().foregroundStyle((row.remainingMinor ?? 0) < 0 ? .red : .primary)
                    }
                    TableColumn("Assets") { Text($0.assetCount.whole) }.width(60)
                    TableColumn("Notes") { Text($0.notes ?? "").foregroundStyle(.secondary) }
                    TableColumn("") { row in
                        if data.canEdit {
                            HStack {
                                Button("Edit") { editing = EditBox(value: row) }
                                if let id = row.budgetId {
                                    Button { runner.run { try await store.convex.call("mutation", "fiscal:deleteBudget", Args(values: ["budgetId": AnyEncodable(id)])); await reload() } } label: { Image(systemName: "trash") }
                                }
                            }
                            .buttonStyle(.borderless)
                        }
                    }
                    .width(90)
                }
                ForEach(data.unassigned) { u in
                    Text("No cost center: \(Fmt.money(u.actualMinor, u.currency)) across \(u.assetCount.whole) assets").foregroundStyle(.secondary).padding(.horizontal).padding(.vertical, 4)
                }
            }
            .toolbar {
                if data.canEdit { ToolbarItem { Button("Set Budget", systemImage: "plus") { editing = EditBox(value: nil) } } }
            }
            .sheet(item: $editing) { box in BudgetFormSheet(row: box.value, fiscalYear: Int(data.fiscalYear)) { Task { await reload() } } }
        }
        .runnerAlerts(runner)
    }
}

private struct BudgetFormSheet: View {
    @Environment(SessionStore.self) private var store
    let row: BudgetsView_Data.Row?
    let fiscalYear: Int
    let done: () -> Void
    @State private var costCenter = ""
    @State private var amount = ""
    @State private var currency = "USD"
    @State private var notes = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Budget for FY\(fiscalYear)", disabled: costCenter.trimmed.isEmpty || Fmt.minor(from: amount) == nil, runner: runner, submit: {
            var args = Args()
            args["fiscalYear"] = fiscalYear
            args["costCenter"] = costCenter.trimmed
            args["currency"] = currency.trimmed.uppercased()
            args["amountMinor"] = Fmt.minor(from: amount)
            args["notes"] = notes.blankAsNil
            try await store.convex.call("mutation", "fiscal:setBudget", args)
            done()
        }) {
            TextField("Cost center", text: $costCenter).disabled(row != nil)
            HStack {
                TextField("Amount", text: $amount)
                TextField("Currency", text: $currency, prompt: Text("USD")).labelsHidden().frame(width: 70)
            }
            TextField("Notes", text: $notes)
        }
        .onAppear {
            guard let r = row else { return }
            costCenter = r.costCenter; amount = Fmt.major(r.budgetMinor); currency = r.currency; notes = r.notes ?? ""
        }
    }
}

// MARK: - Exports

struct ExportsView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Reloader.self) private var reloader
    @State private var kind = "assets"
    @State private var format = "xlsx"
    @State private var includeArchived = false
    @State private var period = Date()
    @State private var jobs: [ExportJob] = []
    @State private var runner = ActionRunner()

    var body: some View {
        VStack(spacing: 0) {
            Form {
                HStack {
                    Picker("Export", selection: $kind) { ForEach(ExportKinds.labels, id: \.0) { Text($0.1).tag($0.0) } }
                    Picker("Format", selection: $format) { Text("Excel").tag("xlsx"); Text("CSV").tag("csv"); if kind.hasSuffix("_report") || kind == "month_end" { Text("PDF").tag("pdf") } }
                        .frame(width: 180)
                    if kind == "month_end" {
                        DatePicker("Month", selection: $period, displayedComponents: .date).frame(width: 220)
                    } else {
                        Toggle("Include archived", isOn: $includeArchived)
                    }
                    Button("Start Export") {
                        runner.run {
                            var args = Args()
                            args["kind"] = kind
                            args["format"] = format
                            args["includeArchived"] = includeArchived
                            if kind == "month_end" {
                                let c = Calendar.current.dateComponents([.year, .month], from: period)
                                args["period"] = String(format: "%04d-%02d", c.year!, c.month!)
                            }
                            try await store.convex.call("mutation", "dataExports:start", args)
                            await load()
                        }
                    }
                    .buttonStyle(.borderedProminent)
                }
            }
            .formStyle(.grouped)
            .frame(height: 90)
            Table(jobs) {
                TableColumn("File") { Text($0.fileName) }
                TableColumn("Status") { job in
                    HStack {
                        StatusBadge(text: Fmt.title(job.status), tone: StatusBadge.tone(forStatus: job.status))
                        if let e = job.error { Text(e).foregroundStyle(.red).lineLimit(1) }
                    }
                }
                TableColumn("Rows") { Text(Fmt.number($0.rowCount) + ($0.truncated ? "+" : "")) }.width(70)
                TableColumn("Requested") { Text(Fmt.dateTime($0.createdAt)) }.width(160)
                TableColumn("Expires") { Text(Fmt.date($0.expiresAt)) }.width(110)
                TableColumn("") { job in
                    if let url = job.downloadUrl.flatMap(URL.init(string:)) {
                        HStack {
                            Button("Download") { runner.run { try await MacFiles.download(url, suggestedName: job.fileName) } }
                            if job.kind == "month_end", let count = job.invoiceCount, count > 0 {
                                Button("With \(count.whole) Invoices…") { saveWithInvoices(job, report: url) }
                                    .help("Saves the report and an invoices folder into a folder you choose")
                            }
                        }
                    }
                }
                .width(min: 90, ideal: 230)
            }
        }
        .task(id: reloader.tick) { await load() }
        .task {
            // Exports run in the background; refresh while any is running.
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(4))
                if jobs.contains(where: { $0.status == "queued" || $0.status == "running" }) { await load() }
            }
        }
        .runnerAlerts(runner)
    }

    private func load() async { jobs = (try? await store.convex.exportJobs()) ?? jobs }

    /// A month-end report with its invoices (#72): the report and an `invoices/` folder, named as the report's `file` column says.
    private func saveWithInvoices(_ job: ExportJob, report: URL) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = true
        panel.prompt = "Save Here"
        panel.message = "Choose a folder for \(job.fileName) and its invoices."
        guard panel.runModal() == .OK, let base = panel.url else { return }
        let folder = base.appending(path: (job.fileName as NSString).deletingPathExtension, directoryHint: .isDirectory)
        runner.run {
            struct File: Decodable { let path: String; let url: String }
            struct Links: Decodable { let files: [File]; let missing: [String] }
            let links: Links = try await store.convex.query("dataExports:invoiceFiles", Args(values: ["jobId": AnyEncodable(job.id)]))
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let (reportData, _) = try await URLSession.shared.data(from: report)
            try reportData.write(to: folder.appending(path: job.fileName))
            var missing = links.missing
            for file in links.files {
                // Paths come from the server; keep them inside the chosen folder.
                let safe = file.path.split(separator: "/").filter { $0 != ".." && $0 != "." }.joined(separator: "/")
                guard !safe.isEmpty, let url = URL(string: file.url) else { missing.append(file.path); continue }
                do {
                    let (data, response) = try await URLSession.shared.data(from: url)
                    guard (response as? HTTPURLResponse).map({ (200..<300).contains($0.statusCode) }) ?? true else { throw URLError(.badServerResponse) }
                    let target = folder.appending(path: safe)
                    try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
                    try data.write(to: target)
                } catch {
                    missing.append(file.path)
                }
            }
            NSWorkspace.shared.activateFileViewerSelecting([folder])
            if !missing.isEmpty {
                runner.notice = "Saved, but \(missing.count) invoice file\(missing.count == 1 ? "" : "s") couldn't be fetched: \(missing.prefix(5).joined(separator: ", "))\(missing.count > 5 ? "…" : "")."
            }
        }
    }
}

// MARK: - Import

struct ImportView: View {
    @Environment(SessionStore.self) private var store
    @State private var stock = false
    @State private var csv: String?
    @State private var fileName = ""
    @State private var preview: ImportPreview?
    @State private var recent: [ImportRun] = []
    @State private var runner = ActionRunner()

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Picker("", selection: $stock) {
                    if store.can("assets.write") { Text("Assets").tag(false) }
                    if store.can("inventory.write") && store.has("inventory") { Text("Stock").tag(true) }
                }
                .pickerStyle(.segmented).labelsHidden().frame(width: 220)
                Button("Choose CSV…") {
                    guard let url = MacFiles.pick([.commaSeparatedText, .plainText]) else { return }
                    csv = try? String(contentsOf: url, encoding: .utf8)
                    fileName = url.lastPathComponent
                    runPreview()
                }
                Button("Download Template…") { downloadTemplate() }
                    .help("A header row with every column, including your category fields")
                if !fileName.isEmpty { Text(fileName).foregroundStyle(.secondary) }
                Spacer()
                if let preview, preview.ok {
                    Button("Import \(preview.rowCount.whole) Rows") {
                        runner.run {
                            let result = try await store.convex.commitImport(stock: stock, csv: csv ?? "", fileName: fileName)
                            runner.notice = "Created \(result.created.whole), updated \(result.updated.whole), unchanged \(result.unchanged.whole)."
                            self.preview = nil
                            csv = nil
                            fileName = ""
                            recent = (try? await store.convex.recentImports(stock: stock)) ?? []
                        }
                    }
                    .buttonStyle(.borderedProminent)
                }
            }
            Text("Fill in the template, then choose it. Nothing changes until you import; the whole file is applied or none of it.").foregroundStyle(.secondary)
            if let preview {
                HStack(spacing: 20) {
                    LabeledContent("Create", value: preview.created.whole)
                    LabeledContent("Update", value: preview.updated.whole)
                    LabeledContent("Unchanged", value: preview.unchanged.whole)
                }
                if !preview.issues.isEmpty {
                    VStack(alignment: .leading) {
                        ForEach(preview.issues, id: \.self) { issue in
                            Text("Row \(issue.row.map { $0.whole } ?? "–")\(issue.column.map { ", \($0)" } ?? ""): \(issue.message)").foregroundStyle(.red)
                        }
                    }
                }
                Table(preview.rows) {
                    TableColumn("Row") { Text($0.row.whole) }.width(50)
                    TableColumn("Key") { Text($0.key).monospaced() }
                    TableColumn("Action") { Text(Fmt.title($0.action)) }.width(90)
                    TableColumn("Changes") { Text($0.changes.joined(separator: ", ")).foregroundStyle(.secondary) }
                }
            } else {
                Text("Recent imports").font(.headline)
                Table(recent) {
                    TableColumn("When") { Text(Fmt.dateTime($0.createdAt)) }
                    TableColumn("File") { Text($0.fileName ?? "") }
                    TableColumn("By") { Text($0.actorName) }
                    TableColumn("Result") { Text("\($0.created.whole) new, \($0.updated.whole) updated") }
                }
            }
        }
        .padding()
        .navigationTitle("Import CSV")
        .task(id: stock) { recent = (try? await store.convex.recentImports(stock: stock)) ?? [] }
        .onAppear { if !store.can("assets.write") { stock = true } }
        .runnerAlerts(runner)
    }

    /// Same header row as the web (`importTemplateCsv` in shared `csvImport.ts`); keep the lists in step with it.
    private static let assetColumns = ["asset_tag", "name", "category", "status", "condition", "location", "make", "model", "serial", "additional_serials", "purchase_date", "purchase_cost", "currency", "vendor", "warranty_expires", "ownership", "notes"]
    private static let stockColumns = ["sku", "name", "unit", "description", "category", "reorder_point", "location", "quantity"]

    private func downloadTemplate() {
        let kind = stock ? "stock" : "assets"
        runner.run {
            var headers = stock ? Self.stockColumns : Self.assetColumns
            if !stock {
                struct Field: Decodable { let key: String }
                struct R: Decodable { let fields: [Field] }
                let r: R? = try? await store.convex.query("imports:assetTemplateFields")
                headers += Set((r?.fields ?? []).map(\.key)).sorted().map { "field:\($0)" }
            }
            let line = headers.map { $0.contains(where: { ",\"\r\n".contains($0) }) ? "\"\($0.replacingOccurrences(of: "\"", with: "\"\""))\"" : $0 }.joined(separator: ",")
            MacFiles.save(Data((line + "\r\n").utf8), suggestedName: "nidus-\(kind)-template.csv")
        }
    }

    private func runPreview() {
        guard let csv else { return }
        runner.run { preview = try await store.convex.previewImport(stock: stock, csv: csv, fileName: fileName) }
    }
}

// MARK: - Bug reports

nonisolated struct BugReport: Decodable, Identifiable {
    let id: ConvexID
    let title: String
    let details: String
    let expected: String?
    let errorCodes: [String]
    let status: String
    let operatorNote: String?
    let screenshotUrl: String?
    let reporterName: String
    let mine: Bool
    let createdAt: Double
}

struct BugReportsView: View {
    @Environment(SessionStore.self) private var store
    @State private var reporting = false

    var body: some View {
        Loaded(load: { () async throws -> [BugReport] in
            struct R: Decodable { let reports: [BugReport] }
            let r: R = try await store.convex.query("bugReports:listForCompany")
            return r.reports
        }) { reports, reload in
            List(reports) { report in
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(report.title).font(.headline)
                        StatusBadge(text: Fmt.title(report.status), tone: StatusBadge.tone(forStatus: report.status))
                        Spacer()
                        Text("\(report.reporterName) · \(Fmt.date(report.createdAt))").foregroundStyle(.secondary)
                    }
                    Text(report.details).lineLimit(3)
                    if let note = report.operatorNote { Label(note, systemImage: "bubble.left").foregroundStyle(.blue) }
                    if let url = report.screenshotUrl.flatMap(URL.init(string:)) { Link("Screenshot", destination: url) }
                }
                .padding(.vertical, 4)
            }
            .overlay { if reports.isEmpty { ContentUnavailableView("No bug reports", systemImage: "ladybug") } }
            .toolbar { ToolbarItem { Button("Report a Bug", systemImage: "plus") { reporting = true } } }
            .sheet(isPresented: $reporting) { BugReportSheet { Task { await reload() } } }
        }
        .navigationTitle("Bug reports")
    }
}

private struct BugReportSheet: View {
    @Environment(SessionStore.self) private var store
    let done: () -> Void
    @State private var title = ""
    @State private var details = ""
    @State private var expected = ""
    @State private var screenshot: URL?
    @State private var includeErrors = true
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Report a Bug", action: "Send", disabled: title.trimmed.isEmpty || details.trimmed.isEmpty, width: 560, runner: runner, submit: {
            var args = Args()
            args["title"] = title.trimmed
            args["details"] = details.trimmed
            args["expected"] = expected.blankAsNil
            args["includeRecentErrors"] = includeErrors
            args["path"] = "mac-app"
            let info = Bundle.main.infoDictionary
            args["userAgent"] = "Nidus for Mac \(info?["CFBundleShortVersionString"] as? String ?? "") (\(info?["CFBundleVersion"] as? String ?? "")); macOS \(ProcessInfo.processInfo.operatingSystemVersionString)"
            if let screenshot {
                struct U: Decodable { let uploadUrl: String }
                let upload: U = try await store.convex.mutation("bugReports:generateScreenshotUploadUrl")
                args["screenshot"] = try await store.convex.uploadToStorage(upload.uploadUrl, data: try Data(contentsOf: screenshot), contentType: MacFiles.contentType(of: screenshot))
            }
            try await store.convex.call("mutation", "bugReports:submit", args)
            runner.notice = "Thanks. Your report was sent."
            done()
        }) {
            TextField("What went wrong?", text: $title)
            TextField("Details", text: $details, axis: .vertical).lineLimit(4...10)
            TextField("What did you expect?", text: $expected, axis: .vertical)
            Toggle("Include recent error codes", isOn: $includeErrors)
            LabeledContent("Screenshot") {
                HStack {
                    Text(screenshot?.lastPathComponent ?? "None")
                    Button("Choose…") { screenshot = MacFiles.pick([.image]) }
                }
            }
        }
    }
}
