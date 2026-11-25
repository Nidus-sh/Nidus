import SwiftUI

// Reading an invoice on this device and turning its lines into assets and stock. Mirrors the web review
// (`components/invoice-review.tsx`): nothing is created until the person presses Create, and every create goes
// through the normal mutations, so permissions, location scope, tenets and limits apply unchanged.

/// The "Items on this invoice" section of the invoice page.
struct InvoiceItemsSection: View {
    @Environment(SessionStore.self) private var store
    let invoice: Invoice
    var changed: () -> Void
    @State private var state: InvoiceReadState?
    @State private var progress: String?
    @State private var error: String?
    @State private var review: ReviewMode?
    @State private var readTask: Task<Void, Never>?
    /// Waiting for a read by the company's cloud AI (it runs on the server).
    @State private var waiting = false
    @State private var starting = false

    private var canWrite: Bool { store.can("assets.write") || store.can("inventory.write") }

    var body: some View {
        Section {
            if let progress {
                HStack(spacing: 12) {
                    ProgressView()
                    VStack(alignment: .leading, spacing: 2) {
                        Text(progress)
                        Text("On this device. The file is not sent anywhere to be read.").font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button("Stop", role: .cancel) { readTask?.cancel() }.buttonStyle(.borderless)
                }
            } else if waiting || state?.extraction?.status == "reading" {
                HStack(spacing: 12) {
                    ProgressView()
                    Text("Reading\(state?.extraction?.readByLabel.map { " with \($0)" } ?? "")… This usually takes under a minute.")
                }
            } else if let extraction = state?.extraction {
                status(extraction)
            }
            if let error {
                Label(error, systemImage: "exclamationmark.triangle.fill").foregroundStyle(.red)
            }
            if canWrite, progress == nil, !busyReading {
                let again = state?.extraction != nil
                if OnDeviceInvoiceReader.isAvailable {
                    Button(again ? "Read again on this device" : "Read on this device", systemImage: "apple.intelligence") {
                        readTask = Task { await readOnDevice() }
                    }
                    .disabled(invoice.url == nil)
                }
                if state?.enabled == true {
                    Button(again ? "Read again with your company's AI" : "Read with your company's AI", systemImage: "sparkles") {
                        Task { await readInCloud() }
                    }
                    .disabled(starting)
                }
                Button(state?.extraction?.status == "applied" ? "Add more items by hand" : "Add items by hand", systemImage: "list.bullet.rectangle") {
                    review = .byHand
                }
            }
        } header: {
            Text("Items on this invoice")
        } footer: {
            if canWrite, progress == nil, !busyReading, state?.extraction == nil || state?.extraction?.status == "failed" {
                if let reason = OnDeviceInvoiceReader.unavailableReason {
                    Text(state?.enabled == true ? "\(reason) You can still read it with your company's AI." : reason)
                } else {
                    Text("Apple Intelligence reads the vendor, totals and line items on this device, without sending the file anywhere. You check each line before anything is created.")
                }
            }
        }
        .task(id: invoice.id) {
            await load()
            // A read started elsewhere (or before the page was left) is still running: follow it.
            if state?.extraction?.status == "reading" { await waitForCloudRead() }
        }
        .sheet(item: $review) { mode in
            switch mode {
            case .read:
                if let extraction = state?.extraction, let result = extraction.result {
                    InvoiceReviewSheet(invoice: invoice, extraction: extraction, result: result) { reviewed() }
                }
            case .byHand:
                InvoiceReviewSheet(invoice: invoice, extraction: nil) { reviewed() }
            }
        }
    }

    private var busyReading: Bool { waiting || starting || state?.extraction?.status == "reading" }

    private func reviewed() {
        Task { await load(); changed() }
    }

    @ViewBuilder
    private func status(_ extraction: InvoiceReadState.Extraction) -> some View {
        switch extraction.status {
        case "reading":
            Label("Being read\(extraction.readByLabel.map { " by \($0)" } ?? ""). Pull to refresh.", systemImage: "hourglass")
        case "failed":
            Label(extraction.error ?? "The invoice could not be read.", systemImage: "exclamationmark.triangle").foregroundStyle(.orange)
        case "applied":
            let s = extraction.appliedSummary
            Label(
                "Confirmed \(extraction.createdAt.date.formatted(date: .abbreviated, time: .omitted)): \(Int(s?.assets ?? 0)) assets created, \(Int(s?.linked ?? 0)) linked, \(Int(s?.stockLines ?? 0)) stock lines received.",
                systemImage: "checkmark.circle.fill"
            )
        default:
            if let result = extraction.result {
                Button {
                    review = .read
                } label: {
                    LabeledContent {
                        Image(systemName: "chevron.right").foregroundStyle(.tertiary)
                    } label: {
                        Text("Review \(result.lines.count) \(result.lines.count == 1 ? "line" : "lines")")
                        if let by = extraction.readByLabel { Text("Read by \(by)") }
                    }
                }
                .tint(.primary)
                .disabled(!canWrite)
            }
        }
    }

    private func load() async {
        state = try? await store.convex.invoiceRead(invoice.id)
    }

    /// Starts a read with the company's own Anthropic or OpenAI key (Administration → AI), then waits for it.
    private func readInCloud() async {
        error = nil
        starting = true
        do {
            try await store.convex.startInvoiceRead(invoice.id)
            starting = false
            await load()
            await waitForCloudRead()
            if state?.extraction?.status == "ready" { review = .read }
        } catch {
            starting = false
            self.error = error.localizedDescription
        }
    }

    /// The app has no live updates, so it checks every few seconds while the read is running. The server reports a
    /// read that runs past five minutes as failed, so this always ends.
    private func waitForCloudRead() async {
        waiting = true
        defer { waiting = false }
        let deadline = Date.now.addingTimeInterval(6 * 60)
        while state?.extraction?.status == "reading", Date.now < deadline, !Task.isCancelled {
            try? await Task.sleep(for: .seconds(3))
            if Task.isCancelled { return }
            if let next = try? await store.convex.invoiceRead(invoice.id) { state = next }
        }
    }

    private func readOnDevice() async {
        error = nil
        progress = "Opening the invoice…"
        defer { progress = nil; readTask = nil }
        do {
            guard let url = invoice.url.flatMap(URL.init(string:)) else { throw NidusError(message: "The invoice file could not be opened.") }
            let (data, response) = try await URLSession.shared.data(from: url)
            if let http = response as? HTTPURLResponse, http.statusCode != 200 {
                throw NidusError(message: "The invoice file could not be downloaded (\(http.statusCode)).")
            }
            let categories = try await store.convex.categories().filter { !$0.isArchived }
            let read = try await OnDeviceInvoiceReader.read(
                data: data,
                contentType: invoice.contentType,
                assetCategories: categories.filter { $0.kind != "stock" }.map(\.name),
                stockCategories: categories.filter { $0.kind != "asset" }.map(\.name),
                progress: { progress = $0 }
            )
            try Task.checkCancellation()
            progress = "Saving…"
            try await store.convex.saveDeviceInvoiceRead(invoice.id, read: read)
            await load()
            if state?.extraction?.status == "ready" { review = .read }
        } catch is CancellationError {
            // Stopped by the person.
        } catch {
            if !Task.isCancelled { self.error = error.localizedDescription }
        }
    }
}

private enum ReviewMode: String, Identifiable {
    case read, byHand
    var id: String { rawValue }
}

// MARK: - Review

private enum LineAction: String, CaseIterable, Identifiable {
    case createAssets, linkAssets, receiveExisting, receiveNew, skip
    var id: String { rawValue }
    var label: String {
        switch self {
        case .createAssets: "Create new assets"
        case .linkAssets: "Link existing assets"
        case .receiveExisting: "Receive into a stock item"
        case .receiveNew: "Create a new stock item"
        case .skip: "Skip"
        }
    }

    var isStock: Bool { self == .receiveExisting || self == .receiveNew }
    var isAsset: Bool { self == .createAssets || self == .linkAssets }
}

private struct UnitDraft: Identifiable {
    let id = UUID()
    var tag: String
    var serial: String
}

private struct PickedStock: Hashable { let id: ConvexID; let sku: String; let name: String }

private struct LineDraft: Identifiable {
    let id: Int
    /// Added by the person, not read from the file; it can be removed.
    var manual = false
    let line: InvoiceReadState.Line
    let match: InvoiceReadState.Match?
    var action: LineAction
    var name: String
    var categoryId: ConvexID?
    var units: [UnitDraft]
    var linkAssets: [InvoiceReadState.Match.ExistingAsset]
    var stockItem: PickedStock?
    var sku: String
    var quantity: String
    var setUnitCost: Bool
}

/// Most units an asset line lays out for tagging; bigger orders are split by hand.
private let maxAssetUnits = 50

private enum Drafts {
    static func code(_ value: String) -> String {
        let code = value.trimmingCharacters(in: .whitespaces).uppercased().replacing(/\s+/, with: "-")
        return code.wholeMatch(of: /[A-Z0-9][A-Z0-9._\/-]{0,39}/) != nil ? code : ""
    }

    static func name(_ line: InvoiceReadState.Line) -> String {
        let made = [line.manufacturer, line.model].compactMap { $0 }.joined(separator: " ").trimmingCharacters(in: .whitespaces)
        return String((made.isEmpty ? line.description : made).prefix(120))
    }

    static func units(_ line: InvoiceReadState.Line, _ match: InvoiceReadState.Match?, atLeastOne: Bool) -> [UnitDraft] {
        let known = Set((match?.existingAssets ?? []).map(\.serial))
        let serials = line.serialNumbers.filter { !known.contains($0) }
        let wanted = atLeastOne ? max(Int(line.quantity), 1) : (line.kind == "asset" ? Int(line.quantity) - known.count : 0)
        let count = min(maxAssetUnits, max(wanted, serials.count, 0))
        return (0 ..< count).map { i in
            let serial = i < serials.count ? serials[i] : ""
            return UnitDraft(tag: code(serial), serial: serial)
        }
    }

    static func initial(_ result: InvoiceReadState.Result, _ matches: [InvoiceReadState.Match]) -> [LineDraft] {
        result.lines.enumerated().map { index, line in
            let match = index < matches.count ? matches[index] : nil
            let units = units(line, match, atLeastOne: false)
            var action = LineAction.skip
            if line.kind == "asset" {
                action = !units.isEmpty ? .createAssets : (match?.existingAssets.isEmpty == false ? .linkAssets : .skip)
            } else if line.kind == "stock" {
                // A name-only match is a suggestion; only an exact SKU is received into by default.
                action = match?.stockItem?.exactSku == true ? .receiveExisting : .receiveNew
            }
            return LineDraft(
                id: index,
                line: line,
                match: match,
                action: action,
                name: name(line),
                categoryId: match?.categoryId,
                units: units,
                linkAssets: match?.existingAssets ?? [],
                stockItem: match?.stockItem.map { PickedStock(id: $0.id, sku: $0.sku, name: $0.name) },
                sku: code(line.partNumber ?? ""),
                quantity: String(Int(line.quantity)),
                setUnitCost: line.unitPriceMinor != nil
            )
        }
    }

    /// A line the person adds: something the read missed, or an invoice that was never read.
    static func manual(id: Int, kind: String) -> LineDraft {
        let line = InvoiceReadState.Line(
            description: kind == "asset" ? "Asset added by hand" : "Stock added by hand",
            kind: kind, quantity: 1, unitPriceMinor: nil, lineTotalMinor: nil,
            manufacturer: nil, model: nil, partNumber: nil, serialNumbers: [], categoryName: nil
        )
        return LineDraft(
            id: id, manual: true, line: line, match: nil,
            action: kind == "asset" ? .createAssets : .receiveExisting,
            name: "", categoryId: nil,
            units: kind == "asset" ? [UnitDraft(tag: "", serial: "")] : [],
            linkAssets: [], stockItem: nil, sku: "", quantity: "1", setUnitCost: false
        )
    }

    static func problem(_ draft: LineDraft) -> String? {
        switch draft.action {
        case .skip:
            return nil
        case .linkAssets:
            return draft.linkAssets.isEmpty ? "Choose at least one asset to link." : nil
        case .createAssets:
            if draft.categoryId == nil { return "Choose a category." }
            if draft.name.trimmingCharacters(in: .whitespaces).isEmpty { return "Enter a name." }
            if draft.units.isEmpty { return "Add at least one unit." }
            let tags = draft.units.map { $0.tag.trimmingCharacters(in: .whitespaces).uppercased() }
            if tags.contains(where: \.isEmpty) { return "Every unit needs an asset tag." }
            if Set(tags).count != tags.count { return "Asset tags must be different." }
            return nil
        case .receiveExisting, .receiveNew:
            guard let quantity = Int(draft.quantity), quantity >= 1 else { return "Quantity must be a whole number of 1 or more." }
            _ = quantity
            if draft.action == .receiveExisting, draft.stockItem == nil { return "Choose a stock item." }
            if draft.action == .receiveNew {
                if code(draft.sku).isEmpty { return "Enter a SKU (letters, digits, . _ / -)." }
                if draft.name.trimmingCharacters(in: .whitespaces).isEmpty { return "Enter a name." }
            }
            return nil
        }
    }
}

private struct StockPick: Identifiable { let id: Int }
private struct AssetPick: Identifiable { let id: Int }

struct InvoiceReviewSheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let invoice: Invoice
    /// Nil when the lines are added by hand, with no read behind them.
    let extraction: InvoiceReadState.Extraction?
    let result: InvoiceReadState.Result
    var finished: () -> Void

    /// Lines added by hand with nothing read: the result carries the invoice's own details and no lines.
    init(invoice: Invoice, extraction: InvoiceReadState.Extraction?, result: InvoiceReadState.Result? = nil, finished: @escaping () -> Void) {
        self.invoice = invoice
        self.extraction = extraction
        self.result = result ?? InvoiceReadState.Result(
            vendor: invoice.vendor, invoiceNumber: invoice.invoiceNumber, invoiceDate: invoice.invoiceDate,
            currency: invoice.currency, totalMinor: invoice.amountMinor, lines: []
        )
        self.finished = finished
    }

    @State private var drafts: [LineDraft] = []
    @State private var categories: [Category] = []
    @State private var locations: [Location] = []
    @State private var locationId: ConvexID?
    @State private var fillDetails = false
    @State private var errors: [Int: String] = [:]
    /// Lines (and asset units) already created, so a retry after an error does not repeat them.
    @State private var done: Set<String> = []
    @State private var runner = FormRunner()
    @State private var pickingStock: StockPick?
    @State private var pickingAsset: AssetPick?
    @State private var nextManualId = 10_000
    /// Keys stock receipts so a retry never receives twice, read or by hand.
    @State private var sessionKey = "hand-\(UUID().uuidString.prefix(8))"

    private var missingDetails: Bool {
        extraction != nil && ((result.vendor != nil && invoice.vendor == nil)
            || (result.totalMinor != nil && invoice.amountMinor == nil)
            || (result.invoiceDate != nil && invoice.invoiceDate == nil))
    }

    private var canAssets: Bool { store.can("assets.write") }
    private var canStock: Bool { store.can("inventory.write") }

    private var open: [LineDraft] { drafts.filter { !done.contains("line:\($0.id)") } }
    private var needsLocation: Bool { open.contains { $0.action.isStock } }
    private var pending: Int { open.filter { $0.action != .skip }.count }

    var body: some View {
        NavigationStack {
            Form {
                if let extraction {
                Section {
                    LabeledContent("Vendor", value: result.vendor ?? "—")
                    LabeledContent("Invoice number", value: result.invoiceNumber ?? "—")
                    LabeledContent("Date") {
                        Text(result.invoiceDate.map { day in
                            var style = Date.FormatStyle(date: .abbreviated, time: .omitted)
                            style.timeZone = TimeZone(identifier: "UTC")!
                            return day.date.formatted(style)
                        } ?? "—")
                    }
                    LabeledContent("Total", value: money(result.totalMinor) ?? "—")
                    if missingDetails {
                        Toggle("Fill in the invoice's missing vendor, date and total", isOn: $fillDetails)
                    }
                } header: {
                    Text("What was read")
                } footer: {
                    Text("Read by \(extraction.readByLabel ?? "AI"). Check each line; nothing is created until you press Create.")
                }
                } else {
                    Section {
                        Text("Add a line for each thing on the invoice. Create new assets and stock, or choose ones already in Nidus. Nothing is created until you press Create.")
                            .foregroundStyle(.secondary)
                    }
                }

                Section {
                    LocationPicker(title: "Location", locations: locations, selection: $locationId, noneLabel: needsLocation ? "Choose…" : "None")
                } footer: {
                    Text(needsLocation ? "Stock is received here, and new assets are placed here." : "New assets are placed here.")
                }

                ForEach($drafts) { $draft in
                    lineSection($draft)
                }

                Section {
                    if canAssets { Button("Add an asset line", systemImage: "plus") { addLine("asset") } }
                    if canStock { Button("Add a stock line", systemImage: "plus") { addLine("stock") } }
                } footer: {
                    if extraction != nil { Text("For anything the read missed.") }
                }

                ErrorSection(message: runner.error)
            }
            .disabled(runner.busy)
            .sheetFormOnMac(width: 680, height: 680)
            .navigationTitle(extraction == nil ? "Add invoice items" : "Review invoice")
            .inlineTitleOnPhone()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(pending == 0 ? "Finish" : "Create", role: .confirm) { Task { await apply() } }
                        .disabled(runner.busy)
                }
            }
            .sheet(item: $pickingStock) { pick in
                NavigationStack {
                    StockPicker { item in
                        if let index = drafts.firstIndex(where: { $0.id == pick.id }) {
                            drafts[index].stockItem = PickedStock(id: item.id, sku: item.sku, name: item.name)
                        }
                        pickingStock = nil
                    }
                    .pickerSheetOnMac { pickingStock = nil }
                    .avoidsDuoKeyboard()
                }
            }
            .sheet(item: $pickingAsset) { pick in
                NavigationStack {
                    AssetSearchPicker(exclude: Set(drafts.first { $0.id == pick.id }?.linkAssets.map(\.assetId) ?? [])) { asset in
                        if let index = drafts.firstIndex(where: { $0.id == pick.id }) {
                            drafts[index].linkAssets.append(.init(serial: "", assetId: asset.id, assetTag: asset.assetTag, name: asset.name))
                        }
                        pickingAsset = nil
                    }
                    .pickerSheetOnMac { pickingAsset = nil }
                    .avoidsDuoKeyboard()
                }
            }
            .task {
                guard drafts.isEmpty else { return }
                if let extraction {
                    drafts = Drafts.initial(result, extraction.matches)
                    sessionKey = extraction.id
                } else {
                    addLine(canAssets ? "asset" : "stock")
                }
                fillDetails = missingDetails
                categories = (try? await store.convex.categories().filter { !$0.isArchived }) ?? []
                locations = (try? await store.convex.locations().filter { !$0.isArchived }) ?? []
            }
            .avoidsDuoKeyboard()
        }
    }

    // MARK: Line

    private func actions(for line: InvoiceReadState.Line) -> [LineAction] {
        LineAction.allCases.filter { action in
            if action.isAsset { return store.can("assets.write") }
            if action.isStock { return store.can("inventory.write") }
            return true
        }
    }

    @ViewBuilder
    private func lineSection(_ draft: Binding<LineDraft>) -> some View {
        let d = draft.wrappedValue
        let isDone = done.contains("line:\(d.id)")
        Section {
            if isDone {
                Label("Created and linked", systemImage: "checkmark.circle.fill").foregroundStyle(.green)
            } else {
                Picker("Action", selection: Binding(
                    get: { d.action },
                    set: { action in
                        draft.wrappedValue.action = action
                        if action == .createAssets, d.units.isEmpty { draft.wrappedValue.units = Drafts.units(d.line, d.match, atLeastOne: true) }
                    }
                )) {
                    ForEach(actions(for: d.line)) { Text($0.label).tag($0) }
                }
                switch d.action {
                case .createAssets:
                    TextField("Name", text: draft.name, prompt: Text("e.g. Dell Latitude 7440"))
                    categoryPicker(draft, assets: true)
                    ForEach(draft.units) { $unit in
                        let number = (d.units.firstIndex { $0.id == unit.id } ?? 0) + 1
                        LabeledContent(d.units.count > 1 ? "Unit \(number)" : "Unit") {
                            HStack {
                                TextField("Asset tag", text: $unit.tag, prompt: Text("Asset tag"))
                                    .labelsHidden()
                                    .capitalizesCharacters().autocorrectionDisabled().monospaced()
                                TextField("Serial", text: $unit.serial, prompt: Text("Serial (optional)"))
                                    .labelsHidden()
                                    .capitalizesCharacters().autocorrectionDisabled().monospaced()
                                #if os(macOS)
                                if d.units.count > 1 {
                                    Button("Remove unit", systemImage: "minus.circle") {
                                        draft.wrappedValue.units.removeAll { $0.id == unit.id }
                                    }
                                    .labelStyle(.iconOnly)
                                    .buttonStyle(.borderless)
                                    .help("Remove this unit")
                                }
                                #endif
                            }
                        }
                    }
                    .onDelete { draft.wrappedValue.units.remove(atOffsets: $0) }
                    if d.units.count < maxAssetUnits {
                        Button("Add unit", systemImage: "plus") { draft.wrappedValue.units.append(UnitDraft(tag: "", serial: "")) }
                    }
                case .linkAssets:
                    ForEach(d.linkAssets, id: \.assetId) { asset in
                        LabeledContent(asset.name) {
                            HStack {
                                Text(asset.assetTag).monospaced().foregroundStyle(.secondary)
                                #if os(macOS)
                                Button("Remove", systemImage: "minus.circle") {
                                    draft.wrappedValue.linkAssets.removeAll { $0.assetId == asset.assetId }
                                }
                                .labelStyle(.iconOnly)
                                .buttonStyle(.borderless)
                                .help("Don't link this asset")
                                #endif
                            }
                        }
                    }
                    .onDelete { draft.wrappedValue.linkAssets.remove(atOffsets: $0) }
                    Button("Choose an asset", systemImage: "magnifyingglass") { pickingAsset = AssetPick(id: d.id) }
                case .receiveExisting:
                    #if os(macOS)
                    LabeledContent("Stock item") {
                        HStack {
                            if let item = d.stockItem { Text("\(item.name) (\(item.sku))") }
                            Button(d.stockItem == nil ? "Choose…" : "Change…") { pickingStock = StockPick(id: d.id) }
                        }
                    }
                    #else
                    Button {
                        pickingStock = StockPick(id: d.id)
                    } label: {
                        LabeledContent("Stock item", value: d.stockItem.map { "\($0.name) (\($0.sku))" } ?? "Choose…")
                    }
                    .tint(.primary)
                    #endif
                    quantityField(draft)
                case .receiveNew:
                    TextField("Name", text: draft.name, prompt: Text("e.g. USB-C charger"))
                    TextField("SKU", text: draft.sku, prompt: Text("e.g. CHG-USBC-65"))
                        .capitalizesCharacters().autocorrectionDisabled().monospaced()
                    categoryPicker(draft, assets: false)
                    quantityField(draft)
                case .skip:
                    EmptyView()
                }
                if let error = errors[d.id] {
                    Label(error, systemImage: "exclamationmark.triangle.fill").foregroundStyle(.red)
                }
                if d.manual {
                    Button("Remove line", systemImage: "trash", role: .destructive) {
                        drafts.removeAll { $0.id == d.id }
                        errors[d.id] = nil
                    }
                }
            }
        } header: {
            if d.manual {
                let number = (drafts.firstIndex { $0.id == d.id } ?? 0) + 1
                Text("Line \(number): \(d.action.isStock ? "stock" : d.action == .skip ? "skipped" : "asset")")
            } else {
                Text(d.line.description)
            }
        } footer: {
            if !d.manual { Text(lineFooter(d.line)) }
        }
    }

    private func addLine(_ kind: String) {
        nextManualId += 1
        drafts.append(Drafts.manual(id: nextManualId, kind: kind))
    }

    private func categoryPicker(_ draft: Binding<LineDraft>, assets: Bool) -> some View {
        Picker("Category", selection: draft.categoryId) {
            Text(assets ? "Choose…" : "None").tag(ConvexID?.none)
            ForEach(categories.filter { assets ? $0.kind != "stock" : $0.kind != "asset" }) { category in
                Text(category.name).tag(ConvexID?.some(category.id))
            }
        }
    }

    @ViewBuilder
    private func quantityField(_ draft: Binding<LineDraft>) -> some View {
        LabeledContent("Quantity") {
            TextField("Quantity", text: draft.quantity).labelsHidden().numberPadOnPhone().multilineTextAlignment(.trailing)
        }
        if draft.wrappedValue.line.unitPriceMinor != nil, result.currency != nil {
            Toggle("Set the item's unit cost from the invoice", isOn: draft.setUnitCost)
        }
    }

    private func lineFooter(_ line: InvoiceReadState.Line) -> String {
        var parts = ["Qty \(Int(line.quantity))"]
        if let price = money(line.unitPriceMinor) { parts.append("\(price) each") }
        if let part = line.partNumber { parts.append("Part \(part)") }
        if !line.serialNumbers.isEmpty { parts.append("\(line.serialNumbers.count) serial\(line.serialNumbers.count == 1 ? "" : "s")") }
        return parts.joined(separator: " · ")
    }

    private func money(_ minor: Double?) -> String? {
        guard let minor else { return nil }
        let value = minor / 100
        if let currency = result.currency { return value.formatted(.currency(code: currency)) }
        return value.formatted(.number.precision(.fractionLength(2)))
    }

    // MARK: Apply

    private func apply() async {
        var problems: [Int: String] = [:]
        for draft in open {
            if let problem = Drafts.problem(draft) { problems[draft.id] = problem }
        }
        if needsLocation, locationId == nil {
            runner.error = "Choose where the stock is received."
            return
        }
        errors = problems
        if !problems.isEmpty {
            runner.error = "Fix the highlighted lines first."
            return
        }
        runner.error = nil
        runner.busy = true
        defer { runner.busy = false }

        var completed = done
        var failed: [Int: String] = [:]
        var counts = (assets: 0, linked: 0, stockLines: 0)
        let currency = result.currency
        let api = store.convex

        for index in drafts.indices {
            let draft = drafts[index]
            let rowKey = draft.id
            if completed.contains("line:\(rowKey)") || draft.action == .skip { continue }
            do {
                switch draft.action {
                case .createAssets:
                    for (unitIndex, unit) in draft.units.enumerated() {
                        let key = "unit:\(rowKey):\(unitIndex)"
                        if completed.contains(key) { continue }
                        let serial = unit.serial.trimmingCharacters(in: .whitespaces)
                        let input = AssetInput(
                            assetTag: unit.tag.trimmingCharacters(in: .whitespaces),
                            categoryId: draft.categoryId ?? "",
                            name: draft.name.trimmingCharacters(in: .whitespaces),
                            make: draft.line.manufacturer,
                            model: draft.line.model,
                            condition: .new,
                            status: .inStock,
                            locationId: locationId,
                            purchaseDate: result.invoiceDate,
                            purchaseCostMinor: currency != nil ? draft.line.unitPriceMinor : nil,
                            purchaseCurrency: draft.line.unitPriceMinor != nil ? currency : nil,
                            vendor: result.vendor,
                            serials: serial.isEmpty ? [] : [AssetSerial(serialRaw: serial, isPrimary: true)],
                            customFields: []
                        )
                        let assetId = try await api.createAsset(input)
                        try await api.linkInvoice(invoice.id, assetId: assetId)
                        completed.insert(key)
                        counts.assets += 1
                    }
                case .linkAssets:
                    for asset in draft.linkAssets {
                        let key = "link:\(rowKey):\(asset.assetId)"
                        if completed.contains(key) { continue }
                        try await api.linkInvoice(invoice.id, assetId: asset.assetId)
                        completed.insert(key)
                        counts.linked += 1
                    }
                case .receiveExisting, .receiveNew:
                    let quantity = Int(draft.quantity) ?? 1
                    var stockItemId = draft.stockItem?.id ?? ""
                    let unitCost = draft.setUnitCost && currency != nil ? draft.line.unitPriceMinor : nil
                    if draft.action == .receiveNew {
                        let sku = Drafts.code(draft.sku)
                        let name = draft.name.trimmingCharacters(in: .whitespaces)
                        stockItemId = try await api.createStockItem(
                            sku: sku, name: name, categoryId: draft.categoryId,
                            unitCostMinor: unitCost, unitCurrency: unitCost != nil ? currency : nil
                        )
                        // A retry receives into the item just made instead of making it again.
                        drafts[index].action = .receiveExisting
                        drafts[index].stockItem = PickedStock(id: stockItemId, sku: sku, name: name)
                    } else if let unitCost, let currency {
                        // A location-scoped person cannot change item-wide costs; receiving still goes ahead.
                        try? await api.setStockUnitCost(stockItemId, unitCostMinor: unitCost, unitCurrency: currency)
                    }
                    var move = StockMoveInput(
                        stockItemId: stockItemId,
                        movementType: "receipt",
                        quantity: quantity,
                        idempotencyKey: "invoice-read:\(sessionKey):\(rowKey)"
                    )
                    move.toLocationId = locationId
                    move.reason = "Invoice \(result.invoiceNumber ?? invoice.invoiceNumber ?? "")".trimmingCharacters(in: .whitespaces)
                    move.invoiceId = invoice.id
                    try await api.moveStock(move)
                    try await api.linkInvoice(invoice.id, stockItemId: stockItemId)
                    counts.stockLines += 1
                case .skip:
                    break
                }
                completed.insert("line:\(rowKey)")
            } catch {
                failed[rowKey] = error.localizedDescription
            }
        }
        done = completed
        if !failed.isEmpty {
            errors = failed
            runner.error = "Some lines were not created. Fix them and press Create again; finished lines are not repeated."
            return
        }
        do {
            if fillDetails {
                let useTotal = invoice.amountMinor == nil && result.totalMinor != nil && currency != nil
                try? await api.setInvoiceDetails(
                    invoice.id,
                    amountMinor: useTotal ? result.totalMinor : invoice.amountMinor,
                    currency: useTotal ? currency : invoice.currency,
                    invoiceDate: invoice.invoiceDate ?? result.invoiceDate,
                    vendor: invoice.vendor ?? result.vendor
                )
            }
            if let extraction {
                try await api.markInvoiceReadApplied(extraction.id, assets: counts.assets, linked: counts.linked, stockLines: counts.stockLines)
            }
            finished()
            dismiss()
        } catch {
            runner.error = "Items were created, but the review could not be closed: \(error.localizedDescription)"
        }
    }
}

/// Search for an asset already in Nidus, by tag, serial, name or model.
struct AssetSearchPicker: View {
    @Environment(SessionStore.self) private var store
    var exclude: Set<ConvexID> = []
    var pick: (AssetSummary) -> Void
    @State private var search = ""
    @State private var assets: [AssetSummary] = []
    @State private var loaded = false
    @State private var selected: ConvexID?

    var body: some View {
        #if os(macOS)
        // A Mac list picks by selection: click a row (or use the arrow keys and Return).
        List(assets.filter { !exclude.contains($0.id) }, selection: $selected) { asset in
            row(asset).tag(asset.id)
        }
        .onChange(of: selected) { _, id in
            if let id, let asset = assets.first(where: { $0.id == id }) { pick(asset) }
        }
        .modifier(chrome)
        #else
        List(assets.filter { !exclude.contains($0.id) }) { asset in
            Button { pick(asset) } label: { row(asset) }.tint(.primary)
        }
        .modifier(chrome)
        #endif
    }

    private func row(_ asset: AssetSummary) -> some View {
        LabeledContent {
            Text(asset.assetTag).monospaced()
        } label: {
            Text(asset.name)
            Text([asset.categoryName, asset.locationName].compactMap { $0 }.joined(separator: " · "))
        }
    }

    private var chrome: AssetPickerChrome { AssetPickerChrome(search: $search, assets: $assets, loaded: $loaded) }
}

private struct AssetPickerChrome: ViewModifier {
    @Environment(SessionStore.self) private var store
    @Binding var search: String
    @Binding var assets: [AssetSummary]
    @Binding var loaded: Bool

    func body(content: Content) -> some View {
        content
        .overlay {
            if loaded, assets.isEmpty { ContentUnavailableView.search(text: search) }
        }
        .navigationTitle("Choose asset")
        .inlineTitleOnPhone()
        .alwaysSearchable(text: $search, prompt: "Tag, serial, name or model")
        .task(id: search) {
            try? await Task.sleep(for: .milliseconds(250))
            assets = (try? await store.convex.assets(query: search, status: nil, includeArchived: false, cursor: nil))?.page ?? []
            loaded = true
        }
    }
}
