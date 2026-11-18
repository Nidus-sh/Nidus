import AVFoundation
import AppKit
import SwiftUI

// MARK: - Dashboard

/// `reporting:dashboard` with the cards the Mac shows beyond the iOS subset.
nonisolated struct MacDashboard: Decodable {
    struct Integration: Decodable, Identifiable {
        let provider: String
        let enabled: Bool
        let configured: Bool
        let lastStatus: String?
        let lastFinishedAt: Double?
        let lastError: String?
        var id: String { provider }
    }
    struct Financial: Decodable {
        struct Currency: Decodable, Identifiable {
            let currency: String
            let bookValueMinor: Double
            let costMinor: Double
            let assetCount: Double
            var id: String { currency }
        }
        let currencies: [Currency]
        let missingPurchaseData: Double
        let warrantyExpiring30: Double
        let capped: Bool
    }
    let tasks: [Dashboard.Task]
    let assetKpis: Dashboard.AssetKpis?
    let alertSummary: Dashboard.AlertSummary?
    let integrations: [Integration]?
    let financial: Financial?
}

struct DashboardView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator

    private struct Data {
        var dashboard: MacDashboard
        var acknowledgments: [PendingAcknowledgment]
        var mine: [MyAssignment]
        var tasks: [MyTask]
    }

    var body: some View {
        Loaded(load: load) { data, reload in
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    PageHeader(title: "Good \(greeting), \(firstName)", subtitle: store.access?.company?.brandName)
                    if let kpis = data.dashboard.assetKpis {
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 180), spacing: 12)], spacing: 12) {
                            KPI(title: "Active assets", value: kpis.active.whole, systemImage: "shippingbox") { navigator.go(.assets) }
                            KPI(title: "Assigned", value: kpis.assigned.whole, systemImage: "person.crop.circle.badge.checkmark") { navigator.go(.assets) }
                            KPI(title: "In stock", value: kpis.inStock.whole, systemImage: "archivebox") { navigator.go(.assets) }
                            KPI(title: "Missing from source", value: kpis.sourceAbsent.whole, systemImage: "exclamationmark.magnifyingglass") {
                                if store.visible(.discovery) { navigator.go(.discovery) }
                            }
                            if let alerts = data.dashboard.alertSummary {
                                KPI(title: alerts.urgentUnread > 0 ? "Unread (\(alerts.urgentUnread.whole) urgent)" : "Unread alerts", value: alerts.unread.whole, systemImage: "bell") { navigator.go(.inbox) }
                            }
                        }
                    }
                    HStack(alignment: .top, spacing: 16) {
                        VStack(spacing: 16) {
                            if !data.dashboard.tasks.isEmpty {
                                Card(title: "Needs attention", systemImage: "checklist") {
                                    ForEach(data.dashboard.tasks) { task in
                                        HStack {
                                            Text(task.title)
                                            Spacer()
                                            Text(task.count.whole).monospacedDigit().foregroundStyle(.secondary)
                                        }
                                    }
                                }
                            }
                            if !data.acknowledgments.isEmpty {
                                Card(title: "Waiting for your signature", systemImage: "signature") {
                                    ForEach(data.acknowledgments) { ack in
                                        AcknowledgmentRow(ack: ack) { await reload() }
                                    }
                                }
                            }
                            Card(title: "Assigned to you", systemImage: "person.crop.circle") {
                                if data.mine.isEmpty {
                                    Text("Nothing assigned to you.").foregroundStyle(.secondary)
                                }
                                ForEach(data.mine) { item in
                                    HStack {
                                        RouteButton("\(item.assetTag) · \(item.name)", .asset(item.assetId))
                                        Spacer()
                                        Text(Fmt.date(item.assignedAt)).foregroundStyle(.secondary)
                                    }
                                }
                            }
                            if !data.tasks.isEmpty {
                                Card(title: "My project tasks", systemImage: "folder") {
                                    ForEach(data.tasks) { task in
                                        HStack {
                                            RouteButton(task.title, .project(task.projectId))
                                            Spacer()
                                            Text(task.projectName).foregroundStyle(.secondary)
                                        }
                                    }
                                }
                            }
                        }
                        VStack(spacing: 16) {
                            if let financial = data.dashboard.financial {
                                Card(title: "Financial snapshot", systemImage: "banknote") {
                                    ForEach(financial.currencies) { row in
                                        LabeledContent("Book value (\(row.currency))", value: Fmt.money(row.bookValueMinor, row.currency))
                                        LabeledContent("Cost (\(row.assetCount.whole) assets)", value: Fmt.money(row.costMinor, row.currency))
                                    }
                                    LabeledContent("Warranties ending in 30 days", value: financial.warrantyExpiring30.whole)
                                    LabeledContent("Missing purchase data", value: financial.missingPurchaseData.whole)
                                }
                            }
                            if let integrations = data.dashboard.integrations, !integrations.isEmpty {
                                Card(title: "Integrations", systemImage: "puzzlepiece.extension") {
                                    ForEach(integrations) { item in
                                        HStack {
                                            Text(Fmt.title(item.provider))
                                            Spacer()
                                            if !item.configured {
                                                StatusBadge(text: "Not set up")
                                            } else if !item.enabled {
                                                StatusBadge(text: "Off")
                                            } else {
                                                StatusBadge(text: Fmt.title(item.lastStatus ?? "never synced"), tone: StatusBadge.tone(forStatus: item.lastStatus ?? ""))
                                            }
                                        }
                                        if let error = item.lastError { Text(error).font(.caption).foregroundStyle(.red) }
                                    }
                                }
                            }
                        }
                        .frame(width: 340)
                    }
                }
                .padding(24)
            }
        }
    }

    private var firstName: String { store.access?.user?.displayName.split(separator: " ").first.map(String.init) ?? "" }
    private var greeting: String {
        let hour = Calendar.current.component(.hour, from: .now)
        return hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"
    }

    private func load() async throws -> Data {
        async let dashboard: MacDashboard = store.convex.query("reporting:dashboard")
        async let acks = (try? store.convex.pendingAcknowledgments()) ?? []
        async let mine = (try? store.convex.myAssignments()) ?? []
        async let tasks = store.has("projects") ? ((try? await store.convex.myTasks()) ?? []) : []
        return try await Data(dashboard: dashboard, acknowledgments: acks, mine: mine, tasks: tasks)
    }
}

struct AcknowledgmentRow: View {
    @Environment(SessionStore.self) private var store
    let ack: PendingAcknowledgment
    let done: () async -> Void
    @State private var runner = ActionRunner()

    var body: some View {
        HStack {
            RouteButton("\(ack.assetTag) · \(ack.name)", .asset(ack.assetId))
            Spacer()
            Button("Decline") { runner.run { try await store.convex.declineAcknowledgment(ack.id); await done() } }
            Button("Sign") {
                runner.run {
                    try await store.convex.signAcknowledgment(ack.id, signerName: store.access?.user?.displayName ?? "")
                    await done()
                }
            }
            .buttonStyle(.borderedProminent)
        }
        .disabled(runner.busy)
        .runnerAlerts(runner)
    }
}

// MARK: - Inbox

struct InboxView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @Environment(Reloader.self) private var reloader
    @State private var unreadOnly = false
    @State private var items: [InboxNotification] = []
    @State private var cursor: String?
    @State private var done = false
    @State private var selection = Set<ConvexID>()
    @State private var runner = ActionRunner()

    var body: some View {
        Table(items, selection: $selection) {
            TableColumn("") { item in
                Circle().fill(item.isRead ? Color.clear : Color.accentColor).frame(width: 8, height: 8)
            }
            .width(14)
            TableColumn("Alert") { item in
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.title).fontWeight(item.isRead ? .regular : .semibold)
                    Text(item.body).foregroundStyle(.secondary).lineLimit(2)
                }
            }
            TableColumn("Severity") { item in
                StatusBadge(text: Fmt.title(item.severity), tone: item.severity == "urgent" || item.severity == "critical" ? .bad : item.severity == "warning" ? .warn : .info)
            }
            .width(90)
            TableColumn("When") { item in Text(Fmt.relative(item.createdAt)).foregroundStyle(.secondary) }
                .width(130)
        }
        .contextMenu(forSelectionType: ConvexID.self) { ids in
            Button("Open") { if let id = ids.first, let item = items.first(where: { $0.id == id }) { open(item) } }
            Button("Mark as Read") { act(ids) { try await store.convex.markRead($0) } }
            Button("Mark as Unread") { act(ids) { try await store.convex.markUnread($0) } }
            Divider()
            Button("Dismiss") { act(ids) { try await store.convex.dismissNotification($0) } }
        } primaryAction: { ids in
            if let id = ids.first, let item = items.first(where: { $0.id == id }) { open(item) }
        }
        .overlay {
            if items.isEmpty && done { ContentUnavailableView("No alerts", systemImage: "tray", description: Text(unreadOnly ? "You've read everything." : "Alerts for you show up here.")) }
        }
        .safeAreaInset(edge: .bottom) {
            if !done {
                Button("Load More") { Task { await loadMore() } }.padding(8)
            }
        }
        .toolbar {
            ToolbarItem {
                Picker("Show", selection: $unreadOnly) {
                    Text("All").tag(false)
                    Text("Unread").tag(true)
                }
                .pickerStyle(.segmented)
            }
            ToolbarItem {
                Button("Mark All as Read", systemImage: "envelope.open") {
                    runner.run {
                        try await store.convex.markAllRead()
                        await reset()
                    }
                }
            }
        }
        .task(id: "\(unreadOnly)-\(reloader.tick)") { await reset() }
        .runnerAlerts(runner)
    }

    private func open(_ item: InboxNotification) {
        if !item.isRead { Task { try? await store.convex.markRead(item.id) } }
        navigator.open(href: item.href)
    }

    private func act(_ ids: Set<ConvexID>, _ work: @escaping (ConvexID) async throws -> Void) {
        runner.run {
            for id in ids { try await work(id) }
            await reset()
        }
    }

    private func reset() async {
        cursor = nil
        done = false
        items = []
        await loadMore()
        if let count = try? await store.convex.unreadCount() { navigator.unread = Int(count.count) }
    }

    private func loadMore() async {
        do {
            let page = try await store.convex.inbox(unreadOnly: unreadOnly, cursor: cursor)
            items += page.page
            cursor = page.continueCursor
            done = page.isDone
        } catch {
            runner.error = error.localizedDescription
            done = true
        }
    }
}

// MARK: - Scan and find

/// Look up a code: an asset tag, serial, SKU or `LOC:` label. Scan with an iPhone (Continuity Camera) or
/// any camera, or type it; USB and Bluetooth scanners type into the field.
struct ScanView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @State private var code = ""
    @State private var matches: [ScanHit]?
    @State private var error: String?
    @State private var scanner = MacCameraScanner()
    @FocusState private var focused: Bool

    var body: some View {
        ScrollView {
            VStack(spacing: 24) {
                CameraScanPanel(scanner: scanner)
                Divider().frame(maxWidth: 480)
                VStack(spacing: 10) {
                    Text("Or type a code").font(.headline)
                    Text("Asset tag, serial number, stock SKU or location label. A USB or Bluetooth scanner types straight into the field.")
                        .foregroundStyle(.secondary).multilineTextAlignment(.center).frame(maxWidth: 460)
                    TextField("Code", text: $code)
                        .textFieldStyle(.roundedBorder)
                        .font(.title3.monospaced())
                        .frame(width: 420)
                        .focused($focused)
                        .onSubmit { Task { await lookUp(code) } }
                }
                if let error { Text(error).foregroundStyle(.red) }
                if let matches {
                    if matches.isEmpty {
                        Text("Nothing matches \(code).").foregroundStyle(.secondary)
                    } else {
                        VStack(alignment: .leading) {
                            ForEach(matches) { match in
                                Button { navigator.open(match.macRoute) } label: { Label(match.title, systemImage: match.symbol) }
                                    .buttonStyle(.link)
                            }
                        }
                    }
                }
            }
            .padding(32)
            .frame(maxWidth: .infinity)
        }
        .onAppear {
            focused = true
            scanner.onCode = { value in
                code = value
                NSSound(named: "Tink")?.play()
                Task { await lookUp(value) }
            }
            // Start straight away when an iPhone or camera is ready and access was already given.
            if AVCaptureDevice.authorizationStatus(for: .video) == .authorized, !scanner.cameras.isEmpty { scanner.start() }
        }
        .onDisappear { scanner.stop() }
    }

    private func lookUp(_ raw: String) async {
        error = nil
        let normalized = ScanCode.normalize(raw)
        guard !normalized.isEmpty else { return }
        do {
            let hits = try await store.convex.identify(normalized)
            if hits.count == 1 {
                scanner.stop()
                navigator.open(hits[0].macRoute)
                code = ""
                matches = nil
            } else {
                matches = hits
            }
        } catch {
            self.error = error.localizedDescription
        }
    }
}

extension ScanHit {
    var macRoute: MacRoute {
        switch self {
        case let .asset(id, _, _): .asset(id)
        case let .stock(id, _, _): .stock(id)
        case let .location(id, _, _): .location(id)
        }
    }

    var title: String {
        switch self {
        case let .asset(_, tag, name): "\(tag) · \(name)"
        case let .stock(_, sku, name): "\(sku) · \(name)"
        case let .location(_, code, name): "\(code) · \(name)"
        }
    }

    var symbol: String {
        switch self {
        case .asset: "shippingbox"
        case .stock: "archivebox"
        case .location: "mappin.and.ellipse"
        }
    }
}

/// ⌘K: find a record by code, an asset by name, or a person.
struct QuickFind: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var hits: [ScanHit] = []
    @State private var assets: [AssetSummary] = []
    @State private var people: [Recipient] = []
    @FocusState private var focused: Bool

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField("Find assets, stock, locations and people", text: $text)
                    .textFieldStyle(.plain)
                    .font(.title3)
                    .focused($focused)
                    .onSubmit { openFirst() }
            }
            .padding(14)
            Divider()
            List {
                if !hits.isEmpty {
                    Section("Codes") { ForEach(hits) { hit in row(hit.title, hit.symbol) { open(hit.macRoute) } } }
                }
                if !assets.isEmpty {
                    Section("Assets") {
                        ForEach(assets) { asset in row("\(asset.assetTag) · \(asset.name)", "shippingbox") { open(.asset(asset.id)) } }
                    }
                }
                if !people.isEmpty {
                    Section("People") {
                        ForEach(people) { person in
                            row(person.displayName + (person.email.map { " · \($0)" } ?? ""), "person") { open(person.route) }
                        }
                    }
                }
            }
            .listStyle(.inset)
        }
        .frame(width: 600, height: 420)
        .onAppear { focused = true }
        .onExitCommand { dismiss() }
        .task(id: text) {
            let term = text.trimmed
            guard term.count >= 2 else { hits = []; assets = []; people = []; return }
            try? await Task.sleep(for: .milliseconds(200))
            async let h = (try? store.convex.identify(ScanCode.normalize(term))) ?? []
            async let a = store.can("assets.read") ? ((try? await store.convex.assets(query: term, status: nil, includeArchived: false, cursor: nil).page) ?? []) : []
            async let p = store.can("people.read") ? ((try? await store.convex.recipients(term, limit: 8).recipients) ?? []) : []
            (hits, assets, people) = await (h, Array(a.prefix(8)), p)
        }
    }

    private func row(_ title: String, _ symbol: String, action: @escaping () -> Void) -> some View {
        Button(action: action) { Label(title, systemImage: symbol).frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect) }
            .buttonStyle(.plain)
    }

    private func open(_ route: MacRoute) {
        navigator.open(route)
        dismiss()
    }

    private func openFirst() {
        if let hit = hits.first { open(hit.macRoute) } else if let asset = assets.first { open(.asset(asset.id)) } else if let person = people.first { open(person.route) }
    }
}

extension Recipient {
    var route: MacRoute {
        if let userId { return .account(userId: userId, personId: personId) }
        return .directoryPerson(personId ?? key)
    }
}

// MARK: - Billing banner

struct MacBillingBanner: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @State private var payment: PaymentNotice?
    @State private var cap: CapNotice?
    @State private var trial: TrialNotice?
    @State private var dismissed: String?

    private var notice: (key: String, text: String, urgent: Bool, dismissable: Bool)? {
        if let payment {
            return ("payment", payment.source == "apple"
                ? "Your last App Store renewal did not go through. Everything keeps working while Apple retries."
                : "Your last payment did not go through. Everything keeps working while Stripe retries.", true, false)
        }
        if let cap, let limit = cap.cap, cap.level == "grace" || cap.level == "over" {
            return ("cap:\(cap.level)", "\(cap.count.whole) assets on a \(limit.whole) limit. Asset work carries on; please upgrade to stay within your plan.", true, false)
        }
        if let trial {
            let urgent = trial.trialEndsAt - Date().timeIntervalSince1970 * 1000 <= 3 * 86_400_000
            return ("trial:\(trial.trialEndsAt)", "\(trial.planLabel) trial ends \(Fmt.date(trial.trialEndsAt)). Choose a plan to keep your limits.", urgent, !urgent)
        }
        if let cap, let limit = cap.cap, cap.level == "near" {
            return ("cap:near", "\(cap.count.whole) of \(limit.whole) assets on the \(cap.planLabel ?? "current") plan.", false, true)
        }
        return nil
    }

    var body: some View {
        Group {
            if let notice, notice.key != dismissed {
                HStack {
                    Image(systemName: notice.urgent ? "exclamationmark.triangle.fill" : "sparkles").foregroundStyle(notice.urgent ? .orange : Color.accentColor)
                    Text(notice.text).font(.callout)
                    Spacer()
                    if store.can("admin.access") { Button("Open Billing") { navigator.go(.billing) } }
                    if notice.dismissable {
                        Button { dismissed = notice.key } label: { Image(systemName: "xmark") }.buttonStyle(.borderless)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
                .background(notice.urgent ? AnyShapeStyle(Color.orange.opacity(0.12)) : AnyShapeStyle(.bar))
                .overlay(alignment: .bottom) { Divider() }
            }
        }
        .task(id: store.access?.company?.slug) {
            guard !store.isDemo else { return }
            async let p = try? store.convex.paymentNotice()
            async let c = try? store.convex.capNotice()
            async let t = try? store.convex.trialNotice()
            let (pv, cv, tv) = await (p, c, t)
            payment = pv ?? nil
            cap = cv ?? nil
            trial = tv ?? nil
        }
    }
}
