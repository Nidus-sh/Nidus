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
            if let notice = runner.notice { Section { Text(notice) } }
            ForEach(queue?.candidates ?? []) { device in
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(device.displayName).font(.body.weight(.medium))
                        Spacer()
                        Text(device.source.capitalized).font(.caption).foregroundStyle(.secondary)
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
                    if let linked = device.linkedAssetId {
                        NavigationLink("Open asset", value: Route.asset(linked)).font(.caption)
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
            if store.can("admin.access") {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu("Sync", systemImage: "arrow.triangle.2.circlepath") {
                        Button("Sync Intune") { Task { await act({ try await store.convex.syncDiscovery("intune") }, notice: "Intune sync started.") } }
                        Button("Sync Datto RMM") { Task { await act({ try await store.convex.syncDiscovery("datto") }, notice: "Datto sync started.") } }
                    }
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

    private func act(_ action: () async throws -> Void, notice: String? = nil) async {
        runner.notice = nil
        if await runner.run(action) {
            runner.notice = notice
            await load()
        }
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
                            NavigationLink(value: Route.asset(review.assetId)) {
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
                            NavigationLink(value: Route.asset(signal.assetId)) {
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
                NavigationLink(value: Route.asset(link.assetId)) {
                    Label("\(link.assetTag) \(link.assetName)", systemImage: "laptopcomputer").font(.caption)
                }
            }
            if let href = ticket.href.flatMap(URL.init(string:)) {
                Link("Open in Freshdesk", destination: href).font(.caption)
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
                NavigationLink {
                    InvoiceDetailView(invoiceId: invoice.id)
                } label: {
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

    var body: some View {
        List {
            ErrorSection(message: runner.error)
            if let invoice {
                Section {
                    LabeledContent("Number", value: invoice.invoiceNumber ?? "—")
                    LabeledContent("File", value: invoice.fileName)
                    LabeledContent("Added") { Text(invoice.createdAt.date, format: .dateTime.month().day().year()) }
                    if let url = invoice.url.flatMap(URL.init(string:)) {
                        Link(destination: url) { Label("Open invoice", systemImage: "doc.richtext") }
                        ShareLink(item: url) { Label("Share", systemImage: "square.and.arrow.up") }
                    }
                }
                Section("Assets") {
                    ForEach(invoice.assets) { asset in
                        NavigationLink(value: Route.asset(asset.id)) { LabeledContent(asset.name, value: asset.assetTag) }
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
                Section("Stock") {
                    ForEach(invoice.stock) { item in
                        NavigationLink(value: Route.stock(item.id)) { LabeledContent(item.name, value: item.sku) }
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
        .task { await load() }
        .sheet(isPresented: $linkingStock) {
            NavigationStack {
                StockPicker { item in
                    linkingStock = false
                    Task { await act { try await store.convex.linkInvoice(invoiceId, stockItemId: item.id) } }
                }
            }
        }
    }

    private func load() async { await runner.run { invoice = try await store.convex.invoice(invoiceId) } }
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

struct StockPicker: View {
    @Environment(SessionStore.self) private var store
    var pick: (StockItem) -> Void
    @State private var search = ""
    @State private var items: [StockItem] = []

    var body: some View {
        List(items) { item in
            Button { pick(item) } label: { LabeledContent(item.name, value: item.sku) }.tint(.primary)
        }
        .navigationTitle("Choose stock item")
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always))
        .task(id: search) {
            try? await Task.sleep(for: .milliseconds(250))
            items = (try? await store.convex.searchStock(search))?.items ?? []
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
                   let jpeg = UIImage(data: data)?.resizedForUpload(maxSide: 3000).jpegData(compressionQuality: 0.85) {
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
