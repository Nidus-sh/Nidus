import AppKit
import SwiftUI
import UniformTypeIdentifiers

// MARK: - List

struct AssetsView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @Environment(Reloader.self) private var reloader
    @Environment(\.openWindow) private var openWindow
    @State private var search = ""
    @State private var status: AssetStatus?
    @State private var includeArchived = false
    @State private var rows: [AssetSummary] = []
    @State private var counts: [String: Double] = [:]
    @State private var cursor: String?
    @State private var done = false
    @State private var loading = false
    @State private var selection = Set<ConvexID>()
    @State private var sort = [KeyPathComparator(\AssetSummary.assetTag)]
    @State private var creating = false
    @State private var moving = false
    @State private var runner = ActionRunner()

    var body: some View {
        Table(rows.sorted(using: sort), selection: $selection, sortOrder: $sort) {
            TableColumn("Tag", value: \.assetTag) { Text($0.assetTag).monospaced() }.width(min: 80, ideal: 110)
            TableColumn("Name", value: \.name) { row in
                HStack {
                    Text(row.name)
                    if row.isArchived { StatusBadge(text: "Archived") }
                }
            }
            TableColumn("Make / model") { Text([$0.make, $0.model].compactMap { $0 }.joined(separator: " ")).foregroundStyle(.secondary) }
            TableColumn("Category", value: \.categoryName)
            TableColumn("Status", value: \.statusLabel) { StatusBadge(text: $0.statusLabel, tone: StatusBadge.tone(forStatus: $0.status.rawValue)) }.width(100)
            TableColumn("Assigned to") { Text($0.assigneeName ?? "—") }
            TableColumn("Location") { Text($0.locationName ?? "—").foregroundStyle(.secondary) }
        }
        .contextMenu(forSelectionType: ConvexID.self) { ids in
            if ids.count == 1, let id = ids.first { OpenMenu(route: .asset(id)) }
            if store.can("assets.write") {
                Divider()
                Button("Move to Location…") { selection = ids; moving = true }
            }
        } primaryAction: { ids in
            if let id = ids.first { navigator.open(.asset(id)) }
        }
        .searchable(text: $search, prompt: "Tag, name, serial, person")
        .overlay {
            if rows.isEmpty && done { ContentUnavailableView("No assets", systemImage: "shippingbox", description: Text(search.isEmpty ? "Add your first asset." : "Nothing matches \(search).")) }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            HStack(spacing: 6) {
                filterChip("All", nil)
                ForEach(AssetStatus.allCases) { filterChip($0.label, $0) }
                Spacer()
                Toggle("Include archived", isOn: $includeArchived).toggleStyle(.checkbox)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(.bar)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            HStack {
                Text("\(rows.count) shown\(selection.count > 1 ? ", \(selection.count) selected" : "")").foregroundStyle(.secondary)
                Spacer()
                if !done { Button("Load More") { Task { await loadMore() } }.disabled(loading) }
            }
            .padding(8)
            .background(.bar)
        }
        .toolbar {
            if store.can("assets.write") {
                ToolbarItem { Button("New Asset", systemImage: "plus") { creating = true }.keyboardShortcut("n", modifiers: .command) }
            }
            if store.can("assets.write"), store.has("imports") {
                ToolbarItem { Button("Import CSV", systemImage: "square.and.arrow.up") { navigator.go(.imports) } }
            }
        }
        .sheet(isPresented: $creating) {
            AssetFormSheet(existing: nil) { id in
                Task { await reset() }
                navigator.open(.asset(id))
            }
        }
        .sheet(isPresented: $moving) {
            MoveAssetsSheet(ids: Array(selection)) { Task { await reset() } }
        }
        .task(id: "\(search)|\(status?.rawValue ?? "")|\(includeArchived)|\(reloader.tick)") {
            try? await Task.sleep(for: .milliseconds(search.isEmpty ? 0 : 250))
            await reset()
        }
        .task(id: reloader.tick) { counts = (try? await store.convex.assetStatusCounts().counts) ?? [:] }
        .runnerAlerts(runner)
    }

    private func filterChip(_ title: String, _ value: AssetStatus?) -> some View {
        let count = value.map { counts[$0.rawValue] ?? 0 }
        return Button {
            status = value
        } label: {
            Text(count.map { "\(title) \($0.whole)" } ?? title)
                .padding(.horizontal, 10).padding(.vertical, 4)
                .background(status == value ? AnyShapeStyle(Color.accentColor.opacity(0.2)) : AnyShapeStyle(.quaternary), in: .capsule)
        }
        .buttonStyle(.plain)
    }

    private func reset() async {
        cursor = nil
        done = false
        rows = []
        await loadMore()
    }

    private func loadMore() async {
        loading = true
        defer { loading = false }
        do {
            let page = try await store.convex.assets(query: search, status: status, includeArchived: includeArchived, cursor: cursor)
            rows += page.page
            cursor = page.continueCursor
            done = page.isDone
        } catch is CancellationError {
        } catch {
            runner.error = error.localizedDescription
            done = true
        }
    }
}

struct MoveAssetsSheet: View {
    @Environment(SessionStore.self) private var store
    let ids: [ConvexID]
    let done: () -> Void
    @State private var location: ConvexID?
    @State private var note = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Move \(ids.count) asset\(ids.count == 1 ? "" : "s")", action: "Move", disabled: location == nil, runner: runner, submit: {
            guard let location else { return }
            let result = try await store.convex.moveAssets(ids, to: location, note: note.blankAsNil)
            runner.notice = "Moved \(result.moved.whole). \(result.alreadyThere > 0 ? "\(result.alreadyThere.whole) were already there." : "")"
            done()
        }) {
            LiveLocationPicker(title: "To", selection: $location, allowNone: false)
            TextField("Note", text: $note)
        }
    }
}

// MARK: - Detail

struct AssetDetailPage: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    let id: ConvexID

    private struct Data {
        var asset: AssetDetail
        var assignments: [AssetAssignment]
        var photos: [Attachment]
        var invoices: [Invoice]
        var tickets: AssetTickets?
    }

    var body: some View {
        Loaded(id: id, load: load) { data, reload in
            AssetDetailBody(asset: data.asset, assignments: data.assignments, photos: data.photos, invoices: data.invoices, tickets: data.tickets, reload: reload)
        }
    }

    private func load() async throws -> Data {
        async let asset = store.convex.asset(id)
        async let assignments = (try? store.convex.assetAssignments(id).assignments) ?? []
        async let photos = (try? store.convex.photos(for: id)) ?? []
        async let invoices = store.has("invoices") ? ((try? await store.convex.invoicesFor(assetId: id)) ?? []) : []
        async let tickets = store.has("support") && store.can("support.read") ? (try? await store.convex.assetTickets(id)) : nil
        return try await Data(asset: asset, assignments: assignments, photos: photos, invoices: invoices, tickets: tickets)
    }
}

private struct AssetDetailBody: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    let asset: AssetDetail
    let assignments: [AssetAssignment]
    let photos: [Attachment]
    let invoices: [Invoice]
    let tickets: AssetTickets?
    let reload: () async -> Void

    @State private var sheet: Sheet?
    @State private var runner = ActionRunner()
    @State private var confirmPurge = false

    enum Sheet: Identifiable {
        case edit, assign, returnToStock, move, label, linkInvoice, project, linkInventory
        var id: Self { self }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                header
                HStack(alignment: .top, spacing: 16) {
                    VStack(spacing: 16) {
                        details
                        if !asset.customFields.isEmpty || !asset.extraFields.isEmpty { customFields }
                        custody
                        if !invoices.isEmpty || store.has("invoices") { invoiceCard }
                        if let tickets, !tickets.tickets.isEmpty || !tickets.reviews.isEmpty { ticketCard(tickets) }
                        historyCard
                    }
                    VStack(spacing: 16) {
                        photoCard
                        purchaseCard
                        IntuneCard(asset: asset, reload: reload)
                        LeaseReturnCard(asset: asset, reload: reload)
                        RecordProjectsCard(kind: "asset", targetId: asset.id)
                        AssetModulesCards(assetId: asset.id, reloadAsset: reload)
                    }
                    .frame(width: 320)
                }
            }
            .padding(24)
        }
        .navigationTitle(asset.assetTag)
        .toolbar { toolbar }
        .sheet(item: $sheet) { sheet in
            switch sheet {
            case .edit: AssetFormSheet(existing: asset) { _ in Task { await reload() } }
            case .assign: AssignSheet(asset: asset) { Task { await reload() } }
            case .returnToStock: ReturnSheet(asset: asset) { Task { await reload() } }
            case .move: MoveAssetsSheet(ids: [asset.id]) { Task { await reload() } }
            case .label: QRLabelSheet(code: asset.assetTag, title: asset.name, subtitle: asset.primarySerial)
            case .linkInvoice: LinkInvoiceSheet(assetId: asset.id, stockItemId: nil) { Task { await reload() } }
            case .project: LinkProjectSheet(assetId: asset.id) { Task { await reload() } }
            case .linkInventory: MacLinkAssetInventorySheet(asset: asset) { Task { await reload() } }
            }
        }
        .confirmationDialog("Delete \(asset.assetTag) permanently?", isPresented: $confirmPurge) {
            Button("Delete Permanently", role: .destructive) {
                runner.run {
                    try await store.convex.purgeAsset(asset.id)
                    navigator.path.removeLast()
                }
            }
        } message: { Text("This can't be undone.") }
        .runnerAlerts(runner)
    }

    private var header: some View {
        HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 4) {
                Text(asset.name).font(.largeTitle.weight(.semibold))
                HStack {
                    Text(asset.assetTag).monospaced().foregroundStyle(.secondary).textSelection(.enabled)
                    StatusBadge(text: asset.statusLabel, tone: StatusBadge.tone(forStatus: asset.status.rawValue))
                    if asset.isArchived { StatusBadge(text: "Archived", tone: .warn) }
                    if asset.sourceAbsentSince != nil { StatusBadge(text: "Missing from \(asset.discoverySources.joined(separator: ", "))", tone: .warn) }
                }
            }
            Spacer()
        }
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        if store.can("assets.assign"), !asset.isArchived {
            ToolbarItem {
                if asset.status == .assigned {
                    Button("Return", systemImage: "arrow.uturn.backward") { sheet = .returnToStock }
                } else {
                    Button("Assign", systemImage: "person.badge.plus") { sheet = .assign }
                }
            }
        }
        if store.can("assets.write"), !asset.isArchived {
            ToolbarItem { Button("Edit", systemImage: "pencil") { sheet = .edit }.keyboardShortcut("e", modifiers: .command) }
        }
        ToolbarItem {
            Menu {
                Button("Print Label…") { sheet = .label }
                if store.can("assets.write"), !asset.isArchived {
                    Button("Move to Location…") { sheet = .move }
                    Button(asset.stockItem == nil ? "Connect to Inventory…" : "Change Inventory Link…") { sheet = .linkInventory }
                    if store.has("invoices") { Button("Link Invoice…") { sheet = .linkInvoice } }
                    if store.has("projects") { Button("Add to Project…") { sheet = .project } }
                    if store.has("loaners") {
                        Button("Add to Loaner Pool") { runner.run { try await store.convex.call("mutation", "loaners:addToPool", Args(values: ["assetId": AnyEncodable(asset.id)])); runner.notice = "Added to the loaner pool." } }
                    }
                }
                if store.can("assets.archive") {
                    Divider()
                    if asset.isArchived {
                        Button("Restore") { runner.run { try await store.convex.restoreAsset(asset.id); await reload() } }
                        if asset.hardDeleteEnabled { Button("Delete Permanently…", role: .destructive) { confirmPurge = true } }
                    } else {
                        Button("Archive") { runner.run { try await store.convex.archiveAsset(asset.id); await reload() } }
                    }
                }
            } label: { Label("More", systemImage: "ellipsis.circle") }
        }
    }

    private var details: some View {
        Card(title: "Details", systemImage: "info.circle") {
            Form {
                if let stock = asset.stockItem {
                    LabeledContent("Inventory item") {
                        HStack(spacing: 8) {
                            RouteButton("\(stock.sku) · \(stock.name)", .stock(stock.id))
                            if store.can("assets.write"), !asset.isArchived {
                                Button("Change…") { sheet = .linkInventory }
                                    .buttonStyle(.link)
                            }
                        }
                    }
                } else if store.can("assets.write"), !asset.isArchived {
                    LabeledContent("Inventory item") {
                        Button("Connect to Inventory…") { sheet = .linkInventory }
                            .buttonStyle(.link)
                    }
                }
                Field("Category", asset.categoryName)
                Field("Make", asset.make)
                Field("Model", asset.model)
                Field("Serial", asset.serials.map { $0.serialRaw + ($0.isPrimary && asset.serials.count > 1 ? " (primary)" : "") }.joined(separator: ", "))
                Field("Condition", asset.conditionLabel)
                Field("Location", asset.locationName)
                if let name = asset.assigneeName {
                    LabeledContent("Assigned to") {
                        if let userId = asset.assigneeId, asset.assigneeKind != "directory" {
                            RouteButton(name, .account(userId: userId, personId: asset.assigneePersonId))
                        } else if let personId = asset.assigneePersonId {
                            RouteButton(name, .directoryPerson(personId))
                        } else {
                            Text(name)
                        }
                    }
                }
                Field("Notes", asset.notes)
                Field("Previous tags", asset.previousTags.map(\.tag).joined(separator: ", "))
                Field("Sources", asset.discoverySources.map(Fmt.title).joined(separator: ", "))
            }
            .formStyle(.columns)
        }
    }

    private var customFields: some View {
        Card(title: "Fields", systemImage: "list.bullet.rectangle") {
            Form {
                ForEach(asset.customFields, id: \.key) { field in Field(Fmt.title(field.key), plainJSON(field.valueJson)) }
                ForEach(asset.extraFields, id: \.self) { field in Field(field.label, field.value) }
            }
            .formStyle(.columns)
        }
    }

    private var purchaseCard: some View {
        Card(title: "Ownership and purchase", systemImage: "cart") {
            Form {
                LabeledContent("Ownership", value: asset.ownershipOrOwned.label)
                LabeledContent("Purchased", value: Fmt.storedDay(asset.purchaseDate))
                LabeledContent(asset.ownershipOrOwned.costLabel, value: Fmt.money(asset.purchaseCostMinor, asset.purchaseCurrency))
                if asset.ownershipOrOwned != .owned {
                    LabeledContent("Book value", value: "Not depreciated")
                } else if asset.bookValueMinor != nil {
                    LabeledContent("Book value", value: Fmt.money(asset.bookValueMinor, asset.purchaseCurrency))
                }
                Field("Vendor", asset.vendor)
                Field("Cost center", asset.costCenter ?? asset.chargedCostCenter.map { "\($0) (holder's)" })
                LabeledContent("Warranty ends", value: Fmt.storedDay(asset.warrantyExpiresAt))
            }
            .formStyle(.columns)
        }
    }

    private var custody: some View {
        Card(title: "Custody", systemImage: "person.2") {
            if assignments.isEmpty {
                Text("Never assigned.").foregroundStyle(.secondary)
            }
            ForEach(assignments) { item in
                HStack {
                    VStack(alignment: .leading) {
                        Text(item.assigneeName)
                        Text("\(Fmt.date(item.assignedAt)) – \(item.returnedAt.map(Fmt.date) ?? "now")").font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    if let ack = item.acknowledgmentStatus { StatusBadge(text: Fmt.title(ack), tone: StatusBadge.tone(forStatus: ack)) }
                    if let condition = item.returnCondition { Text(condition.label).foregroundStyle(.secondary) }
                }
            }
        }
    }

    private var invoiceCard: some View {
        Card(title: "Invoices", systemImage: "doc.text") {
            if invoices.isEmpty { Text("No invoices linked.").foregroundStyle(.secondary) }
            ForEach(invoices) { invoice in
                HStack {
                    RouteButton(invoice.invoiceNumber ?? invoice.fileName, .invoice(invoice.id))
                    Spacer()
                    Text(Fmt.money(invoice.amountMinor, invoice.currency)).foregroundStyle(.secondary)
                }
            }
        }
    }

    private func ticketCard(_ tickets: AssetTickets) -> some View {
        Card(title: "Support tickets", systemImage: "lifepreserver") {
            ForEach(tickets.reviews) { review in
                Label("Replacement review: \(review.qualifyingTicketCount.whole) tickets (\(Fmt.title(review.status)))", systemImage: "exclamationmark.triangle").foregroundStyle(.orange)
            }
            ForEach(tickets.tickets) { ticket in
                HStack {
                    if let href = ticket.href, let url = URL(string: href) {
                        Link("#\(ticket.external.freshdeskTicketId) \(ticket.external.subject)", destination: url)
                    } else {
                        Text("#\(ticket.external.freshdeskTicketId) \(ticket.external.subject)")
                    }
                    Spacer()
                    StatusBadge(text: ticket.external.status)
                }
            }
        }
    }

    private var historyCard: some View {
        Card(title: "History", systemImage: "clock.arrow.circlepath") {
            ForEach(Array(asset.history.prefix(30).enumerated()), id: \.offset) { _, event in
                HStack {
                    Text(Fmt.title(event.action.split(separator: ".").last.map(String.init) ?? event.action))
                    Spacer()
                    Text(Fmt.dateTime(event.createdAt)).foregroundStyle(.secondary)
                }
            }
        }
    }

    private var photoCard: some View {
        Card(title: "Photos", systemImage: "photo") {
            if photos.isEmpty { Text("No photos.").foregroundStyle(.secondary) }
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 130))], spacing: 8) {
                ForEach(photos) { photo in
                    AsyncImage(url: photo.url.flatMap(URL.init(string:))) { image in
                        image.resizable().scaledToFill()
                    } placeholder: { Color.secondary.opacity(0.1) }
                    .frame(height: 110)
                    .clipShape(.rect(cornerRadius: 8))
                    .overlay(alignment: .topLeading) {
                        if photo.isPreview && photos.count > 1 {
                            StatusBadge(text: "Preview", tone: .info).padding(6)
                        }
                    }
                    .help(photo.isPreview ? "The preview photo, shown in lists" : "Right-click to use as the preview")
                    .contextMenu {
                        if let url = photo.url.flatMap(URL.init(string:)) {
                            Button("Open") { NSWorkspace.shared.open(url) }
                        }
                        if store.can("assets.write"), !photo.isPreview {
                            Button("Use as Preview") {
                                runner.run {
                                    try await store.convex.call("mutation", "attachments:setPreview", Args(values: ["assetId": AnyEncodable(asset.id), "attachmentId": AnyEncodable(photo.id)]))
                                    await reload()
                                }
                            }
                        }
                        if store.can("assets.write") {
                            Button("Delete Photo", role: .destructive) {
                                runner.run { try await store.convex.removePhoto(photo.id, from: asset.id); await reload() }
                            }
                        }
                    }
                }
            }
            if store.can("assets.write") {
                Button("Add Photo…", systemImage: "plus") {
                    guard let url = MacFiles.pick([.image]) else { return }
                    runner.run {
                        let data = try Data(contentsOf: url)
                        try await store.convex.uploadPhoto(data, contentType: MacFiles.contentType(of: url), to: asset.id)
                        await reload()
                    }
                }
            }
        }
        .dropDestination(for: URL.self) { urls, _ in
            guard store.can("assets.write") else { return false }
            runner.run {
                for url in urls {
                    try await store.convex.uploadPhoto(try Data(contentsOf: url), contentType: MacFiles.contentType(of: url), to: asset.id)
                }
                await reload()
            }
            return true
        }
    }

    private func plainJSON(_ json: String) -> String {
        guard let data = json.data(using: .utf8),
              let value = try? JSONSerialization.jsonObject(with: data, options: .fragmentsAllowed) else { return json }
        if let string = value as? String { return string }
        if let number = value as? NSNumber {
            if CFGetTypeID(number) == CFBooleanGetTypeID() { return number.boolValue ? "Yes" : "No" }
            return number.stringValue
        }
        return json
    }
}

/// Intune primary user and the device's page in Intune or Datto.
private struct IntuneCard: View {
    @Environment(SessionStore.self) private var store
    let asset: AssetDetail
    let reload: () async -> Void
    @State private var suggestion: IntuneSuggestion.Suggestion?
    @State private var intune: DeviceLink = .hidden
    @State private var datto: DeviceLink = .hidden
    @State private var dattoRemote: DeviceLink = .hidden
    @State private var runner = ActionRunner()

    var body: some View {
        Group {
            if suggestion != nil || hasLink {
                Card(title: "Device management", systemImage: "desktopcomputer") {
                    if let suggestion, asset.status != .assigned {
                        Text("Intune's primary user is \(suggestion.displayName ?? suggestion.userPrincipalName).")
                        if suggestion.matched, store.can("assets.assign") {
                            Button("Assign to \(suggestion.displayName ?? "them")") {
                                runner.run {
                                    try await store.convex.assignFromIntune(asset.id, userId: suggestion.userId, personId: suggestion.personId)
                                    await reload()
                                }
                            }
                        }
                    }
                    link("Open in Intune", intune)
                    link("Open in Datto", datto)
                    link("Remote Control in Datto", dattoRemote)
                }
            }
        }
        .task(id: asset.id) {
            guard asset.discoverySources.isEmpty == false else { return }
            suggestion = try? await store.convex.intuneSuggestion(asset.id).suggestion
            // The queries are discovery:intuneDeviceLink and discovery:dattoDeviceLink.
            intune = (try? await store.convex.deviceLink("intuneDeviceLink", assetId: asset.id)) ?? .hidden
            datto = (try? await store.convex.deviceLink("dattoDeviceLink", assetId: asset.id)) ?? .hidden
            dattoRemote = (try? await store.convex.deviceLink("dattoWebRemoteLink", assetId: asset.id)) ?? .hidden
        }
        .runnerAlerts(runner)
    }

    private var hasLink: Bool {
        if case .hidden = intune, case .hidden = datto, case .hidden = dattoRemote { return false }
        return true
    }

    @ViewBuilder private func link(_ title: String, _ link: DeviceLink) -> some View {
        switch link {
        case let .ready(url): Link(title, destination: url)
        case let .unavailable(reason): Text(reason).font(.caption).foregroundStyle(.secondary)
        case .hidden: EmptyView()
        }
    }
}

// MARK: - Form

/// New and edit asset. Same fields and rules as the web's New asset page and edit form.
struct AssetFormSheet: View {
    @Environment(SessionStore.self) private var store
    let existing: AssetDetail?
    let saved: (ConvexID) -> Void

    @State private var tag = ""
    @State private var name = ""
    @State private var make = ""
    @State private var model = ""
    @State private var serials = ""
    @State private var costCenter = ""
    @State private var categoryId: ConvexID?
    @State private var status: AssetStatus = .inStock
    @State private var condition: AssetCondition = .good
    @State private var locationId: ConvexID?
    @State private var hasPurchaseDate = false
    @State private var purchaseDate = Date()
    @State private var cost = ""
    @State private var ownership: AssetOwnership = .owned
    @State private var currency = ""
    @State private var vendor = ""
    @State private var hasWarranty = false
    @State private var warranty = Date()
    @State private var notes = ""
    @State private var category: CategoryDetail?
    @State private var loadingFields = false
    @State private var values: [String: String] = [:]
    /// The category the field values belong to, so switching category starts them fresh.
    @State private var valuesCategory: ConvexID?
    @State private var extra: [ExtraFieldRow] = []
    @State private var invoiceFile: URL?
    @State private var invoiceNumber = ""
    @State private var runner = ActionRunner()

    // New assets pull from inventory first (or create the inventory item inline).
    @Environment(\.dismiss) private var dismiss
    @State private var stockItems: [StockItem] = []
    @State private var loadedStock = false
    @State private var allCategories: [Category] = []
    @State private var stockSearch = ""
    @State private var selectedStock: StockDetail?
    @State private var standalone = false
    @State private var pickingStock = false
    @State private var creatingStock = false
    @State private var stockError: String?
    @State private var newStockSku = ""
    @State private var newStockName = ""
    @State private var newStockCategoryId: ConvexID?
    @State private var newStockUnit = "each"
    @State private var newStockReorder = ""
    @State private var newStockCost = ""
    @State private var newStockCurrency = ""
    @State private var newStockRunner = ActionRunner()

    private var showInventoryStep: Bool { existing == nil && selectedStock == nil && !standalone }

    private var fields: [CategoryField] { category?.fields.filter { !$0.isArchived } ?? [] }
    private var missing: [String] {
        var list: [String] = []
        if tag.trimmed.isEmpty { list.append("an asset tag") }
        if name.trimmed.isEmpty { list.append("a name") }
        if categoryId == nil { list.append("a category") }
        return list
    }

    private var assetStockItems: [StockItem] {
        let eligibleIds = Set(allCategories.filter { $0.holdsAssets && !$0.isArchived }.map(\.id))
        return stockItems.filter { item in
            guard let catId = item.categoryId else { return false }
            return eligibleIds.contains(catId)
        }
    }

    private var filteredStockItems: [StockItem] {
        let term = stockSearch.trimmed.lowercased()
        guard !term.isEmpty else { return assetStockItems }
        return assetStockItems.filter {
            $0.name.lowercased().contains(term)
            || $0.sku.lowercased().contains(term)
            || ($0.categoryName?.lowercased().contains(term) ?? false)
        }
    }

    private func startStandalone() {
        selectedStock = nil
        tag = ""
        name = ""
        categoryId = nil
        locationId = nil
        condition = .good
        cost = ""
        currency = ""
        stockError = nil
        standalone = true
    }

    private var stockLocationHint: String? {
        guard let selectedStock else { return nil }
        if let locationId {
            let qty = Int(selectedStock.balances.first { $0.locationId == locationId }?.quantity ?? 0)
            return qty >= 1
                ? "\(qty) on hand here. 1 unit will be pulled from inventory."
                : "0 on hand here. The asset will link to this item without changing stock."
        }
        return selectedStock.onHand > 0
            ? "Choose a location with stock on hand to pull 1 unit from inventory."
            : "No stock on hand. The asset will link to this item without changing stock."
    }

    var body: some View {
        Group {
            if showInventoryStep {
                if creatingStock {
                    createStockStep
                } else {
                    pickStockStep
                }
            } else {
                assetFormStep
            }
        }
        .onAppear(perform: fill)
        .task {
            if existing == nil {
                async let listTask = try? store.convex.stockItems()
                async let catsTask = try? store.convex.categories()
                stockItems = await listTask?.items ?? []
                allCategories = await catsTask ?? []
                loadedStock = true
            }
        }
        .task(id: categoryId) { await loadFields() }
    }

    private var pickStockStep: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("New Asset").font(.headline)
                    Text("Pull from stocked hardware below, or create a standalone asset for one-off or fixed gear.")
                        .font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                if store.can("inventory.write") {
                    Button("New Inventory Item", systemImage: "plus") { openCreateStock() }
                }
            }
            .padding()

            Divider()

            VStack(alignment: .leading, spacing: 10) {
                TextField("Search inventory by SKU, name, or category…", text: $stockSearch)
                    .textFieldStyle(.roundedBorder)

                if let stockError {
                    Text(stockError).font(.caption).foregroundStyle(.red)
                }

                if !loadedStock || pickingStock {
                    HStack(spacing: 8) {
                        ProgressView().controlSize(.small)
                        Text(pickingStock ? "Loading item…" : "Loading inventory…").foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity, minHeight: 220)
                } else if filteredStockItems.isEmpty {
                    VStack(spacing: 8) {
                        Image(systemName: "shippingbox").font(.title2).foregroundStyle(.secondary)
                        Text(assetStockItems.isEmpty ? "No stocked asset items yet" : "No inventory item matching \"\(stockSearch.trimmed)\"")
                            .font(.headline)
                        Text(store.can("inventory.write")
                             ? "Add an \"Assets and stock\" item to inventory, or create a standalone asset."
                             : "Only admins and managers can add new inventory items.")
                            .font(.caption).foregroundStyle(.secondary)
                        HStack(spacing: 8) {
                            if store.can("inventory.write") {
                                Button(stockSearch.trimmed.isEmpty ? "New Inventory Item" : "Add \"\(stockSearch.trimmed)\" to Inventory", systemImage: "plus") {
                                    openCreateStock()
                                }
                                .buttonStyle(.borderedProminent)
                            }
                            Button("Standalone Asset", systemImage: "tag") {
                                startStandalone()
                            }
                        }
                        .padding(.top, 4)
                    }
                    .frame(maxWidth: .infinity, minHeight: 220)
                } else {
                    List(filteredStockItems) { item in
                        Button {
                            Task { await pickStockItem(item.id) }
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(item.name).fontWeight(.medium)
                                    HStack(spacing: 6) {
                                        Text(item.sku).font(.caption.monospaced()).foregroundStyle(.secondary)
                                        if let cat = item.categoryName {
                                            Text("· \(cat)").font(.caption).foregroundStyle(.secondary)
                                        }
                                    }
                                }
                                Spacer()
                                Text("\(Int(item.onHand ?? 0)) on hand")
                                    .font(.caption)
                                    .foregroundStyle((item.onHand ?? 0) > 0 ? .secondary : .tertiary)
                                Image(systemName: "chevron.right")
                                    .font(.caption)
                                    .foregroundStyle(.tertiary)
                            }
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                    .listStyle(.inset(alternatesRowBackgrounds: true))
                    .frame(minHeight: 260, maxHeight: 360)
                    .clipShape(.rect(cornerRadius: 6))
                }
            }
            .padding()

            Divider()

            HStack {
                Button("Cancel", role: .cancel) { dismiss() }
                Spacer()
                Button("Standalone Asset", systemImage: "tag") { startStandalone() }
            }
            .padding()
        }
        .frame(width: 620)
    }

    private var createStockStep: some View {
        VStack(spacing: 0) {
            Text("Add to Inventory")
                .font(.title3.weight(.semibold))
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding([.top, .horizontal], 20)
            Form {
                Section {
                    TextField("SKU", text: $newStockSku, prompt: Text("MBP-14-M4"))
                        .autocorrectionDisabled()
                    TextField("Name", text: $newStockName, prompt: Text("MacBook Pro 14"))
                    CategoryPicker(title: "Category", selection: $newStockCategoryId, holding: "both", allowNone: true)
                } header: {
                    Text("Inventory item")
                } footer: {
                    Text("Uses an \"Assets and stock\" category so it appears here and pre-fills the asset category.")
                        .font(.caption).foregroundStyle(.secondary)
                }
                Section("Stock details") {
                    TextField("Unit", text: $newStockUnit, prompt: Text("each"))
                    TextField("Reorder at", text: $newStockReorder, prompt: Text("Optional"))
                    TextField("Unit cost", text: $newStockCost, prompt: Text("1299.00"))
                    TextField("Currency", text: $newStockCurrency, prompt: Text("USD"))
                        .autocorrectionDisabled()
                        .onChange(of: newStockCurrency) { _, value in
                            let code = String(value.uppercased().filter(\.isLetter).prefix(3))
                            if code != value { newStockCurrency = code }
                        }
                }
                if let stockError {
                    Section {
                        Text(stockError).foregroundStyle(.red)
                    }
                }
            }
            .formStyle(.grouped)
            .frame(height: 360)
            HStack {
                if newStockRunner.busy { ProgressView().controlSize(.small) }
                Button("Back") { creatingStock = false; stockError = nil }
                Spacer()
                Button("Cancel", role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
                Button("Create & Continue") {
                    Task {
                        stockError = nil
                        do {
                            try await createStockAndContinue()
                        } catch {
                            stockError = error.localizedDescription
                        }
                    }
                }
                .keyboardShortcut(.defaultAction)
                .disabled(newStockSku.trimmed.isEmpty || newStockName.trimmed.isEmpty || newStockRunner.busy || pickingStock)
            }
            .padding([.bottom, .horizontal], 20)
        }
        .frame(width: 620)
    }

    private var assetFormStep: some View {
        FormSheet(
            title: existing == nil ? "New Asset" : "Edit \(existing!.assetTag)",
            action: existing == nil ? "Create Asset" : "Save",
            disabled: !missing.isEmpty || loadingFields,
            width: 620,
            runner: runner,
            submit: submit
        ) {
            if existing == nil {
                if let selectedStock {
                    Section("Inventory item") {
                        LabeledContent("\(selectedStock.sku) · \(selectedStock.name)") {
                            HStack(spacing: 8) {
                                Text("\(Int(selectedStock.onHand)) on hand")
                                    .font(.caption).foregroundStyle(.secondary)
                                Button("Change") {
                                    self.selectedStock = nil
                                    standalone = false
                                }
                            }
                        }
                    }
                } else if standalone {
                    Section("Inventory item") {
                        LabeledContent("Standalone asset") {
                            Button("Pull from inventory") { standalone = false }
                        }
                    }
                }
            }
            Section {
                TextField("Asset tag", text: $tag, prompt: Text("e.g. LT-1042"))
                    .autocorrectionDisabled()
                TextField("Name", text: $name, prompt: Text("e.g. Priya's MacBook Pro"))
                CategoryPicker(title: "Category", selection: $categoryId)
                TextField("Make", text: $make, prompt: Text("e.g. Apple"))
                TextField("Model", text: $model, prompt: Text("e.g. MacBook Pro 14\""))
                TextField("Serials", text: $serials, prompt: Text("Comma-separated, primary first"))
                    .autocorrectionDisabled()
            } header: {
                Text("Identity")
            } footer: {
                if !missing.isEmpty {
                    Text("Add \(ListFormatter.localizedString(byJoining: missing)) to \(existing == nil ? "create the asset" : "save").")
                        .font(.caption).foregroundStyle(.secondary)
                } else if let existing, tag.trimmed != existing.assetTag {
                    Text("Labels printed with \(existing.assetTag) will still scan.")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            Section {
                Picker("Status", selection: $status) {
                    ForEach(held ? AssetStatus.allCases : AssetStatus.editable) { Text($0.label).tag($0) }
                }
                .disabled(held)
                Picker("Condition", selection: $condition) { ForEach(AssetCondition.allCases) { Text($0.label).tag($0) } }
                LiveLocationPicker(title: "Location", selection: $locationId)
                    .disabled(held)
            } header: {
                Text("Status and location")
            } footer: {
                if held {
                    Text("Return the asset to change its status, or move it with a transfer.")
                        .font(.caption).foregroundStyle(.secondary)
                } else if existing == nil, let hint = stockLocationHint {
                    Text(hint)
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            if loadingFields {
                Section { HStack { ProgressView().controlSize(.small); Text("Loading category fields…").foregroundStyle(.secondary) } }
            } else if !fields.isEmpty {
                Section("\(category?.name ?? "Category") fields") {
                    ForEach(fields) { field in fieldEditor(field) }
                }
            }
            Section {
                Picker("Ownership", selection: $ownership) {
                    ForEach(AssetOwnership.allCases) { Text($0.label).tag($0) }
                }
                OptionalDateRow(title: "Purchase date", isOn: $hasPurchaseDate, date: $purchaseDate)
                OptionalDateRow(title: "Warranty ends", isOn: $hasWarranty, date: $warranty)
                TextField(ownership.costLabel, text: $cost, prompt: Text("1299.00"))
                TextField("Currency", text: $currency, prompt: Text("USD"))
                    .autocorrectionDisabled()
                    .onChange(of: currency) { _, value in
                        let code = String(value.uppercased().filter(\.isLetter).prefix(3))
                        if code != value { currency = code }
                    }
                TextField("Vendor", text: $vendor)
                TextField("Cost center", text: $costCenter, prompt: Text(costCenterPrompt))
            } header: {
                Text("Ownership and purchase")
            } footer: {
                Text(ownership == .owned
                     ? "Cost and currency are saved together. Leave both blank if you don't have them yet."
                     : "Not depreciated. Keep the lease terms on a lease contract.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            ExtraFieldsEditor(rows: $extra)
            if existing == nil, store.has("invoices") {
                Section {
                    LabeledContent("Invoice file") {
                        HStack {
                            if let invoiceFile {
                                Text(invoiceFile.lastPathComponent).lineLimit(1).truncationMode(.middle)
                                Button { self.invoiceFile = nil } label: { Image(systemName: "xmark.circle.fill") }
                                    .buttonStyle(.borderless)
                                    .help("Remove the file")
                            }
                            Button(invoiceFile == nil ? "Choose…" : "Change…") {
                                if let url = MacFiles.pick([.pdf, .jpeg, .png, .webP]) { invoiceFile = url }
                            }
                        }
                    }
                    TextField("Invoice number", text: $invoiceNumber, prompt: Text("INV-1042"))
                } header: {
                    Text("Invoice")
                } footer: {
                    Text("Optional. PDF, JPEG, PNG or WebP, up to 25 MB. The same file or number is stored once and can be linked to other assets and stock.")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            Section("Notes") {
                TextField("Notes", text: $notes, prompt: Text("Anything worth knowing about this asset"), axis: .vertical)
                    .labelsHidden()
                    .lineLimit(3...8)
            }
        }
    }

    private func openCreateStock() {
        stockError = nil
        newStockSku = ""
        newStockName = stockSearch.trimmed
        newStockCategoryId = nil
        newStockUnit = "each"
        newStockReorder = ""
        newStockCost = ""
        newStockCurrency = ""
        creatingStock = true
    }

    private func createStockAndContinue() async throws {
        var reorder: Int?
        if !newStockReorder.trimmed.isEmpty {
            guard let n = Int(newStockReorder.trimmed), n >= 0 else {
                throw NidusError(message: "Reorder point must be a whole number.")
            }
            reorder = n
        }
        let minor = Fmt.minor(from: newStockCost)
        if !newStockCost.trimmed.isEmpty && (minor == nil || minor! < 0) {
            throw NidusError(message: "Unit cost must be a positive amount with up to two decimal places.")
        }
        let code = newStockCurrency.trimmed.isEmpty ? "USD" : newStockCurrency.trimmed.uppercased()
        if minor != nil, code.count != 3 {
            throw NidusError(message: "Currency must be a 3-letter code, like USD.")
        }
        let id = try await store.convex.createStockItem(
            sku: newStockSku.trimmed,
            name: newStockName.trimmed,
            unit: newStockUnit.blankAsNil,
            description: nil,
            categoryId: newStockCategoryId,
            reorderPoint: reorder,
            condition: nil,
            unitCostMinor: minor,
            unitCurrency: minor == nil ? nil : code
        )
        creatingStock = false
        if let list = try? await store.convex.stockItems() { stockItems = list.items }
        await pickStockItem(id)
    }

    private func pickStockItem(_ id: ConvexID) async {
        stockError = nil
        pickingStock = true
        defer { pickingStock = false }
        do {
            async let detailTask = store.convex.stockItem(id)
            async let tagsTask = try? store.convex.suggestAssetTags(stockItemId: id, count: 1)
            let detail = try await detailTask
            let tags = await tagsTask ?? []
            selectedStock = detail
            tag = tags.first ?? ""
            name = detail.name
            if let catId = detail.categoryId, allCategories.contains(where: { $0.id == catId && $0.holdsAssets && !$0.isArchived }) {
                categoryId = catId
            } else {
                categoryId = nil
            }
            condition = detail.condition ?? .good
            cost = Fmt.major(detail.unitCostMinor)
            currency = detail.unitCurrency ?? ""
            locationId = detail.balances.first(where: { $0.quantity > 0 })?.locationId
        } catch {
            stockError = error.localizedDescription
        }
    }

    /// Assigned, or held by someone: status and location follow custody.
    private var held: Bool {
        guard let a = existing else { return false }
        return a.status == .assigned || a.assigneeId != nil || a.assigneePersonId != nil || a.assigneeLocationId != nil
    }

    private var costCenterPrompt: String {
        if let a = existing, (a.costCenter ?? "").isEmpty, let charged = a.chargedCostCenter, !charged.isEmpty {
            return "Holder's: \(charged)"
        }
        return "Holder's cost center"
    }

    @ViewBuilder private func fieldEditor(_ field: CategoryField) -> some View {
        let binding = Binding(get: { values[field.key] ?? "" }, set: { values[field.key] = $0 })
        let label = field.label + (field.required ? " *" : "")
        switch field.fieldType {
        case .boolean:
            Toggle(label, isOn: Binding(get: { binding.wrappedValue == "true" }, set: { binding.wrappedValue = $0 ? "true" : "false" }))
        case .select:
            Picker(label, selection: binding) {
                Text("—").tag("")
                ForEach(field.allowedValues, id: \.self) { Text($0).tag($0) }
            }
        case .date:
            OptionalDateRow(
                title: label,
                isOn: Binding(
                    get: { !binding.wrappedValue.isEmpty },
                    set: { binding.wrappedValue = $0 ? Fmt.dayString(Date()) : "" }
                ),
                date: Binding(
                    get: { Fmt.dayFormatter.date(from: binding.wrappedValue) ?? Date() },
                    set: { binding.wrappedValue = Fmt.dayString($0) }
                )
            )
        case .number:
            TextField(label, text: binding, prompt: Text("0"))
        case .text:
            TextField(label, text: binding)
        }
    }

    private func fill() {
        guard let a = existing else { return }
        tag = a.assetTag
        name = a.name
        make = a.make ?? ""
        model = a.model ?? ""
        serials = a.serials.sorted { $0.isPrimary && !$1.isPrimary }.map(\.serialRaw).joined(separator: ", ")
        costCenter = a.costCenter ?? ""
        categoryId = a.categoryId
        valuesCategory = a.categoryId
        status = a.status
        condition = a.condition
        locationId = a.locationId
        if let d = a.purchaseDate { hasPurchaseDate = true; purchaseDate = Fmt.localDay(fromUTC: d) }
        cost = Fmt.major(a.purchaseCostMinor)
        currency = a.purchaseCurrency ?? ""
        vendor = a.vendor ?? ""
        ownership = a.ownershipOrOwned
        if let w = a.warrantyExpiresAt { hasWarranty = true; warranty = Fmt.localDay(fromUTC: w) }
        notes = a.notes ?? ""
        extra = ExtraFieldsEditor.rows(a.extraFields)
        for value in a.customFields { values[value.key] = Self.plain(value.valueJson) }
    }

    private func loadFields() async {
        // A different category has different fields: don't carry the old values over.
        if categoryId != valuesCategory {
            values = [:]
            valuesCategory = categoryId
        }
        guard let categoryId else { category = nil; return }
        loadingFields = true
        defer { loadingFields = false }
        category = try? await store.convex.category(categoryId)
        for field in fields where values[field.key] == nil {
            if let json = field.defaultJson { values[field.key] = Self.plain(json) }
        }
    }

    private func submit() async throws {
        guard let categoryId else { return }
        var custom: [CustomFieldValue] = []
        for field in fields {
            let raw = (values[field.key] ?? "").trimmed
            if raw.isEmpty {
                if field.required { throw NidusError(message: "\(field.label) is required.") }
                continue
            }
            let json: String
            switch field.fieldType {
            case .text, .select, .date: json = String(data: try JSONEncoder().encode(raw), encoding: .utf8) ?? "\"\""
            case .number:
                guard let number = Double(raw) else { throw NidusError(message: "\(field.label) must be a number.") }
                json = number.rounded() == number && abs(number) < 1e15 ? String(Int(number)) : String(number)
            case .boolean: json = raw == "true" ? "true" : "false"
            }
            custom.append(CustomFieldValue(key: field.key, valueJson: json))
        }
        let minor = Fmt.minor(from: cost)
        if !cost.trimmed.isEmpty && (minor == nil || minor! < 0) {
            throw NidusError(message: "Purchase cost must be a positive amount with up to two decimal places.")
        }
        // Like the web: a cost with no currency is the company's usual USD; a currency with no cost is dropped.
        let code = currency.trimmed.isEmpty ? "USD" : currency.trimmed.uppercased()
        if minor != nil, code.count != 3 { throw NidusError(message: "Currency must be a 3-letter code, like USD.") }
        let extraFields = ExtraFieldsEditor.fields(extra)
        if extra.contains(where: { ($0.label.trimmed.isEmpty) != ($0.value.trimmed.isEmpty) }) {
            throw NidusError(message: "Each custom field needs both a name and a value.")
        }
        if existing == nil, !invoiceNumber.trimmed.isEmpty, invoiceFile == nil {
            throw NidusError(message: "Choose the invoice file, or clear the invoice number.")
        }
        var invoiceData: Data?
        if existing == nil, let invoiceFile {
            let data = try Data(contentsOf: invoiceFile)
            if data.count > 25 * 1024 * 1024 { throw NidusError(message: "The invoice file is over 25 MB.") }
            invoiceData = data
        }
        let serialList = serials.split(whereSeparator: { $0 == "," || $0 == "\n" })
            .map { String($0).trimmed }
            .filter { !$0.isEmpty }
            .enumerated()
            .map { AssetSerial(serialRaw: $0.element, isPrimary: $0.offset == 0) }
        let center = costCenter.trimmed
        let input = AssetInput(
            assetId: existing?.id, assetTag: tag.trimmed, categoryId: categoryId, name: name.trimmed,
            make: make.blankAsNil, model: model.blankAsNil, condition: condition, status: held ? existing!.status : status,
            locationId: held ? existing?.locationId : locationId,
            purchaseDate: hasPurchaseDate ? Fmt.utcMidnight(purchaseDate) : nil,
            purchaseCostMinor: minor, purchaseCurrency: minor == nil ? nil : code,
            vendor: vendor.blankAsNil, warrantyExpiresAt: hasWarranty ? Fmt.utcMidnight(warranty) : nil,
            // Sent only when it changed (or is not owned on create), so an older server never sees it unasked.
            ownership: ownership == (existing?.ownershipOrOwned ?? .owned) ? nil : ownership,
            notes: notes.blankAsNil,
            serials: serialList, customFields: fields.isEmpty && existing?.categoryId == categoryId ? existing?.customFields ?? [] : custom,
            extraFields: extraFields,
            costCenter: existing == nil ? (center.isEmpty ? nil : Nullable(center)) : Nullable(center.isEmpty ? nil : center),
            stockItemId: existing == nil ? selectedStock?.id : nil
        )
        if let existing {
            try await store.convex.updateAsset(input)
            saved(existing.id)
            return
        }
        let id = try await store.convex.createAsset(input)
        if let invoiceFile, let invoiceData {
            do {
                try await store.convex.uploadInvoice(
                    invoiceData, fileName: invoiceFile.lastPathComponent, contentType: MacFiles.contentType(of: invoiceFile),
                    number: invoiceNumber.blankAsNil, assetId: id, stockItemId: nil
                )
            } catch {
                // The sheet closes once the asset exists, so say it after, on the window.
                MacAlert.later("The asset was created, but the invoice wasn't saved", error.localizedDescription + " Link it from the asset page.")
            }
        }
        saved(id)
    }

    static func plain(_ json: String) -> String {
        guard let data = json.data(using: .utf8),
              let value = try? JSONSerialization.jsonObject(with: data, options: .fragmentsAllowed) else { return "" }
        if let string = value as? String { return string }
        if let number = value as? NSNumber {
            if CFGetTypeID(number) == CFBooleanGetTypeID() { return number.boolValue ? "true" : "false" }
            return number.stringValue
        }
        return ""
    }
}

// MARK: - Custody sheets

struct AssignSheet: View {
    @Environment(SessionStore.self) private var store
    let asset: AssetDetail
    let done: () -> Void
    @State private var toLocation = false
    @State private var person: Recipient?
    @State private var location: ConvexID?
    @State private var notes = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Assign \(asset.assetTag)", action: "Assign", disabled: toLocation ? location == nil : person == nil, runner: runner, submit: {
            if toLocation {
                guard let location else { return }
                try await store.convex.assignToLocation(asset.id, locationId: location, notes: notes.blankAsNil)
            } else {
                guard let person else { return }
                try await store.convex.assign(asset.id, to: person, notes: notes.blankAsNil)
            }
            done()
        }) {
            Picker("Assign to", selection: $toLocation) {
                Text("Person").tag(false)
                Text("Location").tag(true)
            }
            .pickerStyle(.segmented)
            if toLocation {
                LiveLocationPicker(title: "Location", selection: $location)
                Text("For things that live in a place, such as a room display or a shared printer. The asset moves there and nobody signs for it.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            } else {
                RecipientField(title: "Person", selection: $person)
            }
            TextField("Notes", text: $notes)
        }
    }
}

struct ReturnSheet: View {
    @Environment(SessionStore.self) private var store
    let asset: AssetDetail
    let done: () -> Void
    @State private var condition: AssetCondition = .good
    @State private var location: ConvexID?
    @State private var notes = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Return \(asset.assetTag)", action: "Return to Stock", runner: runner, submit: {
            try await store.convex.returnToStock(asset.id, condition: condition, locationId: location, notes: notes.blankAsNil)
            done()
        }) {
            Picker("Condition", selection: $condition) { ForEach(AssetCondition.allCases) { Text($0.label).tag($0) } }
            LiveLocationPicker(title: "Location", selection: $location)
            TextField("Notes", text: $notes)
        }
        .onAppear { condition = asset.condition; location = asset.locationId }
    }
}

struct LinkProjectSheet: View {
    @Environment(SessionStore.self) private var store
    let assetId: ConvexID
    let done: () -> Void
    @State private var options: [ProjectOption] = []
    @State private var project: ConvexID?
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Add to Project", action: "Add", disabled: project == nil, runner: runner, submit: {
            guard let project else { return }
            try await store.convex.linkAssetToProject(project, assetId: assetId)
            done()
        }) {
            Picker("Project", selection: $project) {
                Text("Choose…").tag(ConvexID?.none)
                ForEach(options) { Text($0.label).tag(ConvexID?.some($0.id)) }
            }
        }
        .task { options = (try? await store.convex.projectOptions()) ?? [] }
    }
}

private struct MacLinkAssetInventorySheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let asset: AssetDetail
    let done: () -> Void

    enum StockAction: String, CaseIterable, Identifiable {
        case none, add, pull
        var id: String { rawValue }
        var label: String {
            switch self {
            case .none: "Don't change inventory count"
            case .add: "Add 1 unit to inventory (+1)"
            case .pull: "Pull 1 unit from inventory (-1)"
            }
        }
    }

    @State private var items: [StockItem] = []
    @State private var categories: [Category] = []
    @State private var loaded = false
    @State private var search = ""
    @State private var selectedId: ConvexID?
    @State private var stockDetail: StockDetail?
    @State private var stockAction: StockAction = .none
    @State private var locationId: ConvexID?
    @State private var markOwned = false
    @State private var creatingStock = false
    @State private var newSku = ""
    @State private var newName = ""
    @State private var newCategoryId: ConvexID?
    @State private var error: String?
    @State private var busy = false

    private var eligibleItems: [StockItem] {
        let allowedIds = Set(categories.filter { $0.holdsAssets && !$0.isArchived }.map(\.id))
        let base = items.filter { item in
            if item.id == asset.stockItem?.id { return true }
            guard let catId = item.categoryId else { return false }
            return allowedIds.contains(catId)
        }
        let term = search.trimmed.lowercased()
        let filtered = term.isEmpty ? base : base.filter {
            $0.sku.lowercased().contains(term)
            || $0.name.lowercased().contains(term)
            || ($0.categoryName?.lowercased().contains(term) ?? false)
        }
        return filtered.sorted { $0.sku.localizedStandardCompare($1.sku) == .orderedAscending }
    }

    private var availableActions: [StockAction] {
        store.can("inventory.write") ? [.none, .add, .pull] : [.none, .pull]
    }

    private var onHandAtLocation: Int {
        guard let locationId, let stockDetail else { return 0 }
        return Int(stockDetail.balances.first { $0.locationId == locationId }?.quantity ?? 0)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(creatingStock ? "New Inventory Item" : "Connect \(asset.assetTag) to Inventory")
                        .font(.headline)
                    Text(creatingStock
                         ? "Create an Assets and stock SKU, then choose whether to change stock on hand."
                         : "Pick an inventory SKU and choose whether to add 1, pull 1, or leave counts unchanged.")
                        .font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                if !creatingStock, store.can("inventory.write") {
                    Button("New Item", systemImage: "plus") {
                        newSku = ""
                        newName = search.trimmed.isEmpty ? asset.name : search.trimmed
                        newCategoryId = nil
                        error = nil
                        creatingStock = true
                    }
                }
            }
            .padding()

            Divider()

            if creatingStock {
                Form {
                    TextField("SKU", text: $newSku, prompt: Text("MBP-14-M4")).autocorrectionDisabled()
                    TextField("Name", text: $newName, prompt: Text(asset.name))
                    CategoryPicker(title: "Category", selection: $newCategoryId, holding: "both", allowNone: true)
                    if let error { Text(error).foregroundStyle(.red) }
                }
                .formStyle(.grouped)
                .frame(height: 240)
            } else {
                Form {
                    Section("Inventory item") {
                        TextField("Search SKU, name, or category…", text: $search)
                        if !loaded {
                            HStack(spacing: 8) {
                                ProgressView().controlSize(.small)
                                Text("Loading inventory…").foregroundStyle(.secondary)
                            }
                        } else if eligibleItems.isEmpty {
                            Text("No matching Assets and stock items.").foregroundStyle(.secondary)
                        } else {
                            Picker("SKU", selection: $selectedId) {
                                Text("Choose…").tag(ConvexID?.none)
                                ForEach(eligibleItems) { item in
                                    Text("\(item.sku) · \(item.name) (\(Int(item.onHand ?? 0)) on hand)")
                                        .tag(ConvexID?.some(item.id))
                                }
                            }
                        }
                    }

                    Section {
                        Picker("Inventory count", selection: $stockAction) {
                            ForEach(availableActions) { action in
                                Text(action.label).tag(action)
                            }
                        }
                        .pickerStyle(.radioGroup)
                        if stockAction != .none {
                            LiveLocationPicker(title: "Location", selection: $locationId)
                            if locationId != nil, stockDetail != nil {
                                Text(stockAction == .add
                                     ? "\(onHandAtLocation) on hand here → becomes \(onHandAtLocation + 1)."
                                     : onHandAtLocation >= 1
                                        ? "\(onHandAtLocation) on hand here → becomes \(onHandAtLocation - 1)."
                                        : "0 on hand at this location. Choose a stocked location or leave counts unchanged.")
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    } header: {
                        Text("Inventory count")
                    }

                    if asset.ownershipOrOwned != .owned {
                        Section {
                            Toggle("Mark asset as Owned (lease buyout)", isOn: $markOwned)
                        }
                    }

                    if let error {
                        Section { Text(error).foregroundStyle(.red) }
                    }
                }
                .formStyle(.grouped)
                .frame(height: 360)
            }

            Divider()

            HStack {
                if creatingStock {
                    Button("Back") { creatingStock = false; error = nil }
                } else if asset.stockItem != nil {
                    Button("Disconnect", role: .destructive) { Task { await disconnect() } }
                        .disabled(busy)
                }
                Spacer()
                Button("Cancel", role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
                if creatingStock {
                    Button("Create & Select") { Task { await createItem() } }
                        .keyboardShortcut(.defaultAction)
                        .disabled(newSku.trimmed.isEmpty || newName.trimmed.isEmpty || busy)
                } else {
                    Button(stockAction == .add ? "Connect & Add 1" : stockAction == .pull ? "Connect & Pull 1" : "Save Link") {
                        Task { await submit() }
                    }
                    .keyboardShortcut(.defaultAction)
                    .disabled(selectedId == nil || (stockAction != .none && locationId == nil) || (stockAction == .pull && stockDetail != nil && onHandAtLocation < 1) || busy)
                }
            }
            .padding()
        }
        .frame(width: 560)
        .task {
            selectedId = asset.stockItem?.id
            locationId = asset.locationId
            async let listTask = try? store.convex.stockItems()
            async let catsTask = try? store.convex.categories()
            items = await listTask?.items ?? []
            categories = await catsTask ?? []
            loaded = true
        }
        .task(id: selectedId) {
            guard let selectedId else { stockDetail = nil; return }
            stockDetail = try? await store.convex.stockItem(selectedId)
        }
        .onChange(of: stockAction) { _, next in
            if next == .pull, let detail = stockDetail, onHandAtLocation < 1,
               let stocked = detail.balances.first(where: { $0.quantity > 0 }) {
                locationId = stocked.locationId
            }
        }
    }

    private func createItem() async {
        busy = true
        error = nil
        defer { busy = false }
        do {
            let id = try await store.convex.createStockItem(sku: newSku.trimmed, name: newName.trimmed, categoryId: newCategoryId, unitCostMinor: nil, unitCurrency: nil)
            if let list = try? await store.convex.stockItems() { items = list.items }
            selectedId = id
            creatingStock = false
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func submit() async {
        guard let selectedId else { return }
        busy = true
        error = nil
        defer { busy = false }
        do {
            try await store.convex.linkAssetInventory(
                assetId: asset.id,
                stockItemId: selectedId,
                stockAction: stockAction.rawValue,
                locationId: stockAction == .none ? nil : locationId,
                markOwned: markOwned
            )
            done()
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func disconnect() async {
        busy = true
        error = nil
        defer { busy = false }
        do {
            try await store.convex.linkAssetInventory(assetId: asset.id, stockItemId: nil)
            done()
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}
