import SwiftUI

/// Signed-in landing screen: what needs you, your equipment, and company numbers.
struct HomeView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Router.self) private var router
    @Environment(\.brand) private var brand
    @State private var dashboard: Dashboard?
    @State private var acknowledgments: [PendingAcknowledgment] = []
    @State private var mine: [MyAssignment] = []
    @State private var loadError: String?
    @State private var showingAccount = false
    @State private var signing: PendingAcknowledgment?
    @State private var myTasks: [MyTask] = []
    @Environment(\.wideShell) private var wide

    var body: some View {
        Group {
            if wide { dashboardGrid } else { list }
        }
        .navigationTitle(store.access?.company?.brandName ?? "Nidus")
        .refreshable { await load() }
        .task { await load() }
        .toolbar {
            // The sidebar already has the account button in the wide layout.
            if !wide {
                ToolbarItem(placement: .topBarLeading) {
                    Button { showingAccount = true } label: {
                        BrandMark(company: store.access?.company, theme: store.theme, size: 28)
                    }
                    .accessibilityLabel("Account")
                }
            }
            // The sidebar already shows DEV in the wide layout.
            if !wide {
                if !store.backend.isProduction {
                    ToolbarItem(placement: .topBarTrailing) {
                        Text("DEV")
                            .font(.caption.bold())
                            .foregroundStyle(.orange)
                    }
                }
            }
            ScanToolbarItem()
        }
        .sheet(isPresented: $showingAccount) { AccountView() }
        .sheet(item: $signing) { ack in
            AcknowledgmentSheet(acknowledgment: ack) { Task { await load() } }
        }
    }

    /// The phone layout: one list, with every module at the bottom.
    private var list: some View {
        List {
            if let error = store.accessError {
                Section {
                    Label(error, systemImage: "exclamationmark.triangle.fill")
                        .foregroundStyle(.orange)
                    Button("Try again") { Task { await store.loadAccess() } }
                }
            }

            if let status = store.access?.status, status != .allowed {
                Section {
                    ContentUnavailableView(
                        status == .pending ? "Checking your access" : "No access yet",
                        systemImage: "lock",
                        description: Text("Ask your Nidus administrator to give you a role, then pull to refresh.")
                    )
                }
            }

            ErrorSection(message: loadError)

            if !acknowledgments.isEmpty {
                Section("Waiting for your signature") {
                    ForEach(acknowledgments) { ack in
                        Button { signing = ack } label: {
                            LabeledContent {
                                Image(systemName: "signature").foregroundStyle(.tint)
                            } label: {
                                Text(ack.name)
                                Text("\(ack.assetTag) · requested \(ack.requestedAt.date, format: .relative(presentation: .named))")
                            }
                        }
                        .tint(.primary)
                    }
                }
            }

            if let kpis = dashboard?.assetKpis {
                Section("Assets") {
                    // Two across on a phone, all four in one row when there is room.
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 12) {
                        kpiTiles(kpis)
                    }
                    // No side insets, so the tiles line up with the cards below.
                    .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                    .listRowBackground(Color.clear)
                }
            }

            if let tasks = dashboard?.tasks.filter({ $0.count > 0 }), !tasks.isEmpty {
                Section("To do") {
                    ForEach(tasks) { task in
                        if let route = task.route {
                            RouteLink(route) { LabeledContent(task.title, value: task.count.whole) }
                        } else {
                            LabeledContent(task.title, value: task.count.whole)
                        }
                    }
                }
            }

            MyTasksSection()
            WorkSummarySection()

            if let integrations = dashboard?.openIntegrations, !integrations.isEmpty {
                Section("Integrations") {
                    ForEach(integrations) { item in
                        VStack(alignment: .leading, spacing: 2) {
                            LabeledContent(item.name) {
                                Text(item.statusText).foregroundStyle(item.lastStatus == "failed" ? .red : .secondary)
                            }
                            if item.lastStatus == "failed", let error = item.lastError {
                                Text(error).font(.caption).foregroundStyle(.red).lineLimit(2)
                            }
                        }
                    }
                }
            }

            if !mine.isEmpty {
                Section("Assigned to you") {
                    ForEach(mine) { item in
                        RouteLink(Route.asset(item.assetId)) {
                            VStack(alignment: .leading) {
                                Text(item.name)
                                Text(item.assetTag).font(.caption).foregroundStyle(.secondary).monospaced()
                            }
                        }
                    }
                }
            }

            ModuleSections(unread: dashboard?.alertSummary?.unread ?? 0)
        }
    }

    /// The wide layout: a dashboard of cards that uses the whole width. The
    /// modules are in the sidebar, so they are not repeated here.
    private var dashboardGrid: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                if let error = store.accessError {
                    DashboardCard(title: "Access", systemImage: "exclamationmark.triangle.fill", tint: .orange) {
                        Text(error).foregroundStyle(.secondary)
                        Button("Try again") { Task { await store.loadAccess() } }
                            .buttonStyle(.glass)
                    }
                }
                if let status = store.access?.status, status != .allowed {
                    ContentUnavailableView(
                        status == .pending ? "Checking your access" : "No access yet",
                        systemImage: "lock",
                        description: Text("Ask your Nidus administrator to give you a role, then pull to refresh.")
                    )
                }
                if let loadError {
                    Label(loadError, systemImage: "exclamationmark.triangle.fill").foregroundStyle(.red)
                }

                if let kpis = dashboard?.assetKpis {
                    // Always one row of four in the wide layout.
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 16), count: 4), spacing: 16) {
                        kpiTiles(kpis)
                    }
                }

                LazyVGrid(columns: [GridItem(.adaptive(minimum: 340), spacing: 16, alignment: .top)], alignment: .leading, spacing: 16) {
                    if !acknowledgments.isEmpty {
                        DashboardCard(title: "Waiting for your signature", systemImage: "signature", count: acknowledgments.count) {
                            ForEach(acknowledgments) { ack in
                                DashboardRow(title: ack.name, subtitle: "\(ack.assetTag) · requested \(ack.requestedAt.date.formatted(.relative(presentation: .named)))", systemImage: "signature") {
                                    signing = ack
                                }
                            }
                        }
                    }

                    if let tasks = dashboard?.tasks.filter({ $0.count > 0 }), !tasks.isEmpty {
                        DashboardCard(title: "To do", systemImage: "checklist") {
                            ForEach(tasks) { task in
                                DashboardRow(title: task.title, value: task.count.whole) {
                                    if let route = task.route { router.open(route) }
                                }
                                .disabled(task.route == nil)
                            }
                        }
                    }

                    if !myTasks.isEmpty {
                        DashboardCard(title: "My tasks", systemImage: "checkmark.circle", count: myTasks.count) {
                            ForEach(myTasks.prefix(8)) { task in
                                DashboardRow(title: task.title, subtitle: [task.projectName, Day.label(task.dueDay)].compactMap { $0 }.joined(separator: " · ")) {
                                    router.open(.project(task.projectId))
                                }
                            }
                        }
                    }

                    if !mine.isEmpty {
                        DashboardCard(title: "Assigned to you", systemImage: "person.crop.square", count: mine.count) {
                            ForEach(mine.prefix(8)) { item in
                                DashboardRow(title: item.name, subtitle: item.assetTag, monospacedSubtitle: true) {
                                    router.open(.asset(item.assetId))
                                }
                            }
                        }
                    }

                    if !router.recents.viewed.isEmpty {
                        DashboardCard(title: "Recently viewed", systemImage: "clock.arrow.circlepath") {
                            ForEach(router.recents.viewed.prefix(6)) { item in
                                DashboardRow(title: item.title, subtitle: item.subtitle, monospacedSubtitle: true, systemImage: item.systemImage) {
                                    router.open(item.route)
                                }
                            }
                        }
                    }

                    if let integrations = dashboard?.openIntegrations, !integrations.isEmpty {
                        DashboardCard(title: "Integrations", systemImage: "puzzlepiece.extension") {
                            ForEach(integrations) { item in
                                DashboardRow(title: item.name, subtitle: item.lastStatus == "failed" ? item.lastError : nil, value: item.statusText) {
                                    router.go(.discovery)
                                }
                                .disabled(item.provider == "freshdesk" || !store.can("discovery.read"))
                            }
                        }
                    }

                    DashboardCard(title: "Quick actions", systemImage: "bolt") {
                        DashboardRow(title: "Scan a label", systemImage: "barcode.viewfinder") { router.scan() }
                        if store.can("notifications.read") {
                            let unread = dashboard?.alertSummary?.unread ?? 0
                            DashboardRow(title: "Inbox", value: unread > 0 ? unread.whole : nil, systemImage: "tray") { router.go(.inbox) }
                        }
                        if store.can("inventory.write") || store.can("assets.write") {
                            DashboardRow(title: "Count stock", systemImage: "number.square") { router.go(.counts) }
                        }
                        if store.can("discovery.read") {
                            DashboardRow(title: "Review discovered devices", systemImage: "antenna.radiowaves.left.and.right") { router.go(.discovery) }
                        }
                    }
                }
            }
            .padding(.vertical)
        }
        // Wider than the readable column: cards flow into as many columns as fit.
        .contentMargins(.horizontal, 24, for: .scrollContent)
        .background(Color(.systemGroupedBackground))
    }

    @ViewBuilder private func kpiTiles(_ kpis: Dashboard.AssetKpis) -> some View {
        KpiTile(title: "Active", value: kpis.active, systemImage: "laptopcomputer", tint: brand.highlight) {
            router.showAssets(status: nil)
        }
        KpiTile(title: "Assigned", value: kpis.assigned, systemImage: "person.fill.checkmark", tint: brand.highlight) {
            router.showAssets(status: .assigned)
        }
        KpiTile(title: "In stock", value: kpis.inStock, systemImage: "shippingbox.fill", tint: brand.highlight) {
            router.showAssets(status: .inStock)
        }
        KpiTile(title: "Missing from source", value: kpis.sourceAbsent, systemImage: "questionmark.circle", tint: .orange) {
            // Discovery's "Missing" bucket lists the devices a source stopped reporting.
            if store.can("discovery.read") { router.open(.discovery(.absent)) } else { router.showAssets(status: nil) }
        }
    }

    private func load() async {
        loadError = nil
        await store.loadModules()
        let convex = store.convex
        let canAck = store.can("acknowledgments.respond")
        async let board = try? convex.dashboard()
        async let acks = canAck ? (try? convex.pendingAcknowledgments()) ?? [] : []
        async let assigned = (try? convex.myAssignments()) ?? []
        let wantsTasks = store.has("projects") && store.has("projectTasks")
        async let tasks = wantsTasks ? (try? await convex.myTasks()) ?? [] : []
        let (b, a, m, t) = await (board, acks, assigned, tasks)
        myTasks = t
        dashboard = b
        acknowledgments = a
        mine = m
        if b == nil, store.access?.status == .allowed {
            loadError = "Some of your dashboard did not load. Pull to refresh."
        }
    }
}

private struct KpiTile: View {
    let title: String
    let value: Double
    let systemImage: String
    let tint: Color
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    // A fixed height, so tall and short symbols give tiles the same height.
                    Image(systemName: systemImage).foregroundStyle(tint).frame(height: 22)
                    Spacer()
                    Image(systemName: "chevron.right")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.tertiary)
                }
                Text(value.whole).font(.title2.bold()).contentTransition(.numericText())
                Text(title).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(12)
            .contentShape(.rect(cornerRadius: 16))
        }
        .buttonStyle(.plain)
        // Content, not a control: the same card fill as the list rows below.
        .background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 16))
        .accessibilityLabel("\(title), \(value.whole)")
        .accessibilityHint("Shows these assets")
    }
}

/// A titled card on the wide Home dashboard.
private struct DashboardCard<Content: View>: View {
    let title: String
    let systemImage: String
    var count: Int?
    var tint: Color?
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Label(title, systemImage: systemImage)
                    .font(.headline)
                    .foregroundStyle(tint ?? .primary)
                Spacer()
                if let count { Text(count.formatted()).font(.subheadline).foregroundStyle(.secondary) }
            }
            .padding(.bottom, 6)
            content
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 20))
    }
}

/// One tappable row in a dashboard card.
private struct DashboardRow: View {
    let title: String
    var subtitle: String?
    var monospacedSubtitle = false
    var value: String?
    var systemImage: String?
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                if let systemImage {
                    Image(systemName: systemImage)
                        .foregroundStyle(.tint)
                        .frame(width: 24)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).lineLimit(1)
                    if let subtitle {
                        Text(subtitle)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .monospaced(monospacedSubtitle)
                            .lineLimit(1)
                    }
                }
                Spacer(minLength: 8)
                if let value { Text(value).foregroundStyle(.secondary).monospacedDigit() }
                Image(systemName: "chevron.right")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.tertiary)
            }
            .padding(.vertical, 8)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .hoverEffect(.highlight)
    }
}

/// Sign or decline an equipment handoff, with a typed name.
struct AcknowledgmentSheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let acknowledgment: PendingAcknowledgment
    var done: () -> Void
    @State private var name = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    LabeledContent("Asset", value: acknowledgment.name)
                    LabeledContent("Tag", value: acknowledgment.assetTag)
                } footer: {
                    Text("By signing you confirm you received this equipment and will look after it under your company's policy.")
                }
                Section("Your name") {
                    TextField("Full name", text: $name)
                        .textContentType(.name)
                }
                ErrorSection(message: error)
                Section {
                    Button("Decline", role: .destructive) { Task { await run { try await store.convex.declineAcknowledgment(acknowledgment.id) } } }
                }
            }
            .disabled(busy)
            .navigationTitle("Acknowledge")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Sign", role: .confirm) {
                        Task { await run { try await store.convex.signAcknowledgment(acknowledgment.id, signerName: name) } }
                    }
                    .disabled(name.nilIfBlank == nil)
                }
            }
            .onAppear { name = store.access?.user?.displayName ?? "" }
            .avoidsDuoKeyboard()
        }
    }

    private func run(_ action: () async throws -> Void) async {
        busy = true
        defer { busy = false }
        do {
            try await action()
            done()
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// Every module the person can open, grouped like the web sidebar.
struct ModuleSections: View {
    @Environment(SessionStore.self) private var store
    var unread: Double = 0

    var body: some View {
        let can = store.can
        Section("Work") {
            if can("notifications.read") {
                RouteLink(Route.inbox) {
                    LabeledContent {
                        if unread > 0 { Text(unread.whole) }
                    } label: {
                        Label("Inbox", systemImage: "tray")
                    }
                }
            }
            if can("inventory.write") || can("assets.write") {
                RouteLink(Route.counts) { Label("Count stock", systemImage: "number.square") }
            }
            if can("discovery.read") {
                RouteLink(Route.discovery(.new)) { Label("Discovery", systemImage: "antenna.radiowaves.left.and.right") }
            }
            if can("support.read") {
                RouteLink(Route.screen(.support)) { Label("Support tickets", systemImage: "lifepreserver") }
            }
            if store.has("receipts"), can("people.read") || can("acknowledgments.respond") {
                RouteLink(Route.screen(.receipts)) { Label("Receipts", systemImage: "signature") }
            }
        }
        if (store.has("projects") && can("projects.read")) || store.has("mileage") || store.has("timeLog") {
            Section("Projects and field") {
                if store.has("projects") && can("projects.read") {
                    RouteLink(Route.screen(.projects)) { Label("Projects", systemImage: "folder") }
                }
                if store.has("mileage") {
                    RouteLink(Route.screen(.mileage)) { Label("Mileage", systemImage: "car") }
                    // One tap to start tracking a drive (#96); while one runs, the banner above shows it.
                    if TripTracker.shared.phase == .idle || TripTracker.shared.phase == .denied {
                        Button {
                            TripTracker.shared.start(unit: TripTracker.shared.defaultUnit)
                        } label: {
                            Label("Start a GPS trip", systemImage: "location.circle")
                        }
                    }
                }
                if store.has("timeLog") {
                    RouteLink(Route.screen(.time)) { Label("Time", systemImage: "clock") }
                }
            }
        }
        if can("assets.read") || can("inventory.read") {
            Section("Catalog") {
                RouteLink(Route.locations) { Label("Locations", systemImage: "mappin.and.ellipse") }
                RouteLink(Route.screen(.categories)) { Label("Categories", systemImage: "square.grid.2x2") }
                if store.has("invoices") {
                    RouteLink(Route.screen(.invoices)) { Label("Invoices", systemImage: "doc.text") }
                }
                RouteLink(Route.screen(.inventoryActivity)) { Label("Counts and discrepancies", systemImage: "checklist") }
            }
        }
        Section("Data") {
            if can("reports.read") {
                RouteLink(Route.screen(.reports)) { Label("Reports", systemImage: "chart.bar.doc.horizontal") }
            }
            if store.has("exports"), can("assets.read") || can("inventory.read") || can("support.read") {
                RouteLink(Route.screen(.exports)) { Label("Exports", systemImage: "square.and.arrow.down.on.square") }
            }
            if store.has("imports"), can("assets.write") || can("inventory.write") {
                RouteLink(Route.screen(.imports)) { Label("Import CSV", systemImage: "square.and.arrow.up.on.square") }
            }
        }
        if can("admin.access") {
            Section {
                RouteLink(Route.screen(.admin)) { Label("Admin", systemImage: "gearshape.2") }
            }
        }
    }
}

extension Dashboard.Task {
    /// Where each to-do opens, matching the web's `href` for the same key.
    var route: Route? {
        switch key {
        case "discovery": .discovery(.new)
        case "discrepancies": .screen(.inventoryActivity)
        case "reviews": .screen(.support)
        default: nil
        }
    }
}

/// Approvals waiting and projects over budget (web `ProjectWorkCards`).
struct WorkSummarySection: View {
    @Environment(SessionStore.self) private var store
    @State private var waiting: Double = 0
    @State private var overBudget: [OverBudget] = []

    struct OverBudget: Decodable, Identifiable {
        let id: ConvexID
        let name: String
        let spentMinor: Double
        let budgetMinor: Double
        let currency: String
    }

    var body: some View {
        Group {
            if waiting > 0 {
                Section("Waiting for your approval") {
                    RouteLink(Route.screen(.mileage)) {
                        LabeledContent("Trips and time submitted", value: "\(waiting.whole)\(waiting >= 100 ? "+" : "")")
                    }
                }
            }
            if !overBudget.isEmpty {
                Section("Projects over budget") {
                    ForEach(overBudget.prefix(8)) { project in
                        RouteLink(Route.project(project.id)) {
                            LabeledContent(project.name) {
                                Text("\((project.spentMinor / 100).formatted(.currency(code: project.currency))) of \((project.budgetMinor / 100).formatted(.currency(code: project.currency)))")
                                    .foregroundStyle(.red)
                            }
                        }
                    }
                }
            }
        }
        .task {
            if store.has("approvals") {
                struct R: Decodable { let count: Double }
                waiting = ((try? await store.convex.query("approvals:waiting")) as R?)?.count ?? 0
            }
            if store.has("projectCosts") {
                struct R: Decodable { let projects: [OverBudget] }
                overBudget = ((try? await store.convex.query("projects:overBudget")) as R?)?.projects ?? []
            }
        }
    }
}
