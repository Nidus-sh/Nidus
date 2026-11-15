import SwiftUI

// MARK: - Shared form helpers

/// Runs a throwing action, tracking busy and error state for a form.
@Observable
final class FormRunner {
    var busy = false
    var error: String?
    var notice: String?

    @discardableResult
    func run(_ action: () async throws -> Void) async -> Bool {
        busy = true
        error = nil
        defer { busy = false }
        do {
            try await action()
            return true
        } catch {
            self.error = error.localizedDescription
            return false
        }
    }
}

struct SheetForm<Content: View>: View {
    @Environment(\.dismiss) private var dismiss
    let title: String
    var confirm = "Save"
    var canSave = true
    let runner: FormRunner
    var save: () async -> Bool
    @ViewBuilder var content: () -> Content

    var body: some View {
        NavigationStack {
            Form {
                content()
                ErrorSection(message: runner.error)
            }
            .disabled(runner.busy)
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(confirm, role: .confirm) {
                        Task { if await save() { dismiss() } }
                    }
                    .disabled(!canSave || runner.busy)
                }
            }
            .avoidsDuoKeyboard()
        }
    }
}

// MARK: - Categories

struct CategoryListView: View {
    @Environment(SessionStore.self) private var store
    @State private var state: Loadable<[Category]> = .loading
    @State private var showArchived = false
    @State private var creating = false

    var body: some View {
        LoadableView(state: state, retry: load) { categories in
            let shown = categories.filter { showArchived || !$0.isArchived }
            List(shown) { category in
                RouteLink(Route.category(category.id)) {
                    LabeledContent {
                        Text(CategoryKind(rawValue: category.kind)?.label ?? category.kind)
                    } label: {
                        Text(category.name)
                        if category.isArchived { Text("Archived").foregroundStyle(.orange) }
                    }
                }
            }
            .overlay { if shown.isEmpty { ContentUnavailableView("No categories", systemImage: "square.grid.2x2") } }
        }
        .navigationTitle("Categories")
        .task { await load() }
        .refreshable { await load() }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Filter", systemImage: "line.3.horizontal.decrease") { Toggle("Show archived", isOn: $showArchived) }
            }
            if store.can("assets.write") || store.can("inventory.write") {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("New category", systemImage: "plus") { creating = true }
                }
            }
        }
        .sheet(isPresented: $creating) { CategoryFormSheet(existing: nil) { Task { await load() } } }
    }

    private func load() async {
        do { state = .loaded(try await store.convex.allCategories()) }
        catch { if state.value == nil { state = .failed(error.localizedDescription) } }
    }
}

struct CategoryDetailView: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let categoryId: ConvexID
    @State private var state: Loadable<CategoryDetail> = .loading
    @State private var editing = false
    @State private var addingField = false
    @State private var confirmArchive = false
    @State private var runner = FormRunner()

    var body: some View {
        LoadableView(state: state, retry: load) { category in
            List {
                Section {
                    LabeledContent("Holds", value: CategoryKind(rawValue: category.kind)?.label ?? category.kind)
                    if let description = category.description?.nilIfBlank { Text(description) }
                    if category.isArchived { Label("Archived", systemImage: "archivebox").foregroundStyle(.orange) }
                }
                ErrorSection(message: runner.error)
                Section {
                    let fields = category.fields.filter { !$0.isArchived }
                    if fields.isEmpty { Text("No category fields").foregroundStyle(.secondary) }
                    ForEach(fields) { field in
                        VStack(alignment: .leading, spacing: 2) {
                            HStack {
                                Text(field.label)
                                if field.required { Text("Required").font(.caption2).foregroundStyle(.orange) }
                                Spacer()
                                Text(field.fieldType.label).foregroundStyle(.secondary)
                            }
                            Text(field.key + (field.allowedValues.isEmpty ? "" : " · " + field.allowedValues.joined(separator: ", ")))
                                .font(.caption).monospaced().foregroundStyle(.secondary)
                        }
                        .swipeActions {
                            if store.can("assets.write") {
                                Button("Archive", systemImage: "archivebox", role: .destructive) {
                                    Task { await runner.run { try await store.convex.archiveField(field.id) }; await load() }
                                }
                            }
                        }
                    }
                } header: {
                    Text("Fields")
                } footer: {
                    Text("Every asset in this category fills these in. Swipe to archive a field.")
                }
            }
            .navigationTitle(category.name)
            .toolbar {
                if store.can("assets.write") || store.can("inventory.write") {
                    ToolbarItem(placement: .topBarTrailing) {
                        Menu("More", systemImage: "ellipsis") {
                            Button("Edit", systemImage: "pencil") { editing = true }
                            if store.can("assets.write") {
                                Button("Add field", systemImage: "plus") { addingField = true }
                            }
                            if !category.isArchived {
                                Button("Archive", systemImage: "archivebox", role: .destructive) { confirmArchive = true }
                            }
                        }
                    }
                }
            }
            .sheet(isPresented: $editing) { CategoryFormSheet(existing: category) { Task { await load() } } }
            .sheet(isPresented: $addingField) { FieldFormSheet(categoryId: category.id) { Task { await load() } } }
            .confirmationDialog("Archive \(category.name)?", isPresented: $confirmArchive, titleVisibility: .visible) {
                Button("Archive", role: .destructive) {
                    Task {
                        if await runner.run({ try await store.convex.archiveCategory(category.id) }) { dismiss() }
                    }
                }
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
    }

    private func load() async {
        do { state = .loaded(try await store.convex.category(categoryId)) }
        catch { if state.value == nil { state = .failed(error.localizedDescription) } }
    }
}

struct CategoryFormSheet: View {
    @Environment(SessionStore.self) private var store
    let existing: CategoryDetail?
    var done: () -> Void
    @State private var name = ""
    @State private var kind: CategoryKind = .asset
    @State private var description = ""
    @State private var runner = FormRunner()

    var body: some View {
        SheetForm(title: existing == nil ? "New category" : "Edit category", canSave: name.trimmingCharacters(in: .whitespaces).count >= 2, runner: runner, save: save) {
            TextField("Name", text: $name)
            Picker("Holds", selection: $kind) { ForEach(CategoryKind.allCases) { Text($0.label).tag($0) } }
            TextField("Description", text: $description, axis: .vertical)
        }
        .onAppear {
            guard let existing, name.isEmpty else { return }
            name = existing.name
            kind = CategoryKind(rawValue: existing.kind) ?? .asset
            description = existing.description ?? ""
        }
    }

    private func save() async -> Bool {
        let ok = await runner.run {
            try await store.convex.saveCategory(id: existing?.id, name: name.trimmingCharacters(in: .whitespaces), kind: kind, description: description.nilIfBlank)
        }
        if ok { done() }
        return ok
    }
}

struct FieldFormSheet: View {
    @Environment(SessionStore.self) private var store
    let categoryId: ConvexID
    var done: () -> Void
    @State private var label = ""
    @State private var key = ""
    @State private var type: FieldType = .text
    @State private var required = false
    @State private var options = ""
    @State private var runner = FormRunner()

    var body: some View {
        SheetForm(title: "New field", canSave: label.nilIfBlank != nil && derivedKey.count >= 2, runner: runner, save: save) {
            Section {
                TextField("Label", text: $label)
                TextField("Key", text: $key, prompt: Text(derivedKey.isEmpty ? "key" : derivedKey))
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .monospaced()
                Picker("Type", selection: $type) { ForEach(FieldType.allCases) { Text($0.label).tag($0) } }
                Toggle("Required", isOn: $required)
            } footer: {
                Text("The key is the CSV import column and cannot change later.")
            }
            if type == .select {
                Section("Choices") {
                    TextField("One per line", text: $options, axis: .vertical).lineLimit(3...10)
                }
            }
        }
    }

    private var derivedKey: String {
        let source = key.nilIfBlank ?? label
        return source.lowercased()
            .replacingOccurrences(of: "[^a-z0-9]+", with: "_", options: .regularExpression)
            .trimmingCharacters(in: CharacterSet(charactersIn: "_"))
    }

    private func save() async -> Bool {
        let choices = options.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        let ok = await runner.run {
            try await store.convex.createField(categoryId: categoryId, key: derivedKey, label: label.trimmingCharacters(in: .whitespaces), type: type, required: required, allowedValues: type == .select ? choices : nil)
        }
        if ok { done() }
        return ok
    }
}

// MARK: - Location editing

struct LocationFormSheet: View {
    @Environment(SessionStore.self) private var store
    let existing: Location?
    var parentId: ConvexID?
    var done: () -> Void

    static let kinds = ["office", "room", "shelf", "bin", "other"]

    @State private var name = ""
    @State private var kind = "room"
    @State private var kindLabel = ""
    @State private var code = ""
    @State private var parent: ConvexID?
    @State private var extras: [ExtraRow] = []
    @State private var address = ""
    @State private var searchingAddress = false
    @State private var locations: [Location] = []
    @State private var runner = FormRunner()

    var body: some View {
        SheetForm(title: existing == nil ? "New location" : "Edit location", canSave: name.nilIfBlank != nil, runner: runner, save: save) {
            Section {
                TextField("Name", text: $name)
                Picker("Kind", selection: $kind) {
                    ForEach(Self.kinds, id: \.self) { Text($0.capitalized).tag($0) }
                }
                if kind == "other" {
                    TextField("Kind name (e.g. Cabinet)", text: $kindLabel)
                }
                TextField("Code (for LOC: labels)", text: $code)
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .monospaced()
                LocationPicker(title: "Inside", locations: locations.filter { $0.id != existing?.id && !$0.path.hasPrefix((existing?.path ?? "\u{0}") + "/") }, selection: $parent, noneLabel: "Top level")
            } footer: {
                Text("Codes use letters, numbers, - and _. A location label scans as LOC:CODE.")
            }
            Section {
                HStack {
                    TextField("Street address", text: $address, axis: .vertical)
                        .textContentType(.fullStreetAddress)
                    Button { searchingAddress = true } label: { Image(systemName: "magnifyingglass") }
                        .buttonStyle(.borderless)
                        .accessibilityLabel("Search Apple Maps for the address")
                }
            } header: {
                Text("Address")
            } footer: {
                Text("Used to work out driving distance for mileage trips.")
            }
            ExtraFieldsEditor(rows: $extras)
        }
        .sheet(isPresented: $searchingAddress) {
            PlaceSearchSheet(title: "Address", current: address.nilIfBlank.map(PlaceDraft.typed)) { picked in
                address = picked?.address ?? ""
            }
        }
        .task {
            if let existing, name.isEmpty {
                name = existing.name
                code = existing.code ?? ""
                parent = existing.parentId
                kind = Self.kinds.first { $0.capitalized == existing.kindName } ?? "other"
                if kind == "other" { kindLabel = existing.kindName }
                extras = existing.extraFields.map { ExtraRow(label: $0.label, value: $0.value) }
                address = existing.address ?? ""
            } else if existing == nil {
                parent = parentId
            }
            locations = (try? await store.convex.locations()) ?? []
        }
    }

    private func save() async -> Bool {
        let ok = await runner.run {
            try await store.convex.saveLocation(
                id: existing?.id,
                name: name.trimmingCharacters(in: .whitespaces),
                kind: kind,
                kindLabel: kind == "other" ? kindLabel.trimmingCharacters(in: .whitespaces) : (existing == nil ? nil : ""),
                parentId: parent,
                code: code.nilIfBlank?.uppercased() ?? (existing == nil ? nil : ""),
                extraFields: extras.compactMap { row in row.label.nilIfBlank.map { ExtraField(label: $0, value: row.value) } },
                address: address.nilIfBlank?.trimmingCharacters(in: .whitespacesAndNewlines) ?? (existing == nil ? nil : "")
            )
        }
        if ok { done() }
        return ok
    }
}

// MARK: - Stock admin

struct StockItemFormSheet: View {
    @Environment(SessionStore.self) private var store
    var done: (ConvexID) -> Void
    @State private var sku = ""
    @State private var name = ""
    @State private var unit = "each"
    @State private var description = ""
    @State private var categoryId: ConvexID?
    @State private var reorder = ""
    @State private var condition: AssetCondition?
    @State private var categories: [Category] = []
    @State private var runner = FormRunner()
    @State private var scanning = false

    var body: some View {
        SheetForm(title: "New stock item", confirm: "Create", canSave: sku.nilIfBlank != nil && name.nilIfBlank != nil, runner: runner, save: save) {
            Section {
                HStack {
                    TextField("SKU", text: $sku)
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                        .monospaced()
                    Button("Scan", systemImage: "barcode.viewfinder") { scanning = true }.labelStyle(.iconOnly)
                }
                TextField("Name", text: $name)
                TextField("Unit", text: $unit)
                Picker("Category", selection: $categoryId) {
                    Text("None").tag(ConvexID?.none)
                    ForEach(categories.filter { $0.kind != "asset" && !$0.isArchived }) { Text($0.name).tag(ConvexID?.some($0.id)) }
                }
                Picker("Condition", selection: $condition) {
                    Text("Not tracked").tag(AssetCondition?.none)
                    ForEach(AssetCondition.allCases) { Text($0.label).tag(AssetCondition?.some($0)) }
                }
            }
            Section {
                TextField("Reorder point", text: $reorder, prompt: Text("Company default"))
                    .keyboardType(.numberPad)
                TextField("Description", text: $description, axis: .vertical)
            } footer: {
                Text("Receive stock from the item page once it exists.")
            }
        }
        .task { categories = (try? await store.convex.categories()) ?? [] }
        .fullScreenCover(isPresented: $scanning) {
            CodeCaptureView(title: "Scan SKU") { code in
                sku = code.hasPrefix("SKU:") ? String(code.dropFirst(4)) : code
                scanning = false
            }
        }
    }

    private func save() async -> Bool {
        var newId: ConvexID?
        let ok = await runner.run {
            newId = try await store.convex.createStockItem(
                sku: sku.trimmingCharacters(in: .whitespaces), name: name.trimmingCharacters(in: .whitespaces),
                unit: unit.nilIfBlank, description: description.nilIfBlank, categoryId: categoryId,
                reorderPoint: Int(reorder), condition: condition
            )
        }
        if ok, let newId { done(newId) }
        return ok
    }
}

struct StockEditSheet: View {
    @Environment(SessionStore.self) private var store
    let item: StockDetail
    var done: () -> Void
    @State private var name = ""
    @State private var unit = ""
    @State private var description = ""
    @State private var categoryId: ConvexID?
    @State private var condition: AssetCondition?
    @State private var extras: [ExtraRow] = []
    @State private var categories: [Category] = []
    @State private var runner = FormRunner()
    @State private var loaded = false

    var body: some View {
        SheetForm(title: "Edit \(item.sku)", canSave: name.nilIfBlank != nil, runner: runner, save: save) {
            Section {
                TextField("Name", text: $name)
                TextField("Unit", text: $unit)
                Picker("Category", selection: $categoryId) {
                    Text("None").tag(ConvexID?.none)
                    ForEach(categories.filter { $0.kind != "asset" }) { Text($0.name).tag(ConvexID?.some($0.id)) }
                }
                Picker("Condition", selection: $condition) {
                    Text("Not tracked").tag(AssetCondition?.none)
                    ForEach(AssetCondition.allCases) { Text($0.label).tag(AssetCondition?.some($0)) }
                }
                TextField("Description", text: $description, axis: .vertical)
            }
            ExtraFieldsEditor(rows: $extras)
        }
        .task {
            if !loaded {
                loaded = true
                name = item.name
                unit = item.unit
                description = item.description ?? ""
                categoryId = item.categoryId
                condition = item.condition
                extras = item.extraFields.map { ExtraRow(label: $0.label, value: $0.value) }
            }
            categories = (try? await store.convex.categories()) ?? []
        }
    }

    private func save() async -> Bool {
        let ok = await runner.run {
            try await store.convex.updateStockItem(
                item.id, name: name.trimmingCharacters(in: .whitespaces), unit: unit.nilIfBlank,
                description: description.nilIfBlank, categoryId: categoryId, condition: condition,
                extraFields: extras.compactMap { row in row.label.nilIfBlank.map { ExtraField(label: $0, value: row.value) } }
            )
        }
        if ok { done() }
        return ok
    }
}

struct ReorderPointSheet: View {
    @Environment(SessionStore.self) private var store
    let item: StockDetail
    var done: () -> Void
    @State private var useDefault = true
    @State private var value = 3
    @State private var runner = FormRunner()

    var body: some View {
        SheetForm(title: "Reorder point", runner: runner, save: save) {
            Section {
                Toggle("Use company default", isOn: $useDefault)
                if !useDefault {
                    Stepper("Alert at \(value) \(item.unit)", value: $value, in: 0...100_000)
                }
            } footer: {
                Text("An alert goes out when on-hand drops to this number or below.")
            }
        }
        .onAppear {
            useDefault = item.reorderPoint == nil
            value = Int(item.reorderPoint ?? item.effectiveReorderPoint)
        }
    }

    private func save() async -> Bool {
        let ok = await runner.run { try await store.convex.setReorderPoint(item.id, useDefault ? nil : value) }
        if ok { done() }
        return ok
    }
}

/// Count history, open discrepancies, and recent transfers and adjustments.
struct InventoryActivityView: View {
    @Environment(SessionStore.self) private var store
    @State private var tab = 0
    @State private var sessions: [CountSessionRow] = []
    @State private var discrepancies: [Discrepancy] = []
    @State private var status = "open"
    @State private var operations: OperationsLog?
    @State private var runner = FormRunner()

    var body: some View {
        List {
            // In the list, not the toolbar: a toolbar picker overflows the
            // narrow list column of the wide layout.
            Section {
                Picker("View", selection: $tab) {
                    Text("Discrepancies").tag(0)
                    Text("Counts").tag(1)
                    Text("Moves").tag(2)
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
            }
            ErrorSection(message: runner.error)
            switch tab {
            case 0:
                Section {
                    Picker("Status", selection: $status) {
                        Text("Open").tag("open")
                        Text("Adjusted").tag("adjusted")
                        Text("Dismissed").tag("dismissed")
                    }
                    .pickerStyle(.segmented)
                }
                if discrepancies.isEmpty { Text("Nothing here").foregroundStyle(.secondary) }
                ForEach(discrepancies) { row in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(row.sourceLabel).font(.body.weight(.medium))
                            Spacer()
                            Text(row.createdAt.date, format: .dateTime.month().day())
                                .font(.caption).foregroundStyle(.secondary)
                        }
                        Text("Expected \(Self.describe(row.expectedJson)) · found \(Self.describe(row.actualJson))")
                            .font(.subheadline)
                        Text("By \(row.actorName)" + (row.note.map { " · \($0)" } ?? ""))
                            .font(.caption).foregroundStyle(.secondary)
                        if let assetId = row.assetId {
                            RouteLink("Open asset", value: Route.asset(assetId)).font(.caption)
                        } else if let stockId = row.stockItemId {
                            RouteLink("Open stock item", value: Route.stock(stockId)).font(.caption)
                        }
                    }
                    .swipeActions {
                        if row.status == "open", store.can("inventory.write") || store.can("assets.write") {
                            Button("Dismiss") { Task { await resolve(row, adjust: false) } }.tint(.gray)
                            Button("Adjust") { Task { await resolve(row, adjust: true) } }.tint(.blue)
                        }
                    }
                }
            case 1:
                if sessions.isEmpty { Text("No synced counts yet").foregroundStyle(.secondary) }
                ForEach(sessions) { session in
                    LabeledContent {
                        Text((session.syncedAt ?? session.openedAt).date, format: .dateTime.month().day().hour().minute())
                    } label: {
                        Text(session.startedByName)
                        if let note = session.note { Text(note) }
                    }
                }
            default:
                if let operations {
                    Section("Stock transfers") { movements(operations.stockTransfers) }
                    Section("Adjustments") { movements(operations.adjustments) }
                    Section("Asset moves") {
                        if operations.assetTransfers.isEmpty { Text("None").foregroundStyle(.secondary) }
                        ForEach(operations.assetTransfers) { row in
                            RouteLink(Route.asset(row.assetId)) {
                                VStack(alignment: .leading) {
                                    HStack {
                                        Text(row.assetTag ?? "Asset").monospaced()
                                        if row.discrepancy { Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange) }
                                    }
                                    Text("\(row.fromPath ?? "—") → \(row.toPath ?? "—")").font(.caption).foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle("Activity")
        .task(id: "\(tab)|\(status)") { await load() }
        .refreshable { await load() }
    }

    @ViewBuilder
    private func movements(_ rows: [OperationsLog.Movement]) -> some View {
        if rows.isEmpty { Text("None").foregroundStyle(.secondary) }
        ForEach(rows) { row in
            VStack(alignment: .leading, spacing: 2) {
                HStack {
                    Text(row.sku ?? "Item").monospaced()
                    Spacer()
                    Text(row.quantity.whole).monospacedDigit()
                }
                Text([row.fromPath, row.toPath].compactMap { $0 }.joined(separator: " → ") + (row.actorName.map { " · \($0)" } ?? ""))
                    .font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    /// Discrepancy payloads are small JSON objects; show their values plainly.
    static func describe(_ json: String) -> String {
        guard let data = json.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data)
        else { return json }
        if let dict = object as? [String: Any] {
            return dict.sorted { $0.key < $1.key }.map { "\($0.key) \($0.value)" }.joined(separator: ", ")
        }
        return "\(object)"
    }

    private func load() async {
        await runner.run {
            switch tab {
            case 0: discrepancies = try await store.convex.discrepancies(status: status)
            case 1: sessions = try await store.convex.countSessions()
            default: operations = try await store.convex.operations()
            }
        }
    }

    private func resolve(_ row: Discrepancy, adjust: Bool) async {
        await runner.run { try await store.convex.resolveDiscrepancy(row.id, adjust: adjust) }
        await load()
    }
}
