import SwiftUI

struct StockListView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Router.self) private var router
    @State private var creating = false
    @State private var state: Loadable<[StockItem]> = .loading

    var body: some View {
        LoadableView(state: state, retry: load) { items in
            let shown = items.filter { !router.lowStockOnly || $0.isLow }
            List {
                ForEach(shown) { item in
                    RouteLink(Route.stock(item.id)) {
                        StockRow(item: item)
                    }
                }
            }
            .overlay {
                if shown.isEmpty {
                    ContentUnavailableView(
                        router.lowStockOnly ? "Nothing is low" : "No stock items",
                        systemImage: "shippingbox"
                    )
                }
            }
        }
        .navigationTitle("Inventory")
        .task { await load() }
        .refreshable { await load() }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Toggle(isOn: Binding(get: { router.lowStockOnly }, set: { router.lowStockOnly = $0 })) {
                    Label("Low stock only", systemImage: "exclamationmark.triangle")
                }
            }
            ScanToolbarItem()
            if store.can("inventory.write") {
                ToolbarSpacer(.fixed, placement: .topBarTrailing)
                ToolbarItem(placement: .topBarTrailing) {
                    Button("New stock item", systemImage: "plus") { creating = true }
                }
            }
        }
        .sheet(isPresented: $creating) {
            StockItemFormSheet { id in
                Task { await load() }
                router.open(.stock(id))
            }
        }
    }

    private func load() async {
        do {
            state = .loaded(try await store.convex.stockItems().items)
        } catch {
            if state.value == nil { state = .failed(error.localizedDescription) }
        }
    }
}

private struct StockRow: View {
    let item: StockItem

    var body: some View {
        HStack {
            VStack(alignment: .leading, spacing: 3) {
                Text(item.name).font(.body.weight(.medium)).lineLimit(1)
                HStack(spacing: 6) {
                    Text(item.sku).monospaced()
                    if let category = item.categoryName { Text("· \(category)") }
                }
                .font(.caption)
                .foregroundStyle(.secondary)
            }
            Spacer()
            if let onHand = item.onHand {
                VStack(alignment: .trailing, spacing: 2) {
                    Text(onHand.whole).font(.title3.weight(.semibold)).monospacedDigit()
                        .foregroundStyle(item.isLow ? .orange : .primary)
                    Text(item.unit).font(.caption2).foregroundStyle(.secondary)
                }
            }
        }
    }
}

struct StockDetailView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Router.self) private var router
    let stockItemId: ConvexID
    @State private var state: Loadable<StockDetail> = .loading
    @State private var movement: StockMovementType?
    @State private var editing = false
    @State private var reordering = false
    @State private var uploadingInvoice = false
    @State private var confirmArchive = false
    @State private var showingLabel = false
    @State private var invoices: [Invoice] = []
    @State private var runner = FormRunner()

    var body: some View {
        LoadableView(state: state, retry: load) { item in
            List {
                Section {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(item.name).font(.title2.bold())
                        Text(item.sku).monospaced().foregroundStyle(.secondary)
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            Text(item.onHand.whole).font(.system(size: 44, weight: .bold)).monospacedDigit()
                            Text("\(item.unit) on hand").foregroundStyle(.secondary)
                        }
                        if item.onHand <= item.effectiveReorderPoint {
                            Label("At or below the reorder point (\(item.effectiveReorderPoint.whole))", systemImage: "exclamationmark.triangle.fill")
                                .font(.subheadline)
                                .foregroundStyle(.orange)
                        }
                    }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 8, leading: 4, bottom: 8, trailing: 4))
                }

                if store.can("inventory.write"), !item.isArchived {
                    Section {
                        HStack(spacing: 10) {
                            ForEach([StockMovementType.receipt, .issue, .transfer]) { type in
                                ActionButton(title: type.label, systemImage: type.systemImage) { movement = type }
                            }
                            Menu {
                                Button(StockMovementType.return.label, systemImage: StockMovementType.return.systemImage) { movement = .return }
                                Button(StockMovementType.adjustment.label, systemImage: StockMovementType.adjustment.systemImage) { movement = .adjustment }
                            } label: {
                                VStack(spacing: 4) {
                                    Image(systemName: "ellipsis")
                                    Text("More").font(.caption)
                                }
                                .frame(maxWidth: .infinity, minHeight: 44)
                            }
                            .buttonStyle(.glass)
                        }
                        .listRowBackground(Color.clear)
                        .listRowInsets(EdgeInsets())
                    }
                }

                ErrorSection(message: runner.error)
                if item.isArchived {
                    Section { Label("Removed from inventory", systemImage: "archivebox").foregroundStyle(.orange) }
                }

                Section("By location") {
                    if item.balances.isEmpty {
                        Text("None on hand").foregroundStyle(.secondary)
                    }
                    ForEach(item.balances, id: \.locationId) { balance in
                        RouteLink(Route.location(balance.locationId)) {
                            LabeledContent(balance.locationName ?? "Unknown location", value: balance.quantity.whole)
                        }
                    }
                }

                Section("Details") {
                    LabeledContent("Unit", value: item.unit)
                    LabeledContent("Reorder point", value: item.effectiveReorderPoint.whole + (item.reorderPoint == nil ? " (company default)" : ""))
                    if let condition = item.conditionLabel { LabeledContent("Condition", value: condition) }
                    if let description = item.description?.nilIfBlank { Text(description) }
                    ForEach(item.extraFields, id: \.label) { LabeledContent($0.label, value: $0.value) }
                }

                if store.has("invoices"), !invoices.isEmpty {
                    Section("Invoices") {
                        ForEach(invoices) { invoice in
                            RouteLink(Route.invoice(invoice.id)) { InvoiceRow(invoice: invoice) }
                        }
                    }
                }

                if !item.movements.isEmpty {
                    Section("Recent movements") {
                        ForEach(item.movements) { row in
                            VStack(alignment: .leading, spacing: 2) {
                                HStack {
                                    Text(row.movementType.capitalized).font(.subheadline.weight(.medium))
                                    Spacer()
                                    Text(row.quantity > 0 ? "+\(row.quantity.whole)" : row.quantity.whole)
                                        .monospacedDigit()
                                        .foregroundStyle(row.quantity < 0 ? .red : .green)
                                }
                                Text(movementLine(row)).font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
            }
            .navigationTitle(item.sku)
            .sheet(item: $movement) { type in
                StockMoveSheet(item: item, type: type) { Task { await load() } }
            }
            .sheet(isPresented: $showingLabel) { LabelSheet(code: "SKU:\(item.sku)", title: item.name, subtitle: item.unit) }
            .sheet(isPresented: $editing) { StockEditSheet(item: item) { Task { await load() } } }
            .sheet(isPresented: $reordering) { ReorderPointSheet(item: item) { Task { await load() } } }
            .sheet(isPresented: $uploadingInvoice) { InvoiceUploadSheet(assetId: nil, stockItemId: item.id) { Task { await load() } } }
            .confirmationDialog("Remove \(item.name)?", isPresented: $confirmArchive, titleVisibility: .visible) {
                if item.onHand > 0 {
                    Button("Remove and write off \(item.onHand.whole) \(item.unit)", role: .destructive) {
                        Task { await act { try await store.convex.archiveStock(item.id, writeOff: true) } }
                    }
                } else {
                    Button("Remove", role: .destructive) { Task { await act { try await store.convex.archiveStock(item.id, writeOff: false) } } }
                }
            } message: {
                Text(item.onHand > 0 ? "Stock still on hand is recorded as an adjustment to zero." : "It leaves the inventory list. You can restore it later.")
            }
            .toolbar {
                if store.can("inventory.write") {
                    ToolbarItem(placement: .topBarTrailing) {
                        Menu("More", systemImage: "ellipsis") {
                            Button("Label", systemImage: "qrcode") { showingLabel = true }
                            if !item.isArchived {
                                Button("Edit", systemImage: "pencil") { editing = true }
                                Button("Reorder point", systemImage: "bell") { reordering = true }
                                if store.has("invoices") {
                                    Button("Attach invoice", systemImage: "paperclip") { uploadingInvoice = true }
                                }
                                Divider()
                                Button("Remove", systemImage: "archivebox", role: .destructive) { confirmArchive = true }
                            } else {
                                Button("Restore", systemImage: "arrow.uturn.backward") { Task { await act { try await store.convex.restoreStock(item.id) } } }
                            }
                        }
                    }
                }
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
    }

    private func movementLine(_ row: StockMovement) -> String {
        var parts: [String] = []
        switch (row.fromLocationName, row.toLocationName) {
        case let (from?, to?): parts.append("\(from) → \(to)")
        case let (from?, nil): parts.append("from \(from)")
        case let (nil, to?): parts.append("at \(to)")
        default: break
        }
        if let recipient = row.recipient?.name { parts.append("to \(recipient)") }
        if let actor = row.actorName { parts.append("by \(actor)") }
        parts.append(row.createdAt.date.formatted(date: .abbreviated, time: .shortened))
        return parts.joined(separator: " · ")
    }

    private func load() async {
        do {
            let item = try await store.convex.stockItem(stockItemId)
            state = .loaded(item)
            router.recents.remember(RecentItem(kind: .stock, recordId: item.id, title: item.name, subtitle: item.sku))
            invoices = (try? await store.convex.invoicesFor(stockItemId: stockItemId)) ?? []
        } catch {
            if state.value == nil { state = .failed(error.localizedDescription) }
        }
    }

    private func act(_ action: () async throws -> Void) async {
        if await runner.run(action) { await load() }
    }
}

/// Receive, issue, return, transfer or adjust a stock item.
struct StockMoveSheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let item: StockDetail
    @State var type: StockMovementType
    var done: () -> Void

    @State private var quantity = 1
    /// Transfers: what actually arrived. A difference goes to the discrepancy list (`stock:confirmTransfer`).
    @State private var arrived = 1
    @State private var transferNote: String?
    @State private var fromId: ConvexID?
    @State private var toId: ConvexID?
    @State private var recipient: Recipient?
    @State private var reason = ""
    @State private var locations: [Location] = []
    @State private var busy = false
    @State private var error: String?
    /// One key per sheet, so a retried tap after a dropped reply is not applied twice.
    @State private var idempotencyKey = "ios-\(UUID().uuidString)"
    @State private var projectId: ConvexID?
    @State private var asAssets = true
    @State private var units: [IssueUnitDraft] = []
    @State private var requestReceipt = false
    @State private var scanningUnit: ScanTarget?

    struct ScanTarget: Identifiable { let id: UUID; let tag: Bool }

    private var issuingAsAssets: Bool { type == .issue && item.offersIssueAsAssets && asAssets }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("Movement", selection: $type) {
                        ForEach(StockMovementType.allCases) { Text($0.label).tag($0) }
                    }
                    Stepper(value: $quantity, in: type == .adjustment ? -100_000...100_000 : 1...100_000) {
                        LabeledContent(type == .transfer ? "Expected" : "Quantity") {
                            TextField("Quantity", value: $quantity, format: .number)
                                .keyboardType(.numbersAndPunctuation)
                                .multilineTextAlignment(.trailing)
                                .monospacedDigit()
                        }
                    }
                    if type == .transfer {
                        Stepper(value: $arrived, in: 0...100_000) {
                            LabeledContent("Arrived") {
                                TextField("Arrived", value: $arrived, format: .number)
                                    .keyboardType(.numberPad)
                                    .multilineTextAlignment(.trailing)
                                    .monospacedDigit()
                            }
                        }
                    }
                } footer: {
                    if type == .adjustment {
                        Text("Use a negative number to remove stock.")
                    } else if type == .transfer {
                        Text("The arrived quantity is what moves. A difference from the expected quantity goes to the discrepancy list.")
                    }
                }

                Section {
                    if type.needsFrom {
                        Picker("From", selection: $fromId) {
                            Text("Choose…").tag(ConvexID?.none)
                            ForEach(item.balances.filter { $0.quantity > 0 }, id: \.locationId) { balance in
                                Text("\(balance.locationName ?? "Unknown") (\(balance.quantity.whole))").tag(ConvexID?.some(balance.locationId))
                            }
                        }
                    }
                    if type.needsTo {
                        LocationPicker(title: type == .transfer ? "To" : "Location", locations: locations, selection: $toId, noneLabel: "Choose…")
                    }
                    if type == .issue {
                        NavigationLink {
                            RecipientPicker(selection: $recipient)
                        } label: {
                            LabeledContent("Given to", value: recipient?.displayName ?? (issuingAsAssets ? "Required" : "Optional"))
                        }
                        if recipient != nil {
                            Toggle("Ask them to sign a receipt", isOn: $requestReceipt)
                        }
                        if store.has("projects") {
                            ProjectPicker(projectId: $projectId)
                        }
                    }
                    TextField("Reason", text: $reason, axis: .vertical)
                }

                if type == .issue && item.offersIssueAsAssets {
                    Section {
                        Toggle("Create an asset for each unit", isOn: $asAssets)
                        if asAssets && IssueAsAssets.isValidCount(quantity) {
                            ForEach($units) { $unit in
                                VStack(alignment: .leading, spacing: 6) {
                                    HStack {
                                        TextField("Asset tag", text: Binding(
                                            get: { unit.assetTag },
                                            set: { unit.assetTag = $0; unit.tagEdited = true }
                                        ))
                                        .textInputAutocapitalization(.characters)
                                        .autocorrectionDisabled()
                                        .monospaced()
                                        Button("Scan tag", systemImage: "qrcode.viewfinder") { scanningUnit = ScanTarget(id: unit.id, tag: true) }
                                            .labelStyle(.iconOnly)
                                            .buttonStyle(.borderless)
                                    }
                                    HStack {
                                        TextField("Serial", text: $unit.serial)
                                            .textInputAutocapitalization(.characters)
                                            .autocorrectionDisabled()
                                            .monospaced()
                                        Button("Scan serial", systemImage: "barcode.viewfinder") { scanningUnit = ScanTarget(id: unit.id, tag: false) }
                                            .labelStyle(.iconOnly)
                                            .buttonStyle(.borderless)
                                    }
                                }
                            }
                        }
                    } footer: {
                        if asAssets && !IssueAsAssets.isValidCount(quantity) {
                            Text("Issue 1 to \(IssueAsAssetUnit.max) units at a time as assets.")
                        } else if asAssets {
                            Text("Each unit becomes an asset assigned to them. Add the serial so discovery links the device automatically. To hand over an asset you already have, type or scan its tag or serial in that row.")
                        }
                    }
                }

                ErrorSection(message: error)
            }
            .disabled(busy)
            .navigationTitle(item.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save", role: .confirm) { Task { await submit() } }
                        .disabled(!isValid || busy)
                }
            }
            .task {
                locations = (try? await store.convex.locations()) ?? []
                if fromId == nil { fromId = item.balances.max(by: { $0.quantity < $1.quantity })?.locationId }
                if toId == nil, item.balances.count == 1 { toId = item.balances.first?.locationId }
            }
            .onChange(of: quantity) { old, new in if arrived == old { arrived = new } }
            .alert("Transfer recorded", isPresented: Binding(get: { transferNote != nil }, set: { if !$0 { transferNote = nil } })) {
                Button("OK") { done(); dismiss() }
            } message: { Text(transferNote ?? "") }
            .onChange(of: type) { _, _ in
                if type != .adjustment, quantity < 1 { quantity = 1 }
                idempotencyKey = "ios-\(UUID().uuidString)"
            }
            .task(id: issuingAsAssets ? quantity : 0) { await refreshUnits() }
            .fullScreenCover(item: $scanningUnit) { target in
                CodeCaptureView(title: target.tag ? "Scan asset tag" : "Scan serial") { code in
                    if let index = units.firstIndex(where: { $0.id == target.id }) {
                        if target.tag {
                            units[index].assetTag = code
                            units[index].tagEdited = true
                        } else {
                            units[index].serial = code
                        }
                    }
                    scanningUnit = nil
                }
            }
            .avoidsDuoKeyboard()
        }
    }

    private var isValid: Bool {
        (!type.needsFrom || fromId != nil) && (!type.needsTo || toId != nil) && quantity != 0
            && !(type == .transfer && fromId == toId)
            && (!issuingAsAssets || (recipient != nil && IssueAsAssets.isComplete(units, count: quantity)))
    }

    private func refreshUnits() async {
        guard issuingAsAssets, IssueAsAssets.isValidCount(quantity) else { return }
        units = IssueAsAssets.resized(units, count: quantity, suggestions: [])
        let suggestions = (try? await store.convex.suggestAssetTags(stockItemId: item.id, count: quantity)) ?? []
        units = IssueAsAssets.resized(units, count: quantity, suggestions: suggestions)
    }

    private func submit() async {
        busy = true
        defer { busy = false }
        if type == .transfer, let fromId, let toId {
            struct Result: Decodable { let applied: Bool; let discrepancyId: ConvexID? }
            var args = Args()
            args["stockItemId"] = item.id
            args["fromLocationId"] = fromId
            args["toLocationId"] = toId
            args["expectedQuantity"] = Double(quantity)
            args["actualQuantity"] = Double(arrived)
            args["idempotencyKey"] = idempotencyKey
            args["reason"] = reason.nilIfBlank
            do {
                let result: Result = try await store.convex.mutation("stock:confirmTransfer", args)
                if !result.applied {
                    transferNote = "On-hand was not changed. The shortfall is in the discrepancy list."
                } else if result.discrepancyId != nil {
                    transferNote = "The quantity difference is in the discrepancy list."
                } else {
                    done()
                    dismiss()
                }
            } catch {
                self.error = error.localizedDescription
            }
            return
        }
        do {
            _ = try await store.convex.issueStock(StockMoveInput(
                stockItemId: item.id,
                movementType: type.rawValue,
                quantity: quantity,
                fromLocationId: type.needsFrom ? fromId : nil,
                toLocationId: type.needsTo ? toId : nil,
                reason: reason.nilIfBlank,
                idempotencyKey: idempotencyKey,
                recipientUserId: type == .issue ? recipient?.userId : nil,
                recipientPersonId: type == .issue && recipient?.userId == nil ? recipient?.personId : nil,
                projectId: type == .issue ? projectId : nil,
                requestReceipt: type == .issue && recipient != nil && requestReceipt ? true : nil,
                asAssets: issuingAsAssets ? IssueAsAssets.units(units) : nil
            ))
            done()
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}
