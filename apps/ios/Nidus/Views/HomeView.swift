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

    var body: some View {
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
                    .listRowInsets(EdgeInsets(top: 12, leading: 12, bottom: 12, trailing: 12))
                    .listRowBackground(Color.clear)
                }
            }

            if let tasks = dashboard?.tasks.filter({ $0.count > 0 }), !tasks.isEmpty {
                Section("To do") {
                    ForEach(tasks) { task in
                        if let route = task.route {
                            NavigationLink(value: route) { LabeledContent(task.title, value: task.count.whole) }
                        } else {
                            LabeledContent(task.title, value: task.count.whole)
                        }
                    }
                }
            }

            MyTasksSection()

            if !mine.isEmpty {
                Section("Assigned to you") {
                    ForEach(mine) { item in
                        NavigationLink(value: Route.asset(item.assetId)) {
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
        .navigationTitle(store.access?.company?.brandName ?? "Nidus")
        .refreshable { await load() }
        .task { await load() }
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button { showingAccount = true } label: {
                    BrandMark(company: store.access?.company, theme: store.theme, size: 28)
                }
                .accessibilityLabel("Account")
            }
            if !store.backend.isProduction {
                ToolbarItem(placement: .topBarTrailing) {
                    Text("DEV")
                        .font(.caption.bold())
                        .foregroundStyle(.orange)
                }
            }
            ToolbarItem(placement: .topBarTrailing) { ScanToolbarButton() }
        }
        .sheet(isPresented: $showingAccount) { AccountView() }
        .sheet(item: $signing) { ack in
            AcknowledgmentSheet(acknowledgment: ack) { Task { await load() } }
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
        let (b, a, m) = await (board, acks, assigned)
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
                    Image(systemName: systemImage).foregroundStyle(tint)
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
        .glassEffect(.regular.interactive(), in: .rect(cornerRadius: 16))
        .accessibilityLabel("\(title), \(value.whole)")
        .accessibilityHint("Shows these assets")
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
                NavigationLink(value: Route.inbox) {
                    LabeledContent {
                        if unread > 0 { Text(unread.whole) }
                    } label: {
                        Label("Inbox", systemImage: "tray")
                    }
                }
            }
            if can("inventory.write") || can("assets.write") {
                NavigationLink(value: Route.counts) { Label("Count stock", systemImage: "number.square") }
            }
            if can("discovery.read") {
                NavigationLink(value: Route.discovery(.new)) { Label("Discovery", systemImage: "antenna.radiowaves.left.and.right") }
            }
            if can("support.read") {
                NavigationLink(value: Route.screen(.support)) { Label("Support tickets", systemImage: "lifepreserver") }
            }
        }
        if (store.has("projects") && can("projects.read")) || store.has("mileage") || store.has("timeLog") {
            Section("Projects and field") {
                if store.has("projects") && can("projects.read") {
                    NavigationLink(value: Route.screen(.projects)) { Label("Projects", systemImage: "folder") }
                }
                if store.has("mileage") {
                    NavigationLink(value: Route.screen(.mileage)) { Label("Mileage", systemImage: "car") }
                }
                if store.has("timeLog") {
                    NavigationLink(value: Route.screen(.time)) { Label("Time", systemImage: "clock") }
                }
            }
        }
        if can("assets.read") || can("inventory.read") {
            Section("Catalog") {
                NavigationLink(value: Route.locations) { Label("Locations", systemImage: "mappin.and.ellipse") }
                NavigationLink(value: Route.screen(.categories)) { Label("Categories", systemImage: "square.grid.2x2") }
                if store.has("invoices") {
                    NavigationLink(value: Route.screen(.invoices)) { Label("Invoices", systemImage: "doc.text") }
                }
                NavigationLink(value: Route.screen(.inventoryActivity)) { Label("Counts and discrepancies", systemImage: "checklist") }
            }
        }
        Section("Data") {
            if can("reports.read") {
                NavigationLink(value: Route.screen(.reports)) { Label("Reports", systemImage: "chart.bar.doc.horizontal") }
            }
            if store.has("exports"), can("assets.read") || can("inventory.read") || can("support.read") {
                NavigationLink(value: Route.screen(.exports)) { Label("Exports", systemImage: "square.and.arrow.down.on.square") }
            }
            if store.has("imports"), can("assets.write") || can("inventory.write") {
                NavigationLink(value: Route.screen(.imports)) { Label("Import CSV", systemImage: "square.and.arrow.up.on.square") }
            }
        }
        if can("admin.access") {
            Section {
                NavigationLink(value: Route.screen(.admin)) { Label("Admin", systemImage: "gearshape.2") }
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
