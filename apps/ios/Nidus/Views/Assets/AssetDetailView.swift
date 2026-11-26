import PhotosUI
import SwiftUI

struct AssetDetailView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Router.self) private var router
    let assetId: ConvexID

    @State private var state: Loadable<AssetDetail> = .loading
    @State private var assignments: [AssetAssignment] = []
    @State private var photos: [Attachment] = []
    @State private var sheet: AssetSheet?
    @State private var confirmArchive = false
    @State private var actionError: String?
    @State private var takingPhotos = false
    @State private var uploading = false
    @State private var uploadProgress: (done: Int, total: Int)?
    @State private var links: [(String, String, URL)] = []
    @State private var tickets: AssetTickets?
    @State private var invoices: [Invoice] = []
    @State private var suggestion: IntuneSuggestion.Suggestion?
    @State private var confirmPurge = false
    @State private var showingLabel = false
    @State private var linkingTicket = false
    @State private var uploadingInvoice = false
    @State private var photoToRemove: Attachment?
    /// Bumped on every reload, so the sections that load on their own refresh too.
    @State private var refresh = 0
    @Environment(\.dismiss) private var dismissView

    enum AssetSheet: String, Identifiable {
        case edit, assign, returnAsset, move, invoice, ticket, project, linkInventory
        var id: String { rawValue }
    }

    var body: some View {
        LoadableView(state: state, retry: load) { asset in
            List {
                header(asset)
                ErrorSection(message: actionError)
                if let suggestion, asset.assigneeName == nil, !asset.isArchived, store.can("assets.assign") {
                    Section {
                        VStack(alignment: .leading, spacing: 8) {
                            Label("Intune says \(suggestion.displayName ?? suggestion.userPrincipalName) uses this device.", systemImage: "sparkles")
                            if suggestion.matched {
                                Button("Assign to \(suggestion.displayName ?? "them")") {
                                    Task { await perform { try await store.convex.assignFromIntune(asset.id, userId: suggestion.userId, personId: suggestion.personId) } }
                                }
                                .buttonStyle(.glassProminent)
                            } else {
                                Text("No one in Nidus matches \(suggestion.userPrincipalName) yet.").font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
                actions(asset)
                details(asset)
                purchase(asset)
                if !asset.extraFields.isEmpty {
                    Section("Custom fields") {
                        ForEach(asset.extraFields, id: \.label) { field in
                            LabeledContent(field.label, value: field.value)
                        }
                    }
                }
                if !assignments.isEmpty {
                    Section("Custody") {
                        ForEach(assignments) { row in
                            VStack(alignment: .leading, spacing: 2) {
                                HStack {
                                    Text(row.assigneeName).font(.body.weight(.medium))
                                    Spacer()
                                    Text(row.status == "active" ? "Holding" : "Returned")
                                        .font(.caption)
                                        .foregroundStyle(row.status == "active" ? .blue : .secondary)
                                }
                                Text(custodyLine(row)).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
                if !links.isEmpty {
                    Section("Device management") {
                        ForEach(links, id: \.0) { link in
                            Link(destination: link.2) { Label(link.1, systemImage: "arrow.up.forward.app") }
                        }
                    }
                }
                if let tickets, store.can("support.read"), !tickets.tickets.isEmpty || tickets.connector.connected {
                    Section {
                        ForEach(tickets.reviews.filter { $0.status == "open" }) { review in
                            Label("Replacement review: \(review.liveQualifyingTicketCount.whole) tickets in 90 days", systemImage: "exclamationmark.triangle.fill")
                                .foregroundStyle(.orange)
                        }
                        if tickets.tickets.isEmpty { Text("No linked tickets").foregroundStyle(.secondary) }
                        ForEach(tickets.tickets) { ticket in
                            TicketRow(ticket: ticket, canClassify: store.can("support.write")) { value in
                                Task { await perform { try await store.convex.classify(ticket.id, value) } }
                            }
                        }
                        if store.can("support.write") {
                            Button("Link a ticket", systemImage: "link.badge.plus") { sheet = .ticket }
                        }
                        if let url = tickets.connector.newTicketUrl.flatMap(URL.init(string:)) {
                            Link(destination: url) { Label("New Freshdesk ticket", systemImage: "plus.bubble") }
                        }
                    } header: {
                        Text("Tickets")
                    }
                }
                if store.has("invoices"), !invoices.isEmpty || store.can("assets.write") {
                    Section("Invoices") {
                        ForEach(invoices) { invoice in
                            RouteLink(Route.invoice(invoice.id)) { InvoiceRow(invoice: invoice) }
                        }
                        if store.can("assets.write") {
                            Button("Attach invoice", systemImage: "paperclip") { sheet = .invoice }
                        }
                    }
                }
                LeaseReturnSection(asset: asset, refresh: refresh) { await load() }
                RecordProjectsSection(kind: "asset", targetId: asset.id, refresh: refresh)
                if let notes = asset.notes?.nilIfBlank {
                    Section("Notes") { Text(notes) }
                }
                if !asset.history.isEmpty {
                    Section("History") {
                        ForEach(Array(asset.history.enumerated()), id: \.offset) { _, event in
                            LabeledContent(readableAction(event.action)) {
                                Text(event.createdAt.date, format: .dateTime.month().day().year().hour().minute())
                            }
                            .font(.subheadline)
                        }
                    }
                }
            }
            .navigationTitle(asset.assetTag)
            .toolbar { toolbar(asset) }
            .sheet(item: $sheet) { sheet in
                switch sheet {
                case .edit: AssetFormView(existing: asset) { _ in Task { await load() } }
                case .assign: AssignAssetSheet(asset: asset) { Task { await load() } }
                case .returnAsset: ReturnAssetSheet(asset: asset) { Task { await load() } }
                case .move: MoveAssetSheet(asset: asset) { Task { await load() } }
                case .invoice: InvoiceUploadSheet(assetId: asset.id, stockItemId: nil) { Task { await load() } }
                case .ticket: LinkTicketSheet(assetTag: asset.assetTag) { Task { await load() } }
                case .project: AddAssetToProjectSheet(asset: asset) {}
                case .linkInventory: LinkAssetInventorySheet(asset: asset) { Task { await load() } }
                }
            }
            .confirmationDialog("Archive \(asset.name)?", isPresented: $confirmArchive, titleVisibility: .visible) {
                Button("Archive", role: .destructive) { Task { await perform { try await store.convex.archiveAsset(asset.id) } } }
            } message: {
                Text("Archived assets leave lists and counts. You can restore it later.")
            }
            .confirmationDialog(
                "Remove this photo?",
                isPresented: Binding(get: { photoToRemove != nil }, set: { if !$0 { photoToRemove = nil } }),
                titleVisibility: .visible,
                presenting: photoToRemove
            ) { photo in
                Button("Remove photo", role: .destructive) {
                    Task { await perform { try await store.convex.removePhoto(photo.id, from: asset.id) } }
                }
            } message: { _ in
                Text("The photo is deleted from this asset and cannot be recovered.")
            }
            .sheet(isPresented: $showingLabel) { LabelSheet(code: asset.assetTag, title: asset.name, subtitle: asset.primarySerial.map { "S/N \($0)" }) }
            .confirmationDialog("Delete \(asset.name) permanently?", isPresented: $confirmPurge, titleVisibility: .visible) {
                Button("Delete permanently", role: .destructive) {
                    Task {
                        actionError = nil
                        do {
                            try await store.convex.purgeAsset(asset.id)
                            dismissView()
                        } catch {
                            actionError = error.localizedDescription
                        }
                    }
                }
            } message: {
                Text("This removes the asset, its history and photos. It cannot be undone. A discovered device shows up in Discovery again.")
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
        .fullScreenCover(isPresented: $takingPhotos) {
            PhotoCaptureView(title: "Asset photos") { images in
                Task { await upload(images) }
            }
        }
    }

    // MARK: Sections

    /// The holder and location open their own pages. Borderless, so each tap
    /// reaches its own button inside the shared header row.
    @ViewBuilder
    private func headerLink(_ title: String, systemImage: String, route: Route?) -> some View {
        if let route {
            Button { router.open(route) } label: {
                Label(title, systemImage: systemImage)
            }
            .buttonStyle(.borderless)
        } else {
            Label(title, systemImage: systemImage).foregroundStyle(.secondary)
        }
    }

    private func holderRoute(_ asset: AssetDetail, name: String) -> Route? {
        if asset.assigneeKind == "location", let locationId = asset.assigneeLocationId {
            return .location(locationId)
        }
        if asset.assigneeKind == "directory", let personId = asset.assigneePersonId {
            return .directoryPerson(personId: personId, name: name)
        }
        if let userId = asset.assigneeId {
            return .account(userId: userId, name: name, personId: asset.assigneePersonId)
        }
        return nil
    }

    @ViewBuilder
    private func header(_ asset: AssetDetail) -> some View {
        Section {
            VStack(alignment: .leading, spacing: 12) {
                if !photos.isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(photos) { photo in
                                AsyncImage(url: photo.url.flatMap(URL.init(string:))) { image in
                                    image.resizable().scaledToFill()
                                } placeholder: {
                                    Rectangle().fill(.quaternary)
                                }
                                .frame(width: photos.count == 1 ? 320 : 200, height: 180)
                                .clipShape(.rect(cornerRadius: 14))
                                .contentShape(.contextMenuPreview, .rect(cornerRadius: 14))
                                .overlay(alignment: .topLeading) {
                                    if photo.isPreview, photos.count > 1 {
                                        Text("Preview").font(.caption2.weight(.semibold))
                                            .padding(.horizontal, 6).padding(.vertical, 2)
                                            .background(.ultraThinMaterial, in: .capsule)
                                            .padding(8)
                                    }
                                }
                                .contextMenu {
                                    if store.can("assets.write"), !photo.isPreview {
                                        Button("Use as preview", systemImage: "star") {
                                            Task { await perform { try await store.convex.call("mutation", "attachments:setPreview", Args(values: ["assetId": AnyEncodable(asset.id), "attachmentId": AnyEncodable(photo.id)])) } }
                                        }
                                    }
                                    if store.can("assets.write") {
                                        Button("Remove photo", systemImage: "trash", role: .destructive) {
                                            photoToRemove = photo
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                VStack(alignment: .leading, spacing: 6) {
                    Text(asset.name).font(.title2.bold())
                    HStack {
                        StatusBadge(status: asset.status)
                        if asset.isArchived {
                            Text("Archived").font(.caption.weight(.semibold)).foregroundStyle(.orange)
                        }
                        if asset.sourceAbsentSince != nil {
                            Label("Missing from source", systemImage: "questionmark.circle")
                                .font(.caption)
                                .foregroundStyle(.orange)
                        }
                    }
                    if let holder = asset.assigneeName {
                        headerLink(holder, systemImage: asset.assigneeKind == "location" ? "mappin.and.ellipse" : "person.fill", route: holderRoute(asset, name: holder))
                    }
                    if let location = asset.locationName, asset.assigneeKind != "location" {
                        headerLink(location, systemImage: "mappin", route: asset.locationId.map(Route.location))
                    }
                }
            }
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets(top: 8, leading: 4, bottom: 8, trailing: 4))
        }
    }

    @ViewBuilder
    private func actions(_ asset: AssetDetail) -> some View {
        if !asset.isArchived {
            Section {
                HStack(spacing: 10) {
                    if store.can("assets.assign") {
                        if asset.assigneeName != nil || asset.status == .assigned {
                            ActionButton(title: "Return", systemImage: "arrow.uturn.backward") { sheet = .returnAsset }
                        } else {
                            ActionButton(title: "Assign", systemImage: "person.badge.plus") { sheet = .assign }
                        }
                    }
                    if store.can("assets.write") {
                        ActionButton(title: "Move", systemImage: "arrow.left.arrow.right") { sheet = .move }
                        Button { takingPhotos = true } label: {
                            VStack(spacing: 4) {
                                if uploading { ProgressView() } else { Image(systemName: "camera") }
                                Text(uploadProgress.map { "\($0.done)/\($0.total)" } ?? "Photo").font(.caption).monospacedDigit()
                            }
                            .frame(maxWidth: .infinity, minHeight: 44)
                        }
                        .buttonStyle(.glass)
                        .disabled(uploading)
                    }
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
            }
        }
    }

    @ViewBuilder
    private func details(_ asset: AssetDetail) -> some View {
        Section("Details") {
            LabeledContent("Tag") { Text(asset.assetTag).monospaced().textSelection(.enabled) }
            if let stock = asset.stockItem {
                RouteLink(.stock(stock.id)) {
                    LabeledContent("Inventory item") {
                        Text("\(stock.sku) · \(stock.name)")
                    }
                }
            } else if store.can("assets.write"), !asset.isArchived {
                Button("Connect to inventory", systemImage: "shippingbox") {
                    sheet = .linkInventory
                }
            }
            LabeledContent("Category", value: asset.categoryName)
            LabeledContent("Condition", value: asset.conditionLabel)
            if let make = asset.make { LabeledContent("Make", value: make) }
            if let model = asset.model { LabeledContent("Model", value: model) }
            ForEach(asset.serials, id: \.serialRaw) { serial in
                LabeledContent(serial.isPrimary ? "Serial" : "Other serial") {
                    Text(serial.serialRaw).monospaced().textSelection(.enabled)
                }
            }
            if !asset.previousTags.isEmpty {
                LabeledContent("Previous tags", value: asset.previousTags.map(\.tag).joined(separator: ", "))
            }
            if !asset.discoverySources.isEmpty {
                LabeledContent("Discovered by", value: asset.discoverySources.map { $0.capitalized }.joined(separator: ", "))
            }
            if let locationId = asset.locationId, let name = asset.locationName {
                RouteLink(Route.location(locationId)) {
                    LabeledContent("Location", value: name)
                }
            }
            if let userId = asset.assigneeId, let name = asset.assigneeName, store.can("people.read") {
                RouteLink(Route.account(userId: userId, name: name, personId: asset.assigneePersonId)) {
                    LabeledContent("Held by", value: name)
                }
            } else if let personId = asset.assigneePersonId, let name = asset.assigneeName, store.can("people.read") {
                RouteLink(Route.directoryPerson(personId: personId, name: name)) {
                    LabeledContent("Held by", value: name)
                }
            } else if asset.assigneeKind == "location", let name = asset.assigneeName {
                LabeledContent("Assigned to", value: name)
            }
        }
    }

    @ViewBuilder
    private func purchase(_ asset: AssetDetail) -> some View {
        let ownership = asset.ownershipOrOwned
        if ownership != .owned || asset.vendor != nil || asset.purchaseDate != nil || asset.purchaseCostMinor != nil || asset.warrantyExpiresAt != nil || asset.costCenter != nil || asset.chargedCostCenter != nil {
            Section("Ownership and purchase") {
                LabeledContent("Ownership", value: ownership.label)
                if let vendor = asset.vendor { LabeledContent("Vendor", value: vendor) }
                if let date = asset.purchaseDate {
                    LabeledContent("Purchased", value: date.storedDayText)
                }
                if let cost = asset.purchaseCostMinor {
                    LabeledContent(ownership == .owned ? "Cost" : "Buyout value") {
                        Text(cost / 100, format: .currency(code: asset.purchaseCurrency ?? "USD"))
                    }
                }
                if ownership != .owned {
                    LabeledContent("Book value") { Text("Not depreciated").foregroundStyle(.secondary) }
                } else if let book = asset.bookValueMinor, asset.purchaseCurrency != nil {
                    LabeledContent("Book value") {
                        Text(book / 100, format: .currency(code: asset.purchaseCurrency ?? "USD"))
                    }
                }
                if let center = asset.costCenter ?? asset.chargedCostCenter.map({ "\($0) (holder's)" }) {
                    LabeledContent("Cost center", value: center)
                }
                if let warranty = asset.warrantyExpiresAt {
                    LabeledContent("Warranty ends") {
                        Text(warranty.storedDayText)
                            .foregroundStyle(warranty.date < .now ? .red : .primary)
                    }
                }
            }
        }
    }

    @ToolbarContentBuilder
    private func toolbar(_ asset: AssetDetail) -> some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            Menu("More", systemImage: "ellipsis") {
                Button("Label", systemImage: "qrcode") { showingLabel = true }
                ShareLink(item: asset.assetTag, subject: Text(asset.name)) {
                    Label("Share tag", systemImage: "square.and.arrow.up")
                }
                Button("Copy tag", systemImage: "doc.on.doc") { UIPasteboard.general.string = asset.assetTag }
                if store.can("assets.write"), !asset.isArchived {
                    Button(asset.stockItem == nil ? "Connect to inventory" : "Change inventory link", systemImage: "shippingbox") {
                        sheet = .linkInventory
                    }
                }
                if store.has("projects"), store.can("projects.write"), !asset.isArchived {
                    Button("Add to project", systemImage: "folder.badge.plus") { sheet = .project }
                }
                if store.can("assets.archive") {
                    Divider()
                    if asset.isArchived {
                        Button("Restore", systemImage: "arrow.uturn.backward") {
                            Task { await perform { try await store.convex.restoreAsset(asset.id) } }
                        }
                        if asset.hardDeleteEnabled {
                            Button("Delete permanently", systemImage: "trash", role: .destructive) { confirmPurge = true }
                        }
                    } else {
                        Button("Archive", systemImage: "archivebox", role: .destructive) { confirmArchive = true }
                    }
                }
            }
        }
        if store.can("assets.write"), !asset.isArchived {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Edit") { sheet = .edit }
            }
        }
    }

    // MARK: Data

    private func custodyLine(_ row: AssetAssignment) -> String {
        var parts = ["Since \(row.assignedAt.date.formatted(date: .abbreviated, time: .omitted))"]
        if let returned = row.returnedAt {
            parts = ["\(row.assignedAt.date.formatted(date: .abbreviated, time: .omitted)) – \(returned.date.formatted(date: .abbreviated, time: .omitted))"]
        }
        if row.handoffComplete {
            parts.append("signed\(row.signerName.map { " by \($0)" } ?? "")")
        } else if row.acknowledgmentStatus == "pending" {
            parts.append("waiting for signature")
        } else if row.acknowledgmentStatus == "declined" {
            parts.append("declined")
        }
        return parts.joined(separator: " · ")
    }

    private func load() async {
        refresh += 1
        do {
            let asset = try await store.convex.asset(assetId)
            state = .loaded(asset)
            router.recents.remember(RecentItem(kind: .asset, recordId: asset.id, title: asset.name, subtitle: asset.assetTag))
            async let custody = try? store.convex.assetAssignments(assetId)
            async let pictures = try? store.convex.photos(for: assetId)
            assignments = await custody?.assignments ?? []
            photos = await pictures ?? []
            let convex = store.convex
            let canSupport = store.can("support.read")
            let canAssign = asset.assigneeName == nil && store.can("assets.assign")
            async let intune = try? convex.deviceLink("intuneDeviceLink", assetId: assetId)
            async let datto = try? convex.deviceLink("dattoDeviceLink", assetId: assetId)
            async let remote = try? convex.deviceLink("dattoWebRemoteLink", assetId: assetId)
            async let support = canSupport ? try? convex.assetTickets(assetId) : nil
            async let bills = try? convex.invoicesFor(assetId: assetId)
            async let hint = canAssign ? try? convex.intuneSuggestion(assetId) : nil
            var found: [(String, String, URL)] = []
            if case let .ready(url)? = await intune { found.append(("intune", "Open in Intune", url)) }
            if case let .ready(url)? = await datto { found.append(("datto", "Open in Datto RMM", url)) }
            if case let .ready(url)? = await remote { found.append(("remote", "Datto web remote", url)) }
            links = found
            tickets = await support
            invoices = await bills ?? []
            suggestion = await hint?.suggestion
        } catch {
            if state.value == nil { state = .failed(error.localizedDescription) }
            else { actionError = error.localizedDescription }
        }
    }

    private func perform(_ action: () async throws -> Void) async {
        actionError = nil
        do {
            try await action()
            await load()
        } catch {
            actionError = error.localizedDescription
        }
    }

    private func upload(_ images: [UIImage]) async {
        guard !images.isEmpty else { return }
        uploading = true
        uploadProgress = (0, images.count)
        defer {
            uploading = false
            uploadProgress = nil
        }
        await perform {
            for (index, image) in images.enumerated() {
                guard let jpeg = image.resizedForUpload().jpegData(compressionQuality: 0.72) else {
                    throw NidusError(message: "Photo \(index + 1) could not be read.")
                }
                try await store.convex.uploadPhoto(jpeg, contentType: "image/jpeg", to: assetId)
                uploadProgress = (index + 1, images.count)
            }
        }
    }
}

struct ActionButton: View {
    let title: String
    let systemImage: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 4) {
                Image(systemName: systemImage)
                Text(title).font(.caption)
            }
            .frame(maxWidth: .infinity, minHeight: 44)
        }
        .buttonStyle(.glass)
    }
}

extension UIImage {
    /// Longest side at most 1600 px (matches web photo uploads), so uploads stay small.
    func resizedForUpload(maxSide: CGFloat = 1600) -> UIImage {
        let longest = max(size.width, size.height)
        guard longest > maxSide else { return self }
        let scale = maxSide / longest
        let target = CGSize(width: size.width * scale, height: size.height * scale)
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        return UIGraphicsImageRenderer(size: target, format: format).image { _ in
            draw(in: CGRect(origin: .zero, size: target))
        }
    }
}

private struct LinkAssetInventorySheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let asset: AssetDetail
    let saved: () -> Void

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
    @State private var locations: [Location] = []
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
    @State private var busy = false
    @State private var error: String?

    private var eligibleItems: [StockItem] {
        let allowedCatIds = Set(categories.filter { $0.holdsAssets && !$0.isArchived }.map(\.id))
        let base = items.filter { item in
            if item.id == asset.stockItem?.id { return true }
            guard let catId = item.categoryId else { return false }
            return allowedCatIds.contains(catId)
        }
        let term = search.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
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
        NavigationStack {
            Group {
                if creatingStock {
                    Form {
                        Section {
                            TextField("SKU", text: $newSku, prompt: Text("MBP-14-M4"))
                                .textInputAutocapitalization(.characters)
                                .autocorrectionDisabled()
                                .monospaced()
                            TextField("Name", text: $newName, prompt: Text(asset.name))
                            Picker("Category", selection: $newCategoryId) {
                                Text("None").tag(ConvexID?.none)
                                ForEach(categories.filter { $0.kind == "both" && !$0.isArchived }) { cat in
                                    Text(cat.name).tag(ConvexID?.some(cat.id))
                                }
                            }
                        } header: {
                            Text("New inventory item")
                        } footer: {
                            Text("Uses an \"Assets and stock\" category so this SKU stays available for assets.")
                        }
                        ErrorSection(message: error)
                    }
                } else {
                    Form {
                        Section {
                            if !loaded {
                                HStack {
                                    ProgressView()
                                    Text("Loading inventory…").foregroundStyle(.secondary)
                                }
                            } else {
                                TextField("Search SKU, name, or category", text: $search)
                                    .autocorrectionDisabled()
                                if eligibleItems.isEmpty {
                                    Text("No matching Assets and stock items.")
                                        .foregroundStyle(.secondary)
                                } else {
                                    ForEach(eligibleItems) { item in
                                        Button {
                                            selectedId = item.id
                                        } label: {
                                            HStack {
                                                VStack(alignment: .leading, spacing: 2) {
                                                    Text(item.name).foregroundStyle(.primary)
                                                    Text(item.sku).font(.caption.monospaced()).foregroundStyle(.secondary)
                                                }
                                                Spacer()
                                                Text("\(Int(item.onHand ?? 0)) on hand")
                                                    .font(.caption)
                                                    .foregroundStyle(.secondary)
                                                if selectedId == item.id {
                                                    Image(systemName: "checkmark")
                                                        .foregroundStyle(Color.accentColor)
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                            if store.can("inventory.write") {
                                Button("New inventory item", systemImage: "plus") {
                                    newSku = ""
                                    newName = search.nilIfBlank ?? asset.name
                                    newCategoryId = nil
                                    error = nil
                                    creatingStock = true
                                }
                            }
                        } header: {
                            Text("Inventory item")
                        }

                        Section {
                            Picker("Inventory count", selection: $stockAction) {
                                ForEach(availableActions) { action in
                                    Text(action.label).tag(action)
                                }
                            }
                            .pickerStyle(.inline)
                            .labelsHidden()

                            if stockAction != .none {
                                Picker("Location", selection: $locationId) {
                                    Text("Choose…").tag(ConvexID?.none)
                                    ForEach(locations.filter { !$0.isArchived }) { loc in
                                        Text(loc.name).tag(ConvexID?.some(loc.id))
                                    }
                                }
                            }
                        } header: {
                            Text("Inventory count")
                        } footer: {
                            if stockAction == .add, locationId != nil, stockDetail != nil {
                                Text("\(onHandAtLocation) on hand here → becomes \(onHandAtLocation + 1).")
                            } else if stockAction == .pull, locationId != nil, stockDetail != nil {
                                Text(onHandAtLocation >= 1
                                     ? "\(onHandAtLocation) on hand here → becomes \(onHandAtLocation - 1)."
                                     : "0 on hand at this location. Choose a stocked location or link without changing count.")
                            } else {
                                Text("Choose whether linking should add 1 to stock (e.g. a lease buyout going into stock), pull 1 (if added standalone by mistake), or leave counts unchanged.")
                            }
                        }

                        if asset.ownershipOrOwned != .owned {
                            Section {
                                Toggle("Mark asset as Owned (lease buyout)", isOn: $markOwned)
                            }
                        }

                        if asset.stockItem != nil {
                            Section {
                                Button("Disconnect from inventory", role: .destructive) {
                                    Task { await disconnect() }
                                }
                            } footer: {
                                Text("Unlinks the asset without changing stock counts.")
                            }
                        }

                        ErrorSection(message: error)
                    }
                }
            }
            .disabled(busy)
            .navigationTitle(creatingStock ? "New inventory item" : "Connect to inventory")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    if creatingStock {
                        Button("Back") { creatingStock = false; error = nil }
                    } else {
                        Button("Cancel", role: .cancel) { dismiss() }
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if creatingStock {
                        Button("Create", role: .confirm) { Task { await createItem() } }
                            .disabled(newSku.nilIfBlank == nil || newName.nilIfBlank == nil || busy)
                    } else {
                        Button("Save", role: .confirm) { Task { await submit() } }
                            .disabled(selectedId == nil || (stockAction != .none && locationId == nil) || (stockAction == .pull && stockDetail != nil && onHandAtLocation < 1) || busy)
                    }
                }
            }
            .task {
                selectedId = asset.stockItem?.id
                locationId = asset.locationId
                async let listTask = try? store.convex.stockItems()
                async let catsTask = try? store.convex.categories()
                async let locsTask = try? store.convex.locations()
                items = await listTask?.items ?? []
                categories = await catsTask ?? []
                locations = await locsTask ?? []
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
    }

    private func createItem() async {
        guard let sku = newSku.nilIfBlank, let name = newName.nilIfBlank else { return }
        busy = true
        error = nil
        defer { busy = false }
        do {
            let id = try await store.convex.createStockItem(sku: sku, name: name, categoryId: newCategoryId, unitCostMinor: nil, unitCurrency: nil)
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
            saved()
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
            saved()
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}
