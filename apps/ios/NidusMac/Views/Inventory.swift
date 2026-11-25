import SwiftUI

// MARK: - Stock list

struct InventoryView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @Environment(Reloader.self) private var reloader
    @State private var search = ""
    @State private var lowOnly = false
    @State private var items: [StockItem] = []
    @State private var selection = Set<ConvexID>()
    @State private var sort = [KeyPathComparator(\StockItem.sku)]
    @State private var creating = false
    @State private var error: String?

    private var shown: [StockItem] {
        items.filter { !lowOnly || $0.isLow }.sorted(using: sort)
    }

    var body: some View {
        Table(shown, selection: $selection, sortOrder: $sort) {
            TableColumn("SKU", value: \.sku) { Text($0.sku).monospaced() }.width(min: 80, ideal: 120)
            TableColumn("Name", value: \.name) { item in
                HStack {
                    Text(item.name)
                    if item.isArchived { StatusBadge(text: "Archived") }
                }
            }
            TableColumn("Category") { Text($0.categoryName ?? "—").foregroundStyle(.secondary) }
            TableColumn("On hand") { item in
                HStack {
                    Text(Fmt.number(item.onHand)).monospacedDigit()
                    Text(item.unit).foregroundStyle(.secondary)
                    if item.isLow { StatusBadge(text: "Low", tone: .warn) }
                }
            }
            .width(140)
            TableColumn("Reorder at") { Text(Fmt.number($0.effectiveReorderPoint)).monospacedDigit() }.width(80)
            TableColumn("Locations") { Text(Fmt.number($0.locationCount)).monospacedDigit() }.width(70)
        }
        .contextMenu(forSelectionType: ConvexID.self) { ids in
            if let id = ids.first { OpenMenu(route: .stock(id)) }
        } primaryAction: { ids in
            if let id = ids.first { navigator.open(.stock(id)) }
        }
        .searchable(text: $search, prompt: "SKU or name")
        .overlay {
            if let error { ErrorState(message: error) }
            else if shown.isEmpty { ContentUnavailableView("No stock", systemImage: "archivebox") }
        }
        .toolbar {
            ToolbarItem { FilterToggle(title: "Low stock only", systemImage: "exclamationmark.triangle", isOn: $lowOnly) }
            ToolbarItem { Button("Activity", systemImage: "list.bullet.rectangle") { navigator.open(.inventoryActivity) } }
            if store.can("inventory.write") {
                ToolbarItem { Button("New Item", systemImage: "plus") { creating = true }.keyboardShortcut("n", modifiers: .command) }
            }
        }
        .sheet(isPresented: $creating) {
            StockFormSheet(existing: nil) { id in
                Task { await load() }
                if let id { navigator.open(.stock(id)) }
            }
        }
        .task(id: "\(search)|\(reloader.tick)") {
            try? await Task.sleep(for: .milliseconds(search.isEmpty ? 0 : 250))
            await load()
        }
    }

    private func load() async {
        do {
            let list = search.trimmed.isEmpty ? try await store.convex.stockItems() : try await store.convex.searchStock(search.trimmed)
            items = list.items
            error = nil
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
    }
}

// MARK: - Stock detail

struct StockDetailPage: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    let id: ConvexID
    @State private var sheet: Sheet?
    @State private var runner = ActionRunner()

    enum Sheet: Identifiable {
        case edit(StockDetail), move(StockMovementType, StockDetail), reorder(StockDetail), label(StockDetail), invoice
        var id: String {
            switch self {
            case .edit: "edit"
            case let .move(type, _): "move-\(type.rawValue)"
            case .reorder: "reorder"
            case .label: "label"
            case .invoice: "invoice"
            }
        }
    }

    var body: some View {
        Loaded(id: id, load: { try await store.convex.stockItem(id) }) { item, reload in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    HStack {
                        VStack(alignment: .leading) {
                            Text(item.name).font(.largeTitle.weight(.semibold))
                            HStack {
                                Text(item.sku).monospaced().foregroundStyle(.secondary).textSelection(.enabled)
                                if item.isArchived { StatusBadge(text: "Archived", tone: .warn) }
                                if item.onHand <= item.effectiveReorderPoint { StatusBadge(text: "Low", tone: .warn) }
                            }
                        }
                        Spacer()
                        VStack(alignment: .trailing) {
                            Text(Fmt.number(item.onHand)).font(.system(size: 36, weight: .semibold)).monospacedDigit()
                            Text("\(item.unit) on hand · reorder at \(Fmt.number(item.effectiveReorderPoint))").foregroundStyle(.secondary)
                        }
                    }
                    if store.can("inventory.write"), !item.isArchived {
                        HStack {
                            ForEach(StockMovementType.allCases) { type in
                                Button { sheet = .move(type, item) } label: { Label(type.label, systemImage: type.systemImage) }
                            }
                        }
                    }
                    HStack(alignment: .top, spacing: 16) {
                        Card(title: "By location", systemImage: "mappin.and.ellipse") {
                            if item.balances.isEmpty { Text("None on hand.").foregroundStyle(.secondary) }
                            ForEach(item.balances, id: \.locationId) { balance in
                                HStack {
                                    RouteButton(balance.locationName ?? "Unknown", .location(balance.locationId))
                                    Spacer()
                                    Text("\(Fmt.number(balance.quantity)) \(item.unit)").monospacedDigit()
                                }
                            }
                        }
                        Card(title: "Details", systemImage: "info.circle") {
                            Form {
                                Field("Description", item.description)
                                Field("Condition", item.conditionLabel)
                                Field("Reorder point", item.reorderPoint.map { Fmt.number($0) } ?? "Company default (\(Fmt.number(item.effectiveReorderPoint)))")
                                ForEach(item.extraFields, id: \.self) { Field($0.label, $0.value) }
                            }
                            .formStyle(.columns)
                        }
                    }
                    StockInvoicesCard(stockItemId: item.id)
                    Card(title: "Movements", systemImage: "arrow.left.arrow.right") {
                        Table(item.movements) {
                            TableColumn("When") { Text(Fmt.dateTime($0.createdAt)) }.width(150)
                            TableColumn("Type") { Text(Fmt.title($0.movementType)) }.width(90)
                            TableColumn("Qty") { Text(Fmt.number($0.quantity)).monospacedDigit() }.width(60)
                            TableColumn("From") { Text($0.fromLocationName ?? "—") }
                            TableColumn("To") { Text($0.toLocationName ?? $0.recipient?.name ?? "—") }
                            TableColumn("By") { Text($0.actorName ?? "—").foregroundStyle(.secondary) }
                            TableColumn("Reason") { Text($0.reason ?? "").foregroundStyle(.secondary) }
                        }
                        .frame(minHeight: 260)
                    }
                }
                .padding(24)
            }
            .navigationTitle(item.sku)
            .toolbar {
                if store.can("inventory.write") {
                    ToolbarItem { Button("Edit", systemImage: "pencil") { sheet = .edit(item) }.keyboardShortcut("e", modifiers: .command) }
                }
                ToolbarItem {
                    Menu {
                        Button("Print Label…") { sheet = .label(item) }
                        if store.can("inventory.write") {
                            Button("Reorder Point…") { sheet = .reorder(item) }
                            if store.has("invoices") { Button("Link Invoice…") { sheet = .invoice } }
                            Divider()
                            if item.isArchived {
                                Button("Restore") { runner.run { try await store.convex.restoreStock(item.id); await reload() } }
                            } else {
                                Button("Archive") { runner.run { try await store.convex.archiveStock(item.id, writeOff: false); await reload() } }
                                Button("Archive and Write Off Remaining") { runner.run { try await store.convex.archiveStock(item.id, writeOff: true); await reload() } }
                            }
                        }
                    } label: { Label("More", systemImage: "ellipsis.circle") }
                }
            }
            .sheet(item: $sheet) { sheet in
                switch sheet {
                case let .edit(item): StockFormSheet(existing: item) { _ in Task { await reload() } }
                case let .move(type, item): StockMoveSheet(item: item, type: type) { Task { await reload() } }
                case let .reorder(item): ReorderSheet(item: item) { Task { await reload() } }
                case let .label(item): QRLabelSheet(code: item.sku, title: item.name, subtitle: item.unit)
                case .invoice: LinkInvoiceSheet(assetId: nil, stockItemId: id) { Task { await reload() } }
                }
            }
        }
        .runnerAlerts(runner)
    }
}

private struct StockInvoicesCard: View {
    @Environment(SessionStore.self) private var store
    @Environment(Reloader.self) private var reloader
    let stockItemId: ConvexID
    @State private var invoices: [Invoice] = []

    var body: some View {
        Group {
            if !invoices.isEmpty {
                Card(title: "Invoices", systemImage: "doc.text") {
                    ForEach(invoices) { invoice in
                        HStack {
                            RouteButton(invoice.invoiceNumber ?? invoice.fileName, .invoice(invoice.id))
                            Spacer()
                            Text(Fmt.date(invoice.invoiceDate ?? invoice.createdAt)).foregroundStyle(.secondary)
                        }
                    }
                }
            }
        }
        .task(id: reloader.tick) {
            guard store.has("invoices") else { return }
            invoices = (try? await store.convex.invoicesFor(stockItemId: stockItemId)) ?? []
        }
    }
}

struct StockFormSheet: View {
    @Environment(SessionStore.self) private var store
    let existing: StockDetail?
    let saved: (ConvexID?) -> Void
    @State private var sku = ""
    @State private var name = ""
    @State private var unit = "each"
    @State private var description = ""
    @State private var categoryId: ConvexID?
    @State private var condition: AssetCondition?
    @State private var reorder = ""
    @State private var extra: [ExtraFieldRow] = []
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: existing == nil ? "New Stock Item" : "Edit \(existing!.sku)", disabled: sku.trimmed.isEmpty || name.trimmed.isEmpty, runner: runner, submit: {
            if let existing {
                try await store.convex.updateStockItem(existing.id, name: name.trimmed, unit: unit.blankAsNil, description: description.blankAsNil, categoryId: categoryId, condition: condition, extraFields: ExtraFieldsEditor.fields(extra))
                saved(existing.id)
            } else {
                let id = try await store.convex.createStockItem(sku: sku.trimmed, name: name.trimmed, unit: unit.blankAsNil, description: description.blankAsNil, categoryId: categoryId, reorderPoint: Int(reorder), condition: condition)
                saved(id)
            }
        }) {
            Section {
                TextField("SKU", text: $sku).disabled(existing != nil)
                TextField("Name", text: $name)
                TextField("Unit", text: $unit)
                TextField("Description", text: $description, axis: .vertical)
                CategoryPicker(title: "Category", selection: $categoryId, holding: "stock", allowNone: true)
                Picker("Condition", selection: $condition) {
                    Text("Not tracked").tag(AssetCondition?.none)
                    ForEach(AssetCondition.allCases) { Text($0.label).tag(AssetCondition?.some($0)) }
                }
                if existing == nil { TextField("Reorder point", text: $reorder, prompt: Text("Company default")) }
            }
            if existing != nil { ExtraFieldsEditor(rows: $extra) }
        }
        .onAppear {
            guard let e = existing else { return }
            sku = e.sku; name = e.name; unit = e.unit; description = e.description ?? ""
            categoryId = e.categoryId; condition = e.condition
            extra = ExtraFieldsEditor.rows(e.extraFields)
        }
    }
}

struct StockMoveSheet: View {
    @Environment(SessionStore.self) private var store
    let item: StockDetail
    let type: StockMovementType
    let done: () -> Void
    @State private var quantity = 1
    /// Transfers: what actually arrived. A difference from `quantity` goes to Review (`stock:confirmTransfer`).
    @State private var arrived = 1
    @State private var from: ConvexID?
    @State private var to: ConvexID?
    @State private var reason = ""
    @State private var recipient: Recipient?
    @State private var projects: [ProjectOption] = []
    @State private var project: ConvexID?
    @State private var runner = ActionRunner()
    /// One key per sheet, so a retried submit after a dropped reply is not applied twice.
    @State private var idempotencyKey = "mac-\(UUID().uuidString)"
    @State private var asAssets = true
    @State private var units: [IssueUnitDraft] = []
    @State private var requestReceipt = false

    private var issuingAsAssets: Bool { type == .issue && item.offersIssueAsAssets && asAssets }

    private var blocked: Bool {
        (type.needsFrom && from == nil) || (type.needsTo && to == nil) || (type == .transfer && from == to)
            || (issuingAsAssets && (recipient == nil || !IssueAsAssets.isComplete(units, count: quantity)))
    }

    var body: some View {
        FormSheet(title: "\(type.label) \(item.sku)", action: type == .transfer ? "Confirm Transfer" : type.label, disabled: blocked, runner: runner, submit: {
            if type == .transfer, let from, let to {
                struct Result: Decodable { let applied: Bool; let discrepancyId: ConvexID? }
                var args = Args()
                args["stockItemId"] = item.id
                args["fromLocationId"] = from
                args["toLocationId"] = to
                args["expectedQuantity"] = Double(quantity)
                args["actualQuantity"] = Double(arrived)
                args["idempotencyKey"] = idempotencyKey
                args["reason"] = reason.blankAsNil
                let result: Result = try await store.convex.mutation("stock:confirmTransfer", args)
                if !result.applied {
                    MacAlert.later("On-hand was not changed", "The shortfall is under Inventory → Activity → Discrepancies.")
                } else if result.discrepancyId != nil {
                    MacAlert.later("Transfer recorded", "The quantity difference is under Inventory → Activity → Discrepancies.")
                }
                done()
                return
            }
            var input = StockMoveInput(stockItemId: item.id, movementType: type.rawValue, quantity: quantity, idempotencyKey: idempotencyKey)
            input.fromLocationId = type.needsFrom ? from : nil
            input.toLocationId = type.needsTo ? to : nil
            input.reason = reason.blankAsNil
            if type == .issue {
                input.recipientUserId = recipient?.userId
                input.recipientPersonId = recipient?.userId == nil ? recipient?.personId : nil
                input.projectId = project
                input.requestReceipt = recipient != nil && requestReceipt ? true : nil
                input.asAssets = issuingAsAssets ? IssueAsAssets.units(units) : nil
            }
            _ = try await store.convex.issueStock(input)
            done()
        }) {
            Stepper(value: $quantity, in: (type == .adjustment ? -100_000 : 1)...100_000) {
                LabeledContent(type == .transfer ? "Expected" : "Quantity") { TextField("", value: $quantity, format: .number).frame(width: 80) }
            }
            .onChange(of: quantity) { old, new in if arrived == old { arrived = new } }
            if type == .transfer {
                Stepper(value: $arrived, in: 0...100_000) {
                    LabeledContent("Arrived") { TextField("", value: $arrived, format: .number).frame(width: 80) }
                }
                Text("The arrived quantity is what moves. A difference from the expected quantity goes to Review.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            if type.needsFrom {
                Picker("From", selection: $from) {
                    Text("Choose…").tag(ConvexID?.none)
                    ForEach(item.balances, id: \.locationId) { Text("\($0.locationName ?? "?") (\(Fmt.number($0.quantity)))").tag(ConvexID?.some($0.locationId)) }
                }
            }
            if type.needsTo { LiveLocationPicker(title: type == .adjustment ? "At" : "To", selection: $to, allowNone: false) }
            if type == .issue {
                RecipientField(title: "Issued to", selection: $recipient)
                if recipient != nil {
                    Toggle("Ask them to sign a receipt", isOn: $requestReceipt)
                }
                if item.offersIssueAsAssets {
                    Toggle("Create an asset for each unit", isOn: $asAssets)
                    if asAssets {
                        if IssueAsAssets.isValidCount(quantity) {
                            ForEach($units) { $unit in
                                HStack {
                                    TextField("Asset tag", text: Binding(
                                        get: { unit.assetTag },
                                        set: { unit.assetTag = $0; unit.tagEdited = true }
                                    ))
                                    .monospaced()
                                    TextField("Serial", text: $unit.serial)
                                        .monospaced()
                                }
                            }
                            Text("Each unit becomes an asset assigned to them. Add the serial so discovery links the device automatically. To hand over an asset you already have, type its tag or serial in that row.")
                                .font(.caption).foregroundStyle(.secondary)
                        } else {
                            Text("Issue 1 to \(IssueAsAssetUnit.max) units at a time as assets.")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
                if store.has("projects") {
                    Picker("Project", selection: $project) {
                        Text("None").tag(ConvexID?.none)
                        ForEach(projects) { Text($0.label).tag(ConvexID?.some($0.id)) }
                    }
                }
            }
            TextField("Reason", text: $reason)
        }
        .task {
            from = item.balances.first?.locationId
            if store.has("projects") { projects = (try? await store.convex.projectOptions()) ?? [] }
        }
        .task(id: issuingAsAssets ? quantity : 0) {
            guard issuingAsAssets, IssueAsAssets.isValidCount(quantity) else { return }
            units = IssueAsAssets.resized(units, count: quantity, suggestions: [])
            let suggestions = (try? await store.convex.suggestAssetTags(stockItemId: item.id, count: quantity)) ?? []
            units = IssueAsAssets.resized(units, count: quantity, suggestions: suggestions)
        }
    }
}

private struct ReorderSheet: View {
    @Environment(SessionStore.self) private var store
    let item: StockDetail
    let done: () -> Void
    @State private var value = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Reorder Point", runner: runner, submit: {
            try await store.convex.setReorderPoint(item.id, Int(value.trimmed))
            done()
        }) {
            TextField("Reorder at", text: $value, prompt: Text("Company default"))
            Text("Leave empty to use the company default.").foregroundStyle(.secondary)
        }
        .onAppear { value = item.reorderPoint.map { String(Int($0)) } ?? "" }
    }
}

// MARK: - Activity: operations, counts, discrepancies

struct InventoryActivityView: View {
    @Environment(SessionStore.self) private var store
    @State private var tab = 0
    @State private var runner = ActionRunner()

    var body: some View {
        VStack(spacing: 0) {
            Picker("", selection: $tab) {
                Text("Transfers").tag(0)
                Text("Adjustments").tag(1)
                Text("Asset moves").tag(2)
                Text("Counts").tag(3)
                Text("Discrepancies").tag(4)
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .padding()
            switch tab {
            case 0, 1:
                Loaded(id: tab, load: { try await store.convex.operations() }) { log, _ in
                    Table(tab == 0 ? log.stockTransfers : log.adjustments) {
                        TableColumn("When") { Text(Fmt.dateTime($0.createdAt)) }.width(150)
                        TableColumn("SKU") { Text($0.sku ?? "—").monospaced() }
                        TableColumn("Qty") { Text(Fmt.number($0.quantity)) }.width(60)
                        TableColumn("From") { Text($0.fromPath ?? "—") }
                        TableColumn("To") { Text($0.toPath ?? "—") }
                        TableColumn("By") { Text($0.actorName ?? "—") }
                        TableColumn("Reason") { Text($0.reason ?? "") }
                    }
                }
            case 2:
                Loaded(id: tab, load: { try await store.convex.operations() }) { log, _ in
                    Table(log.assetTransfers) {
                        TableColumn("Asset") { row in RouteButton(row.assetTag ?? "Asset", .asset(row.assetId)) }
                        TableColumn("From") { Text($0.fromPath ?? "—") }
                        TableColumn("To") { Text($0.toPath ?? "—") }
                        TableColumn("Holder") { Text($0.assigneeName ?? "—") }
                        TableColumn("") { $0.discrepancy ? AnyView(StatusBadge(text: "Discrepancy", tone: .warn)) : AnyView(EmptyView()) }
                    }
                }
            case 3:
                Loaded(id: tab, load: { try await store.convex.countSessions() }) { sessions, _ in
                    Table(sessions) {
                        TableColumn("Opened") { Text(Fmt.dateTime($0.openedAt)) }
                        TableColumn("Synced") { Text(Fmt.dateTime($0.syncedAt)) }
                        TableColumn("By") { Text($0.startedByName) }
                        TableColumn("Note") { Text($0.note ?? "") }
                    }
                }
            default:
                Loaded(id: tab, load: { try await store.convex.discrepancies(status: "open") }) { rows, reload in
                    Table(rows) {
                        TableColumn("When") { Text(Fmt.dateTime($0.createdAt)) }.width(150)
                        TableColumn("Source") { Text($0.sourceLabel) }
                        TableColumn("Expected") { Text($0.expectedJson).font(.caption.monospaced()) }
                        TableColumn("Actual") { Text($0.actualJson).font(.caption.monospaced()) }
                        TableColumn("By") { Text($0.actorName) }
                        TableColumn("") { row in
                            HStack {
                                Button("Adjust") { runner.run { try await store.convex.resolveDiscrepancy(row.id, adjust: true); await reload() } }
                                Button("Dismiss") { runner.run { try await store.convex.resolveDiscrepancy(row.id, adjust: false); await reload() } }
                            }
                        }
                        .width(150)
                    }
                    .overlay { if rows.isEmpty { ContentUnavailableView("No open discrepancies", systemImage: "checkmark.circle") } }
                }
            }
        }
        .navigationTitle("Inventory activity")
        .runnerAlerts(runner)
    }
}

// MARK: - Locations

struct LocationsView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @State private var showArchived = false
    @State private var editing: Location??
    @State private var selection: ConvexID?

    var body: some View {
        Loaded(id: showArchived, load: { showArchived ? try await store.convex.allLocations() : try await store.convex.locations() }) { locations, reload in
            Table(locations, selection: $selection) {
                TableColumn("Name") { location in
                    HStack {
                        Text(location.name).padding(.leading, CGFloat(location.depth) * 16)
                        if location.isArchived { StatusBadge(text: "Archived") }
                    }
                }
                TableColumn("Kind") { Text($0.kindName).foregroundStyle(.secondary) }.width(110)
                TableColumn("Code") { Text($0.code ?? "—").monospaced() }.width(120)
                TableColumn("Address") { Text($0.address ?? "").foregroundStyle(.secondary) }
            }
            .contextMenu(forSelectionType: ConvexID.self) { ids in
                if let id = ids.first {
                    OpenMenu(route: .location(id))
                    if store.can("assets.write") || store.can("inventory.write"), let location = locations.first(where: { $0.id == id }) {
                        Button("Edit…") { editing = .some(location) }
                    }
                }
            } primaryAction: { ids in
                if let id = ids.first { navigator.open(.location(id)) }
            }
            .sheet(item: Binding(get: { editing.map { EditBox(value: $0) } }, set: { editing = $0?.value })) { box in
                LocationFormSheet(existing: box.value, locations: locations) { Task { await reload() } }
            }
        }
        .toolbar {
            ToolbarItem { FilterToggle(title: "Show archived", systemImage: "archivebox", isOn: $showArchived) }
            if store.can("assets.write") || store.can("inventory.write") {
                ToolbarItem { Button("New Location", systemImage: "plus") { editing = .some(nil) }.keyboardShortcut("n", modifiers: .command) }
            }
        }
    }
}

/// Wraps an optional record for `.sheet(item:)`: nil inside means "new".
struct EditBox<Value>: Identifiable {
    let id = UUID()
    let value: Value
}

struct LocationFormSheet: View {
    @Environment(SessionStore.self) private var store
    let existing: Location?
    let locations: [Location]
    let saved: () -> Void
    static let kinds = ["office", "room", "shelf", "bin", "other"]
    @State private var name = ""
    @State private var kind = "room"
    @State private var kindLabel = ""
    @State private var parentId: ConvexID?
    @State private var code = ""
    @State private var address = ""
    @State private var extra: [ExtraFieldRow] = []
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: existing == nil ? "New Location" : "Edit \(existing!.name)", disabled: name.trimmed.isEmpty, runner: runner, submit: {
            try await store.convex.saveLocation(
                id: existing?.id, name: name.trimmed, kind: kind,
                kindLabel: kind == "other" ? kindLabel.trimmed : (existing == nil ? nil : ""),
                parentId: parentId, code: code.blankAsNil, extraFields: ExtraFieldsEditor.fields(extra),
                address: existing == nil ? address.blankAsNil : address.trimmed
            )
            saved()
        }) {
            Section {
                TextField("Name", text: $name)
                Picker("Kind", selection: $kind) { ForEach(Self.kinds, id: \.self) { Text($0.capitalized).tag($0) } }
                if kind == "other" { TextField("Kind name", text: $kindLabel, prompt: Text("Cabinet")) }
                Picker("Inside", selection: $parentId) {
                    Text("Top level").tag(ConvexID?.none)
                    ForEach(locations.filter { $0.id != existing?.id && !$0.isArchived }) { Text(String(repeating: "   ", count: $0.depth) + $0.name).tag(ConvexID?.some($0.id)) }
                }
                TextField("Label code", text: $code, prompt: Text("Generated if empty"))
                TextField("Street address", text: $address)
            }
            ExtraFieldsEditor(rows: $extra)
        }
        .onAppear {
            guard let e = existing else { return }
            name = e.name
            kind = Self.kinds.first { $0.capitalized == e.kindName } ?? "other"
            if kind == "other" { kindLabel = e.kindName }
            parentId = e.parentId
            code = e.code ?? ""
            address = e.address ?? ""
            extra = ExtraFieldsEditor.rows(e.extraFields)
        }
    }
}

struct LocationDetailPage: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    let id: ConvexID
    @State private var editing = false
    @State private var label = false
    @State private var moving = false
    @State private var runner = ActionRunner()

    private struct Data { var location: Location; var all: [Location]; var contents: LocationContents }

    var body: some View {
        Loaded(id: id, load: {
            let all = try await store.convex.allLocations()
            guard let location = all.first(where: { $0.id == id }) else { throw NidusError(message: "This location was not found.") }
            return Data(location: location, all: all, contents: try await store.convex.locationContents(id))
        }) { data, reload in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading) {
                        Text(data.location.name).font(.largeTitle.weight(.semibold))
                        HStack {
                            Text(data.location.path).foregroundStyle(.secondary)
                            if let code = data.location.code { Text(code).monospaced().foregroundStyle(.secondary) }
                            if data.location.isArchived { StatusBadge(text: "Archived", tone: .warn) }
                        }
                        if let address = data.location.address { Text(address).foregroundStyle(.secondary) }
                    }
                    let children = data.all.filter { $0.parentId == id && !$0.isArchived }
                    if !children.isEmpty {
                        Card(title: "Inside", systemImage: "square.stack") {
                            ForEach(children) { RouteButton($0.name, .location($0.id)) }
                        }
                    }
                    if data.contents.canAssets {
                        Card(title: "Assets (\(data.contents.assets.count)\(data.contents.capped ? "+" : ""))", systemImage: "shippingbox") {
                            Table(data.contents.assets) {
                                TableColumn("Tag") { row in RouteButton(row.assetTag, .asset(row.id)) }.width(110)
                                TableColumn("Name") { Text($0.name) }
                                TableColumn("Status") { StatusBadge(text: $0.statusLabel, tone: StatusBadge.tone(forStatus: $0.status.rawValue)) }.width(100)
                                TableColumn("Where") { Text($0.locationName ?? "") .foregroundStyle(.secondary) }
                            }
                            .frame(minHeight: 200)
                        }
                    }
                    if data.contents.canStock {
                        Card(title: "Stock", systemImage: "archivebox") {
                            Table(data.contents.stock) {
                                TableColumn("SKU") { row in RouteButton(row.sku, .stock(row.stockItemId)) }.width(120)
                                TableColumn("Name") { Text($0.name) }
                                TableColumn("Qty") { Text("\(Fmt.number($0.quantity)) \($0.unit)") }.width(100)
                                TableColumn("Where") { Text($0.locationName).foregroundStyle(.secondary) }
                            }
                            .frame(minHeight: 160)
                        }
                    }
                    if !data.location.extraFields.isEmpty {
                        Card(title: "Fields", systemImage: "list.bullet") {
                            ForEach(data.location.extraFields, id: \.self) { Field($0.label, $0.value) }
                        }
                    }
                }
                .padding(24)
            }
            .navigationTitle(data.location.name)
            .toolbar {
                ToolbarItem { Button("Label", systemImage: "qrcode") { label = true } }
                if store.can("assets.write") || store.can("inventory.write") {
                    ToolbarItem { Button("Edit", systemImage: "pencil") { editing = true } }
                    ToolbarItem {
                        Menu {
                            Button("Move Assets Here…") { moving = true }
                            if !data.location.isArchived {
                                Button("Archive") { runner.run { try await store.convex.archiveLocation(id); await reload() } }
                            }
                        } label: { Label("More", systemImage: "ellipsis.circle") }
                    }
                }
            }
            .sheet(isPresented: $editing) { LocationFormSheet(existing: data.location, locations: data.all) { Task { await reload() } } }
            .sheet(isPresented: $label) { QRLabelSheet(code: "LOC:\(data.location.code ?? "")", title: data.location.name, subtitle: data.location.kindName) }
            .sheet(isPresented: $moving) { MoveHereSheet(location: data.location) { Task { await reload() } } }
        }
        .runnerAlerts(runner)
    }
}

/// Search assets by tag and move the chosen ones here (#118).
private struct MoveHereSheet: View {
    @Environment(SessionStore.self) private var store
    let location: Location
    let done: () -> Void
    @State private var search = ""
    @State private var results: [AssetSummary] = []
    @State private var chosen: [AssetSummary] = []
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Move assets to \(location.name)", action: "Move \(chosen.count)", disabled: chosen.isEmpty, runner: runner, submit: {
            let result = try await store.convex.moveAssets(chosen.map(\.id), to: location.id, note: nil)
            runner.notice = "Moved \(result.moved.whole)."
            done()
        }) {
            TextField("Find asset", text: $search, prompt: Text("Tag, name or serial"))
            ForEach(results.filter { r in !chosen.contains { $0.id == r.id } }.prefix(8)) { asset in
                Button("\(asset.assetTag) · \(asset.name)") { chosen.append(asset) }.buttonStyle(.link)
            }
            if !chosen.isEmpty {
                Section("To move") {
                    ForEach(chosen) { asset in
                        HStack {
                            Text("\(asset.assetTag) · \(asset.name)")
                            Spacer()
                            Button { chosen.removeAll { $0.id == asset.id } } label: { Image(systemName: "minus.circle") }.buttonStyle(.borderless)
                        }
                    }
                }
            }
        }
        .task(id: search) {
            guard search.trimmed.count >= 2 else { results = []; return }
            try? await Task.sleep(for: .milliseconds(250))
            results = (try? await store.convex.assets(query: search, status: nil, includeArchived: false, cursor: nil).page) ?? []
        }
    }
}

// MARK: - Categories

struct CategoriesView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @State private var creating = false
    /// Archived categories stay hidden unless asked for, like the web.
    @AppStorage("nidus.categories.showArchived") private var showArchived = false

    var body: some View {
        Loaded(load: { try await store.convex.allCategories() }) { all, reload in
            let categories = showArchived ? all : all.filter { !$0.isArchived }
            Table(categories) {
                TableColumn("Name") { row in
                    HStack {
                        RouteButton(row.name, .category(row.id))
                        if row.isArchived { StatusBadge(text: "Archived") }
                    }
                }
                TableColumn("Holds") { Text(CategoryKind(rawValue: $0.kind)?.label ?? $0.kind).foregroundStyle(.secondary) }
            }
            .sheet(isPresented: $creating) { CategoryFormSheet(existing: nil) { Task { await reload() } } }
        }
        .toolbar {
            ToolbarItem {
                Toggle("Show Archived", systemImage: "archivebox", isOn: $showArchived)
                    .help(showArchived ? "Hide archived categories" : "Show archived categories")
            }
            ToolbarItem {
                Button("Templates", systemImage: "square.on.square") { navigator.open(.categoryTemplates) }
                    .help("Start a category from a template")
            }
            if store.can("assets.write") || store.can("inventory.write") {
                ToolbarItem { Button("New Category", systemImage: "plus") { creating = true }.keyboardShortcut("n", modifiers: .command) }
            }
        }
    }
}

struct CategoryFormSheet: View {
    @Environment(SessionStore.self) private var store
    let existing: CategoryDetail?
    let saved: () -> Void
    @State private var name = ""
    @State private var kind: CategoryKind = .asset
    @State private var description = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: existing == nil ? "New Category" : "Edit Category", disabled: name.trimmed.isEmpty, runner: runner, submit: {
            try await store.convex.saveCategory(id: existing?.id, name: name.trimmed, kind: kind, description: description.blankAsNil)
            saved()
        }) {
            TextField("Name", text: $name)
            Picker("Holds", selection: $kind) { ForEach(CategoryKind.allCases) { Text($0.label).tag($0) } }
            TextField("Description", text: $description, axis: .vertical)
        }
        .onAppear {
            guard let e = existing else { return }
            name = e.name
            kind = CategoryKind(rawValue: e.kind) ?? .asset
            description = e.description ?? ""
        }
    }
}

struct CategoryDetailPage: View {
    @Environment(SessionStore.self) private var store
    let id: ConvexID
    @State private var editing = false
    @State private var addingField = false
    @State private var savingTemplate = false
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(id: id, load: { try await store.convex.category(id) }) { category, reload in
            Form {
                Section {
                    LabeledContent("Holds", value: CategoryKind(rawValue: category.kind)?.label ?? category.kind)
                    Field("Description", category.description)
                    if category.isArchived { LabeledContent("Status", value: "Archived") }
                }
                Section("Fields") {
                    if category.fields.filter({ !$0.isArchived }).isEmpty { Text("No custom fields.").foregroundStyle(.secondary) }
                    ForEach(category.fields.filter { !$0.isArchived }) { field in
                        HStack {
                            VStack(alignment: .leading) {
                                Text(field.label + (field.required ? " *" : ""))
                                Text("\(field.key) · \(field.fieldType.label)\(field.allowedValues.isEmpty ? "" : ": " + field.allowedValues.joined(separator: ", "))").font(.caption).foregroundStyle(.secondary)
                            }
                            Spacer()
                            if canWrite {
                                Button("Remove") { runner.run { try await store.convex.archiveField(field.id); await reload() } }
                            }
                        }
                    }
                    if canWrite { Button("Add Field…", systemImage: "plus") { addingField = true } }
                }
            }
            .formStyle(.grouped)
            .navigationTitle(category.name)
            .toolbar {
                if canWrite {
                    ToolbarItem { Button("Edit", systemImage: "pencil") { editing = true } }
                    if !category.isArchived {
                        ToolbarItem { Button("Archive", systemImage: "archivebox") { runner.run { try await store.convex.archiveCategory(id); await reload() } } }
                    }
                }
                if store.can("assets.write") {
                    ToolbarItem { Button("Save as Template", systemImage: "square.on.square") { savingTemplate = true } }
                }
            }
            .sheet(isPresented: $editing) { CategoryFormSheet(existing: category) { Task { await reload() } } }
            .sheet(isPresented: $savingTemplate) { SaveCategoryAsTemplateSheet(category: category) }
            .sheet(isPresented: $addingField) { FieldFormSheet(categoryId: id) { Task { await reload() } } }
        }
        .runnerAlerts(runner)
    }

    private var canWrite: Bool { store.can("assets.write") || store.can("inventory.write") }
}

private struct FieldFormSheet: View {
    @Environment(SessionStore.self) private var store
    let categoryId: ConvexID
    let saved: () -> Void
    @State private var label = ""
    @State private var key = ""
    @State private var type: FieldType = .text
    @State private var required = false
    @State private var options = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "New Field", action: "Add", disabled: label.trimmed.isEmpty, runner: runner, submit: {
            let finalKey = key.blankAsNil ?? label.lowercased().replacingOccurrences(of: " ", with: "_").filter { $0.isLetter || $0.isNumber || $0 == "_" }
            let values = type == .select ? options.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty } : nil
            try await store.convex.createField(categoryId: categoryId, key: finalKey, label: label.trimmed, type: type, required: required, allowedValues: values)
            saved()
        }) {
            TextField("Label", text: $label)
            TextField("Key", text: $key, prompt: Text("From the label"))
            Picker("Type", selection: $type) { ForEach(FieldType.allCases) { Text($0.label).tag($0) } }
            if type == .select { TextField("Choices", text: $options, prompt: Text("Comma separated")) }
            Toggle("Required", isOn: $required)
        }
    }
}
