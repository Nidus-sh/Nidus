import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

// MARK: - Discovery

struct DiscoveryView: View {
    @Environment(SessionStore.self) private var store
    @State private var bucket: DiscoveryBucket

    init(bucket: DiscoveryBucket = .new) {
        _bucket = State(initialValue: bucket)
    }
    @State private var queue: DiscoveryQueue?
    @State private var runner = FormRunner()
    @State private var approving: DiscoveryCandidate?
    @State private var syncing = false

    var body: some View {
        List {
            Section {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(DiscoveryBucket.allCases) { item in
                            FilterChip(title: item.label, count: count(item), selected: bucket == item) { bucket = item }
                        }
                    }
                    .padding(.horizontal)
                }
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
            }
            ErrorSection(message: runner.error)
            if let notice = runner.notice { Section { Label(notice, systemImage: "checkmark.circle") } }
            if let health = queue?.health, store.can("admin.access"), !health.sources.isEmpty {
                Section("Sources") {
                    ForEach(health.sources, id: \.provider) { source in
                        ProviderStatusRow(name: source.name, health: source.health)
                    }
                }
            }
            ForEach(queue?.candidates ?? []) { device in
                RouteLink(Route.discoveryDevice(device)) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(device.displayName).font(.body.weight(.medium))
                        Spacer()
                        Text(DeviceSourceName.label(device.source)).font(.caption).foregroundStyle(.secondary)
                    }
                    Text([device.manufacturer, device.model, device.serialRaw].compactMap { $0 }.joined(separator: " · "))
                        .font(.caption).foregroundStyle(.secondary)
                    if let tag = device.proposedAssetTag {
                        Label("Matches \(tag) \(device.proposedAssetName ?? "")", systemImage: "link")
                            .font(.caption).foregroundStyle(.tint)
                    }
                    if let flags = device.conflictFlags, !flags.isEmpty {
                        Label(flags.map { $0.replacingOccurrences(of: "_", with: " ") }.joined(separator: ", "), systemImage: "exclamationmark.triangle")
                            .font(.caption).foregroundStyle(.orange)
                    }
                    if device.linkedAssetId != nil {
                        Label("Linked to an asset", systemImage: "checkmark.circle")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                }
                }
                .swipeActions(edge: .trailing) {
                    if store.can("discovery.approve") {
                        if device.status == "ignored" {
                            Button("Reopen") { Task { await act { try await store.convex.reopenCandidate(device.id) } } }.tint(.blue)
                        } else if device.status != "approved" {
                            Button("Ignore") { Task { await act { try await store.convex.decide(device.id, decision: "ignore") } } }.tint(.gray)
                            Button("Approve") { approving = device }.tint(.green)
                        }
                    }
                }
            }
        }
        .overlay {
            if queue?.candidates.isEmpty == true { ContentUnavailableView("Nothing in \(bucket.label)", systemImage: "antenna.radiowaves.left.and.right") }
            else if queue == nil, runner.error == nil { ProgressView() }
        }
        .navigationTitle("Discovery")
        .task(id: bucket) {
            await load()
        }
        .refreshable { await load() }
        .toolbar {
            if (store.can("admin.access") && !(queue?.health?.sources.isEmpty ?? true))
                || (queue?.sampleSyncAllowed == true && store.can("discovery.approve")) {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu("Sync", systemImage: "arrow.triangle.2.circlepath") {
                        if store.can("admin.access") {
                            // Only sources that are turned on and set up.
                            ForEach(queue?.health?.sources ?? [], id: \.provider) { source in
                                syncButton(source.provider, name: source.name, health: source.health)
                            }
                        }
                        if queue?.sampleSyncAllowed == true, store.can("discovery.approve") {
                            Divider()
                            Button("Load sample devices", systemImage: "wand.and.stars") {
                                Task { await act({ try await store.convex.loadDiscoverySample() }, notice: "Sample devices loaded.") }
                            }
                        }
                    }
                    .disabled(syncing)
                }
            }
        }
        .sheet(item: $approving) { device in
            ApproveDeviceSheet(device: device) { Task { await load() } }
        }
    }

    private func count(_ bucket: DiscoveryBucket) -> Double? {
        guard let counts = queue?.counts else { return nil }
        switch bucket {
        case .new: return counts.new
        case .proposed: return counts.proposed
        case .conflict: return counts.conflict
        case .ignored: return counts.ignored
        case .approved: return counts.approved
        case .absent: return counts.absent
        }
    }

    private func load() async {
        await runner.run { queue = try await store.convex.discoveryQueue(bucket, search: "") }
    }

    /// A provider that isn't set up is still listed, disabled, so it's clear why it can't sync.
    @ViewBuilder
    private func syncButton(_ provider: String, name: String, health: DiscoveryQueue.ProviderHealth?) -> some View {
        let ready = health.map { $0.enabled && $0.configured } ?? true
        Button {
            Task { await sync(provider, name: name) }
        } label: {
            Label("Sync \(name)", systemImage: "arrow.triangle.2.circlepath")
            if !ready { Text("Not set up. Connect it under Admin → Integrations.") }
        }
        .disabled(!ready)
    }

    /// The sync runs in the background on the server; refresh a few times so
    /// new devices and the source status show up without a manual pull.
    private func sync(_ provider: String, name: String) async {
        syncing = true
        defer { syncing = false }
        runner.notice = nil
        // Allow for clock skew between the phone and the server.
        let requestedAt = Date().millis - 30_000
        guard await runner.run({ try await store.convex.syncDiscovery(provider) }) else { return }
        runner.notice = "\(name) sync started."
        for delay in [2, 4, 8] {
            try? await Task.sleep(for: .seconds(delay))
            if Task.isCancelled { return }
            await load()
            let health = queue?.health?.health(for: provider)
            if let health, (health.lastStartedAt ?? 0) >= requestedAt,
               let status = health.lastStatus, status != "running" {
                runner.notice = status == "failed" ? nil : "\(name) sync finished."
                if status == "failed" { runner.error = health.lastError ?? "\(name) sync failed." }
                return
            }
        }
    }

    private func act(_ action: () async throws -> Void, notice: String? = nil) async {
        runner.notice = nil
        if await runner.run(action) {
            runner.notice = notice
            await load()
        }
    }
}

/// One discovered device: what the source reported, its match, and the
/// approve / ignore / reopen decisions the web's decision panel offers.
struct DiscoveryDeviceView: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let device: DiscoveryCandidate
    @State private var runner = FormRunner()
    @State private var approving = false

    var body: some View {
        List {
            ErrorSection(message: runner.error)
            Section {
                LabeledContent("Source", value: sourceName)
                LabeledContent("Status", value: device.status.replacingOccurrences(of: "_", with: " ").capitalized)
                if let manufacturer = device.manufacturer { LabeledContent("Manufacturer", value: manufacturer) }
                if let model = device.model { LabeledContent("Model", value: model) }
                if let serial = device.serialRaw {
                    LabeledContent("Serial") { Text(serial).monospaced().textSelection(.enabled) }
                }
                LabeledContent("Last seen", value: device.lastSeenAt.date.formatted(.relative(presentation: .named)))
                if let absent = device.absentSince {
                    LabeledContent("Missing since", value: absent.date.formatted(date: .abbreviated, time: .omitted))
                }
            }
            if let flags = device.conflictFlags, !flags.isEmpty {
                Section("Conflicts") {
                    ForEach(flags, id: \.self) { flag in
                        Label(flag.replacingOccurrences(of: "_", with: " ").capitalized, systemImage: "exclamationmark.triangle")
                            .foregroundStyle(.orange)
                    }
                }
            }
            if let linked = device.linkedAssetId {
                Section("Linked asset") {
                    RouteLink(Route.asset(linked)) { Label("Open asset", systemImage: "laptopcomputer") }
                }
            } else if let proposed = device.proposedAssetId, let tag = device.proposedAssetTag {
                Section("Suggested match") {
                    RouteLink(Route.asset(proposed)) {
                        LabeledContent(tag, value: device.proposedAssetName ?? "")
                    }
                }
            }
            if store.can("discovery.approve") {
                Section {
                    if device.status == "ignored" {
                        Button("Reopen for review", systemImage: "arrow.uturn.backward") {
                            Task { await act { try await store.convex.reopenCandidate(device.id) } }
                        }
                    } else if device.status != "approved" {
                        Button(device.proposedAssetId != nil ? "Approve or link…" : "Approve…", systemImage: "checkmark.circle") {
                            approving = true
                        }
                        Button("Ignore", systemImage: "eye.slash", role: .destructive) {
                            Task { await act { try await store.convex.decide(device.id, decision: "ignore") } }
                        }
                    }
                }
                .disabled(runner.busy)
            }
        }
        .navigationTitle(device.displayName)
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $approving) {
            ApproveDeviceSheet(device: device) { dismiss() }
        }
    }

    private var sourceName: String { DeviceSourceName.label(device.source) }

    /// Decisions change the device's bucket, so go back to the refreshed list.
    private func act(_ action: () async throws -> Void) async {
        if await runner.run(action) { dismiss() }
    }
}

private struct ProviderStatusRow: View {
    let name: String
    let health: DiscoveryQueue.ProviderHealth

    var body: some View {
        LabeledContent {
            Text(status).foregroundStyle(color)
        } label: {
            Text(name)
            if let detail { Text(detail).lineLimit(2) }
        }
    }

    private var status: String {
        if !health.enabled { return "Off" }
        if !health.configured { return "Not set up" }
        switch health.lastStatus {
        case "running": return "Syncing…"
        case "failed": return "Failed"
        case "succeeded": return "OK"
        default: return "Never synced"
        }
    }

    private var color: Color {
        if !health.enabled || !health.configured { return .secondary }
        switch health.lastStatus {
        case "failed": return .red
        case "running": return .orange
        case "succeeded": return .green
        default: return .secondary
        }
    }

    private var detail: String? {
        if let problem = health.problem { return problem }
        if health.lastStatus == "failed", let error = health.lastError { return error }
        if let finished = health.lastFinishedAt ?? health.lastStartedAt {
            return "Last sync \(finished.date.formatted(.relative(presentation: .named)))"
        }
        return nil
    }
}

private struct ApproveDeviceSheet: View {
    @Environment(SessionStore.self) private var store
    let device: DiscoveryCandidate
    var done: () -> Void
    @State private var linkExisting = false
    @State private var categoryId: ConvexID?
    @State private var tag = ""
    @State private var categories: [Category] = []
    @State private var runner = FormRunner()

    var body: some View {
        SheetForm(title: "Approve device", confirm: "Approve", canSave: linkExisting ? device.proposedAssetId != nil : categoryId != nil, runner: runner, save: save) {
            Section {
                LabeledContent("Device", value: device.displayName)
                if let serial = device.serialRaw { LabeledContent("Serial", value: serial) }
            }
            if device.proposedAssetId != nil {
                Picker("Action", selection: $linkExisting) {
                    Text("Create asset").tag(false)
                    Text("Link to \(device.proposedAssetTag ?? "match")").tag(true)
                }
                .pickerStyle(.inline)
            }
            if !linkExisting {
                Section {
                    Picker("Category", selection: $categoryId) {
                        Text("Choose…").tag(ConvexID?.none)
                        ForEach(categories.filter(\.holdsAssets)) { Text($0.name).tag(ConvexID?.some($0.id)) }
                    }
                    TextField("Asset tag (optional)", text: $tag)
                        .textInputAutocapitalization(.characters)
                        .monospaced()
                } footer: {
                    Text("Leave the tag empty to use the next one.")
                }
            }
        }
        .task {
            categories = (try? await store.convex.categories()) ?? []
            linkExisting = device.proposedAssetId != nil
            if categories.filter(\.holdsAssets).count == 1 { categoryId = categories.first(where: \.holdsAssets)?.id }
        }
    }

    private func save() async -> Bool {
        let ok = await runner.run {
            if linkExisting {
                try await store.convex.decide(device.id, decision: "approve_link", assetId: device.proposedAssetId)
            } else {
                try await store.convex.decide(device.id, decision: "approve_create", categoryId: categoryId, assetTag: tag.nilIfBlank)
            }
        }
        if ok { done() }
        return ok
    }
}

// MARK: - Support

struct SupportView: View {
    @Environment(SessionStore.self) private var store
    @State private var overview: SupportOverview?
    @State private var runner = FormRunner()
    @State private var linking = false

    var body: some View {
        List {
            ErrorSection(message: runner.error)
            if let overview {
                if !overview.connector.enabled {
                    Section { Label("Freshdesk is not connected. An admin can set it up under Admin → Integrations.", systemImage: "info.circle") }
                }
                let open = overview.reviews.filter { $0.status == "open" }
                if !open.isEmpty {
                    Section("Replacement reviews") {
                        ForEach(open) { review in
                            RouteLink(Route.asset(review.assetId)) {
                                VStack(alignment: .leading) {
                                    Text("\(review.assetTag) · \(review.assetName)")
                                    Text("\(review.liveQualifyingTicketCount.whole) tickets in 90 days").font(.caption).foregroundStyle(.secondary)
                                }
                            }
                            .swipeActions {
                                if store.can("support.write") {
                                    Button("Dismiss") { Task { await act { try await store.convex.decideReview(review.id, recommend: false) } } }.tint(.gray)
                                    Button("Replace") { Task { await act { try await store.convex.decideReview(review.id, recommend: true) } } }.tint(.orange)
                                }
                            }
                        }
                    }
                }
                if !overview.recurringSignals.isEmpty {
                    Section("Recurring issues") {
                        ForEach(overview.recurringSignals) { signal in
                            RouteLink(Route.asset(signal.assetId)) {
                                LabeledContent("\(signal.assetTag) · \(signal.assetName)", value: "\(signal.recurringIncidentCount.whole) \(signal.recurringClassification ?? "")")
                            }
                        }
                    }
                }
                Section("Tickets") {
                    if overview.tickets.isEmpty { Text("No tickets yet").foregroundStyle(.secondary) }
                    ForEach(overview.tickets) { ticket in
                        TicketRow(ticket: ticket, canClassify: store.can("support.write")) { value in
                            Task { await act { try await store.convex.classify(ticket.id, value) } }
                        }
                    }
                }
            }
        }
        .overlay { if overview == nil, runner.error == nil { ProgressView() } }
        .navigationTitle("Support")
        .task { await load() }
        .refreshable { await load() }
        .toolbar {
            if store.can("support.write") {
                ToolbarItem(placement: .topBarTrailing) { Button("Link ticket", systemImage: "link.badge.plus") { linking = true } }
            }
        }
        .sheet(isPresented: $linking) { LinkTicketSheet(assetTag: nil) { Task { await load() } } }
    }

    private func load() async { await runner.run { overview = try await store.convex.supportOverview() } }
    private func act(_ action: () async throws -> Void) async { if await runner.run(action) { await load() } }
}

struct TicketRow: View {
    let ticket: Ticket
    var canClassify: Bool
    var classify: (TicketClassification) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text("#\(ticket.external.freshdeskTicketId)").monospaced().foregroundStyle(.secondary)
                Text(ticket.external.subject).lineLimit(2)
            }
            HStack(spacing: 8) {
                Text(ticket.external.status.capitalized)
                Text(ticket.external.openedAt.date, format: .dateTime.month().day())
                Spacer()
                if canClassify {
                    Menu(TicketClassification(rawValue: ticket.itam.classification)?.label ?? ticket.itam.classification) {
                        ForEach(TicketClassification.allCases) { value in Button(value.label) { classify(value) } }
                    }
                } else {
                    Text(TicketClassification(rawValue: ticket.itam.classification)?.label ?? "")
                }
            }
            .font(.caption)
            .foregroundStyle(.secondary)
            ForEach(ticket.itam.links) { link in
                RouteLink(Route.asset(link.assetId)) {
                    Label("\(link.assetTag) \(link.assetName)", systemImage: "laptopcomputer").font(.caption)
                }
            }
            if let href = ticket.href.flatMap(URL.init(string:)) {
                Link("Open in Freshdesk", destination: href).font(.caption).buttonStyle(.borderless)
            }
        }
    }
}

struct LinkTicketSheet: View {
    @Environment(SessionStore.self) private var store
    let assetTag: String?
    var done: () -> Void
    @State private var ticket = ""
    @State private var subject = ""
    @State private var tag = ""
    @State private var runner = FormRunner()

    var body: some View {
        SheetForm(title: "Link ticket", confirm: "Link", canSave: ticket.nilIfBlank != nil && tag.nilIfBlank != nil, runner: runner, save: save) {
            Section {
                TextField("Ticket number or link", text: $ticket).keyboardType(.URL).textInputAutocapitalization(.never)
                TextField("Subject (optional)", text: $subject)
                TextField("Asset tag", text: $tag).textInputAutocapitalization(.characters).monospaced()
            }
        }
        .onAppear { if let assetTag { tag = assetTag } }
    }

    private func save() async -> Bool {
        let ok = await runner.run { try await store.convex.linkTicket(ticket: ticket.trimmingCharacters(in: .whitespaces), subject: subject.nilIfBlank, assetTag: tag) }
        if ok { done() }
        return ok
    }
}

// MARK: - Invoices

struct InvoiceListView: View {
    @Environment(SessionStore.self) private var store
    @State private var invoices: [Invoice]?
    @State private var runner = FormRunner()
    @State private var uploading = false

    var body: some View {
        List {
            ErrorSection(message: runner.error)
            ForEach(invoices ?? []) { invoice in
                RouteLink(Route.invoice(invoice.id)) {
                    InvoiceRow(invoice: invoice)
                }
            }
        }
        .overlay {
            if invoices?.isEmpty == true { ContentUnavailableView("No invoices", systemImage: "doc.text") }
            else if invoices == nil, runner.error == nil { ProgressView() }
        }
        .navigationTitle("Invoices")
        .task { await load() }
        .refreshable { await load() }
        .toolbar {
            if store.can("assets.write") || store.can("inventory.write") {
                ToolbarItem(placement: .topBarTrailing) { Button("Upload", systemImage: "plus") { uploading = true } }
            }
        }
        .sheet(isPresented: $uploading) { InvoiceUploadSheet(assetId: nil, stockItemId: nil) { Task { await load() } } }
    }

    private func load() async { await runner.run { invoices = try await store.convex.invoices("") } }
}

struct InvoiceRow: View {
    let invoice: Invoice
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(invoice.invoiceNumber.map { "Invoice \($0)" } ?? invoice.fileName)
            Text("\(invoice.fileName) · \(invoice.createdAt.date.formatted(date: .abbreviated, time: .omitted)) · \(invoice.assets.count + invoice.stock.count) linked")
                .font(.caption).foregroundStyle(.secondary).lineLimit(1)
        }
    }
}

struct InvoiceDetailView: View {
    @Environment(SessionStore.self) private var store
    let invoiceId: ConvexID
    @State private var invoice: Invoice?
    @State private var runner = FormRunner()
    @State private var linkTag = ""
    @State private var linkingStock = false
    @State private var editingDetails = false
    @State private var renaming = false
    @State private var replacing = false
    @State private var refresh = 0

    private var canWrite: Bool { store.can("assets.write") || store.can("inventory.write") }

    var body: some View {
        List {
            ErrorSection(message: runner.error)
            if let invoice {
                Section {
                    LabeledContent("Number", value: invoice.invoiceNumber ?? "—")
                    if let vendor = invoice.vendor { LabeledContent("Vendor", value: vendor) }
                    if let date = invoice.invoiceDate { LabeledContent("Date", value: date.storedDayText) }
                    if let amount = invoice.amountMinor {
                        LabeledContent("Amount") { Text(amount / 100, format: .currency(code: invoice.currency ?? "USD")) }
                    }
                    LabeledContent("File", value: invoice.fileName)
                    LabeledContent("Added") { Text(invoice.createdAt.date, format: .dateTime.month().day().year()) }
                    if let url = invoice.url.flatMap(URL.init(string:)) {
                        Link(destination: url) { Label("Open invoice", systemImage: "doc.richtext") }
                        ShareLink(item: url) { Label("Share", systemImage: "square.and.arrow.up") }
                    }
                }
                InvoiceItemsSection(invoice: invoice) { Task { await load() } }
                Section("Assets") {
                    ForEach(invoice.assets) { asset in
                        RouteLink(Route.asset(asset.id)) { LabeledContent(asset.name, value: asset.assetTag) }
                            .swipeActions {
                                Button("Unlink", role: .destructive) { Task { await act { try await store.convex.linkInvoice(invoice.id, assetId: asset.id, unlink: true) } } }
                            }
                    }
                    if store.can("assets.write") {
                        HStack {
                            TextField("Link asset by tag", text: $linkTag).textInputAutocapitalization(.characters).monospaced()
                            Button("Link") { Task { await linkByTag() } }.disabled(linkTag.nilIfBlank == nil)
                        }
                    }
                }
                RecordProjectsSection(kind: "invoice", targetId: invoice.id, refresh: refresh)
                Section("Stock") {
                    ForEach(invoice.stock) { item in
                        RouteLink(Route.stock(item.id)) { LabeledContent(item.name, value: item.sku) }
                            .swipeActions {
                                Button("Unlink", role: .destructive) { Task { await act { try await store.convex.linkInvoice(invoice.id, stockItemId: item.id, unlink: true) } } }
                            }
                    }
                    if store.can("inventory.write") {
                        Button("Link stock item", systemImage: "plus") { linkingStock = true }
                    }
                }
            }
        }
        .navigationTitle(invoice?.invoiceNumber ?? "Invoice")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if canWrite, invoice != nil {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Button("Edit details", systemImage: "pencil") { editingDetails = true }
                        Button("Rename or renumber", systemImage: "character.cursor.ibeam") { renaming = true }
                        Button("Replace file", systemImage: "doc.on.doc") { replacing = true }
                    } label: { Label("More", systemImage: "ellipsis.circle") }
                }
            }
        }
        .sheet(isPresented: $editingDetails) {
            if let invoice { InvoiceDetailsForm(invoice: invoice) { Task { await load() } } }
        }
        .sheet(isPresented: $renaming) {
            if let invoice { InvoiceNameForm(invoice: invoice) { Task { await load() } } }
        }
        .fileImporter(isPresented: $replacing, allowedContentTypes: [.pdf, .jpeg, .png, .webP]) { result in
            guard case let .success(url) = result else { return }
            let access = url.startAccessingSecurityScopedResource()
            defer { if access { url.stopAccessingSecurityScopedResource() } }
            guard let data = try? Data(contentsOf: url) else { runner.error = "The file could not be read."; return }
            let type = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/pdf"
            Task { await act { try await store.convex.replaceInvoiceFile(invoiceId, data: data, fileName: url.lastPathComponent, contentType: type) } }
        }
        .task { await load() }
        .refreshable { await load() }
        .sheet(isPresented: $linkingStock) {
            NavigationStack {
                StockPicker { item in
                    linkingStock = false
                    Task { await act { try await store.convex.linkInvoice(invoiceId, stockItemId: item.id) } }
                }
                .avoidsDuoKeyboard()
            }
        }
    }

    private func load() async {
        refresh += 1
        await runner.run { invoice = try await store.convex.invoice(invoiceId) }
    }
    private func act(_ action: () async throws -> Void) async { if await runner.run(action) { await load() } }

    private func linkByTag() async {
        await act {
            let hits = try await store.convex.identify(linkTag)
            guard case let .asset(id, _, _) = hits.first(where: { if case .asset = $0 { true } else { false } }) else {
                throw NidusError(message: "No asset has the tag \(linkTag).")
            }
            try await store.convex.linkInvoice(invoiceId, assetId: id)
            linkTag = ""
        }
    }
}

/// Amount, date and vendor of an invoice (`invoices:setDetails`).
private struct InvoiceDetailsForm: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let invoice: Invoice
    let done: () -> Void
    @State private var amount = ""
    @State private var currency = ""
    @State private var hasDate = false
    @State private var date = Date()
    @State private var vendor = ""
    @State private var runner = FormRunner()

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Vendor", text: $vendor)
                    DateRow(title: "Invoice date", isOn: $hasDate, date: $date)
                    LabeledContent("Amount") {
                        HStack {
                            TextField("Amount", text: $amount, prompt: Text("0.00")).keyboardType(.decimalPad).multilineTextAlignment(.trailing)
                            TextField("Currency", text: $currency, prompt: Text("USD")).textInputAutocapitalization(.characters).autocorrectionDisabled().frame(width: 56)
                        }
                    }
                }
                ErrorSection(message: runner.error)
            }
            .disabled(runner.busy)
            .navigationTitle("Invoice details")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save", role: .confirm) {
                        Task {
                            let ok = await runner.run {
                                let text = amount.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: "")
                                var minor: Double?
                                if !text.isEmpty {
                                    guard let value = Double(text), value >= 0 else { throw NidusError(message: "Enter the amount as a number.") }
                                    minor = (value * 100).rounded()
                                }
                                let code = currency.nilIfBlank?.uppercased() ?? "USD"
                                if minor != nil, code.count != 3 { throw NidusError(message: "Currency must be a 3-letter code, like USD.") }
                                try await store.convex.setInvoiceDetails(invoice.id, amountMinor: minor, currency: minor == nil ? nil : code, invoiceDate: hasDate ? date.utcMidnightMillis : nil, vendor: vendor.nilIfBlank)
                            }
                            if ok { done(); dismiss() }
                        }
                    }
                }
            }
            .onAppear {
                if let minor = invoice.amountMinor { amount = String(format: "%.2f", minor / 100) }
                currency = invoice.currency ?? ""
                if let d = invoice.invoiceDate { hasDate = true; date = d.localDayFromUTC }
                vendor = invoice.vendor ?? ""
            }
        }
    }
}

/// The invoice's file name and number (`invoices:update`).
private struct InvoiceNameForm: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let invoice: Invoice
    let done: () -> Void
    @State private var fileName = ""
    @State private var number = ""
    @State private var runner = FormRunner()

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("File name", text: $fileName)
                    TextField("Invoice number", text: $number, prompt: Text("None")).autocorrectionDisabled()
                }
                ErrorSection(message: runner.error)
            }
            .disabled(runner.busy)
            .navigationTitle("Rename or renumber")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save", role: .confirm) {
                        Task {
                            let ok = await runner.run {
                                var args = Args()
                                args["invoiceId"] = invoice.id
                                args["fileName"] = fileName.trimmingCharacters(in: .whitespaces)
                                args.values["invoiceNumber"] = AnyEncodable(number.nilIfBlank)
                                try await store.convex.call("mutation", "invoices:update", args)
                            }
                            if ok { done(); dismiss() }
                        }
                    }
                    .disabled(fileName.nilIfBlank == nil)
                }
            }
            .onAppear {
                fileName = invoice.fileName
                number = invoice.invoiceNumber ?? ""
            }
        }
    }
}

/// Upload a PDF or photo as an invoice, optionally linked to one asset or stock item.
struct InvoiceUploadSheet: View {
    @Environment(SessionStore.self) private var store
    let assetId: ConvexID?
    let stockItemId: ConvexID?
    var done: () -> Void
    @State private var number = ""
    @State private var file: (data: Data, name: String, type: String)?
    @State private var importing = false
    @State private var photo: PhotosPickerItem?
    @State private var runner = FormRunner()

    var body: some View {
        SheetForm(title: "Upload invoice", confirm: "Upload", canSave: file != nil, runner: runner, save: save) {
            Section {
                TextField("Invoice number (optional)", text: $number)
                if let file {
                    LabeledContent("File", value: file.name)
                }
                Button("Choose PDF or file", systemImage: "doc") { importing = true }
                PhotosPicker(selection: $photo, matching: .images) { Label("Choose photo", systemImage: "photo") }
            } footer: {
                Text("PDF, JPEG, PNG or WebP, up to 25 MB. The same file or number is stored once.")
            }
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.pdf, .jpeg, .png, .webP]) { result in
            guard case let .success(url) = result else { return }
            let access = url.startAccessingSecurityScopedResource()
            defer { if access { url.stopAccessingSecurityScopedResource() } }
            if let data = try? Data(contentsOf: url) {
                let type = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/pdf"
                file = (data, url.lastPathComponent, type)
            }
        }
        .onChange(of: photo) { _, item in
            guard let item else { return }
            Task {
                if let data = try? await item.loadTransferable(type: Data.self),
                   let jpeg = UIImage(data: data)?.resizedForUpload(maxSide: 2400).jpegData(compressionQuality: 0.8) {
                    file = (jpeg, "invoice-\(Int(Date().timeIntervalSince1970)).jpg", "image/jpeg")
                }
            }
        }
    }

    private func save() async -> Bool {
        guard let file else { return false }
        let ok = await runner.run {
            try await store.convex.uploadInvoice(file.data, fileName: file.name, contentType: file.type, number: number.nilIfBlank, assetId: assetId, stockItemId: stockItemId)
        }
        if ok { done() }
        return ok
    }
}
