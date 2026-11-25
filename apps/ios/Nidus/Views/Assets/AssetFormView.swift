import UniformTypeIdentifiers
import SwiftUI

/// Create or edit an asset, including its category fields. Free-form custom
/// fields are kept as they are on edit (`extraFields` is omitted).
struct AssetFormView: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let existing: AssetDetail?
    var saved: (ConvexID) -> Void

    @State private var tag = ""
    @State private var name = ""
    @State private var categoryId: ConvexID?
    @State private var status: AssetStatus = .inStock
    @State private var condition: AssetCondition = .good
    @State private var locationId: ConvexID?
    @State private var make = ""
    @State private var model = ""
    @State private var serial = ""
    @State private var vendor = ""
    @State private var cost = ""
    @State private var currency = ""
    @State private var costCenter = ""
    @State private var ownership: AssetOwnership = .owned
    @State private var hasPurchaseDate = false
    @State private var purchaseDate = Date()
    @State private var hasWarranty = false
    @State private var warranty = Date()
    @State private var notes = ""

    @State private var categories: [Category] = []
    @State private var fields: [CategoryField] = []
    /// Category field values as plain text: strings, numbers, YYYY-MM-DD, or "true"/"false".
    @State private var fieldValues: [String: String] = [:]
    /// The category the field values belong to, so switching category starts them fresh.
    @State private var valuesCategory: ConvexID?
    @State private var invoiceFile: PickedFile?
    @State private var invoiceNumber = ""
    @State private var pickingInvoice = false
    @State private var invoiceProblem: String?
    @State private var createdId: ConvexID?
    @State private var extras: [ExtraRow] = []
    @State private var locations: [Location] = []
    @State private var busy = false
    @State private var error: String?
    @State private var scanningField: ScanField?

    enum ScanField: Identifiable { case tag, serial; var id: Self { self } }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack {
                        TextField("Asset tag", text: $tag)
                            .textInputAutocapitalization(.characters)
                            .autocorrectionDisabled()
                            .monospaced()
                        Button("Scan tag", systemImage: "barcode.viewfinder") { scanningField = .tag }
                            .labelStyle(.iconOnly)
                    }
                    TextField("Name", text: $name, prompt: Text("e.g. Priya's MacBook Pro"))
                    Picker("Category", selection: $categoryId) {
                        Text("Choose…").tag(ConvexID?.none)
                        // Archived categories are hidden, except the one already chosen.
                        ForEach(categories.filter { ($0.holdsAssets && !$0.isArchived) || $0.id == categoryId }) { category in
                            Text(category.name).tag(ConvexID?.some(category.id))
                        }
                    }
                } header: {
                    Text("Identity")
                } footer: {
                    if !missing.isEmpty {
                        Text("Add \(ListFormatter.localizedString(byJoining: missing)) to save.")
                    } else if let existing, tag.trimmingCharacters(in: .whitespaces) != existing.assetTag {
                        Text("Labels printed with \(existing.assetTag) will still scan.")
                    }
                }

                if !fields.isEmpty {
                    Section("\(categories.first { $0.id == categoryId }?.name ?? "Category") fields") {
                        ForEach(fields) { field in
                            CategoryFieldInput(field: field, value: Binding(
                                get: { fieldValues[field.key] ?? "" },
                                set: { fieldValues[field.key] = $0 }
                            ))
                        }
                    }
                }

                Section {
                    Picker("Status", selection: $status) {
                        ForEach(statusChoices) { Text($0.label).tag($0) }
                    }
                    .disabled(held)
                    Picker("Condition", selection: $condition) {
                        ForEach(AssetCondition.allCases) { Text($0.label).tag($0) }
                    }
                    LocationPicker(title: "Location", locations: locations, selection: $locationId)
                        .disabled(held)
                } header: {
                    Text("State")
                } footer: {
                    if held { Text("Return the asset to change its status, or move it with a transfer.") }
                }

                Section("Hardware") {
                    TextField("Make", text: $make)
                    TextField("Model", text: $model)
                    HStack {
                        TextField("Serial number", text: $serial)
                            .textInputAutocapitalization(.characters)
                            .autocorrectionDisabled()
                            .monospaced()
                        Button("Scan serial", systemImage: "barcode.viewfinder") { scanningField = .serial }
                            .labelStyle(.iconOnly)
                    }
                }

                Section {
                    Picker("Ownership", selection: $ownership) {
                        ForEach(AssetOwnership.allCases) { Text($0.label).tag($0) }
                    }
                    TextField("Vendor", text: $vendor)
                    LabeledContent(ownership.costLabel) {
                        HStack {
                            TextField(ownership.costLabel, text: $cost, prompt: Text("1299.00"))
                                .keyboardType(.decimalPad)
                                .multilineTextAlignment(.trailing)
                            TextField("Currency", text: $currency, prompt: Text(defaultCurrency))
                                .textInputAutocapitalization(.characters)
                                .autocorrectionDisabled()
                                .frame(width: 56)
                                .onChange(of: currency) { _, value in
                                    let code = String(value.uppercased().filter(\.isLetter).prefix(3))
                                    if code != value { currency = code }
                                }
                        }
                    }
                    TextField("Cost center", text: $costCenter, prompt: Text(costCenterPrompt))
                    DateRow(title: "Purchase date", isOn: $hasPurchaseDate, date: $purchaseDate)
                    DateRow(title: "Warranty ends", isOn: $hasWarranty, date: $warranty)
                } header: {
                    Text("Ownership and purchase")
                } footer: {
                    Text(ownership == .owned
                         ? "Cost and currency are saved together. Leave the cost blank if you don't have it yet."
                         : "Not depreciated. Keep the lease terms on a lease contract on the web.")
                }

                ExtraFieldsEditor(rows: $extras)

                if existing == nil, store.has("invoices") {
                    Section {
                        if let invoiceFile {
                            LabeledContent("Invoice file") {
                                HStack {
                                    Text(invoiceFile.name).lineLimit(1).truncationMode(.middle)
                                    Button("Remove", systemImage: "xmark.circle.fill") { self.invoiceFile = nil }
                                        .labelStyle(.iconOnly).foregroundStyle(.secondary).buttonStyle(.borderless)
                                }
                            }
                        }
                        Button(invoiceFile == nil ? "Attach invoice…" : "Choose another file…", systemImage: "doc.badge.plus") { pickingInvoice = true }
                        LabeledContent("Invoice number") {
                            TextField("Invoice number", text: $invoiceNumber, prompt: Text("INV-1042"))
                                .autocorrectionDisabled()
                                .multilineTextAlignment(.trailing)
                        }
                    } header: {
                        Text("Invoice")
                    } footer: {
                        Text("Optional. PDF, JPEG, PNG or WebP, up to 25 MB. The same file or number is stored once.")
                    }
                }

                Section("Notes") {
                    TextField("Notes", text: $notes, prompt: Text("Anything worth knowing about this asset"), axis: .vertical)
                        .lineLimit(3...8)
                }

                ErrorSection(message: error)
            }
            .disabled(busy)
            .navigationTitle(existing == nil ? "New asset" : "Edit asset")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save", role: .confirm) { Task { await save() } }
                        .disabled(tag.nilIfBlank == nil || name.nilIfBlank == nil || categoryId == nil || busy)
                }
            }
            .task { await load() }
            .task(id: categoryId) { await loadFields() }
            .fileImporter(isPresented: $pickingInvoice, allowedContentTypes: [.pdf, .jpeg, .png, .webP]) { result in
                guard case let .success(url) = result else { return }
                let access = url.startAccessingSecurityScopedResource()
                defer { if access { url.stopAccessingSecurityScopedResource() } }
                do {
                    let data = try Data(contentsOf: url)
                    guard data.count <= 25 * 1024 * 1024 else { error = "The invoice file is over 25 MB."; return }
                    invoiceFile = PickedFile(name: url.lastPathComponent, data: data, type: UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/pdf")
                } catch {
                    self.error = error.localizedDescription
                }
            }
            .fullScreenCover(item: $scanningField) { field in
                CodeCaptureView(title: field == .tag ? "Scan asset tag" : "Scan serial") { code in
                    switch field {
                    case .tag: tag = code
                    case .serial: serial = code
                    }
                    scanningField = nil
                }
            }
            .alert("The asset was created, but the invoice wasn't saved", isPresented: Binding(get: { invoiceProblem != nil }, set: { if !$0 { invoiceProblem = nil } })) {
                Button("OK") {
                    if let createdId { saved(createdId) }
                    dismiss()
                }
            } message: { Text(invoiceProblem ?? "") }
            .avoidsDuoKeyboard()
        }
    }

    private var statusChoices: [AssetStatus] {
        held || status == .assigned ? AssetStatus.allCases : AssetStatus.editable
    }

    /// Assigned, or held by someone: status and location follow custody.
    private var held: Bool {
        guard let a = existing else { return false }
        return a.status == .assigned || a.assigneeId != nil || a.assigneePersonId != nil || a.assigneeLocationId != nil
    }

    private var missing: [String] {
        var list: [String] = []
        if tag.nilIfBlank == nil { list.append("an asset tag") }
        if name.nilIfBlank == nil { list.append("a name") }
        if categoryId == nil { list.append("a category") }
        return list
    }

    private var defaultCurrency: String { existing?.purchaseCurrency ?? Locale.current.currency?.identifier ?? "USD" }

    private var costCenterPrompt: String {
        if let a = existing, (a.costCenter ?? "").isEmpty, let charged = a.chargedCostCenter, !charged.isEmpty { return "Holder's: \(charged)" }
        return "Holder's cost center"
    }

    private func load() async {
        if let existing, tag.isEmpty {
            tag = existing.assetTag
            name = existing.name
            categoryId = existing.categoryId
            valuesCategory = existing.categoryId
            status = existing.status
            condition = existing.condition
            locationId = existing.locationId
            make = existing.make ?? ""
            model = existing.model ?? ""
            serial = existing.primarySerial ?? ""
            vendor = existing.vendor ?? ""
            ownership = existing.ownershipOrOwned
            if let minor = existing.purchaseCostMinor { cost = String(format: "%.2f", minor / 100) }
            currency = existing.purchaseCurrency ?? ""
            costCenter = existing.costCenter ?? ""
            if let date = existing.purchaseDate { hasPurchaseDate = true; purchaseDate = date.localDayFromUTC }
            if let date = existing.warrantyExpiresAt { hasWarranty = true; warranty = date.localDayFromUTC }
            notes = existing.notes ?? ""
            extras = existing.extraFields.map { ExtraRow(label: $0.label, value: $0.value) }
            for value in existing.customFields {
                fieldValues[value.key] = CategoryFieldInput.plain(value.valueJson)
            }
        }
        async let cats = try? store.convex.categories()
        async let locs = try? store.convex.locations()
        categories = await cats ?? []
        locations = await locs ?? []
        if categoryId == nil, let only = categories.filter(\.holdsAssets).first, categories.filter(\.holdsAssets).count == 1 {
            categoryId = only.id
        }
    }

    private func loadFields() async {
        // A different category has different fields: don't carry the old values over.
        if categoryId != valuesCategory {
            fieldValues = [:]
            valuesCategory = categoryId
        }
        guard let categoryId else { fields = []; return }
        let detail = try? await store.convex.category(categoryId)
        fields = detail?.fields.filter { !$0.isArchived } ?? []
        for field in fields where fieldValues[field.key] == nil {
            if let json = field.defaultJson { fieldValues[field.key] = CategoryFieldInput.plain(json) }
        }
    }

    private func customFieldValues() throws -> [CustomFieldValue] {
        var out: [CustomFieldValue] = []
        for field in fields {
            let raw = (fieldValues[field.key] ?? "").trimmingCharacters(in: .whitespaces)
            if raw.isEmpty {
                if field.required { throw NidusError(message: "\(field.label) is required.") }
                continue
            }
            let json: String
            switch field.fieldType {
            case .text, .select, .date:
                json = String(data: try JSONEncoder().encode(raw), encoding: .utf8) ?? "\"\""
            case .number:
                guard let number = Double(raw) else { throw NidusError(message: "\(field.label) must be a number.") }
                json = number.rounded() == number && abs(number) < 1e15 ? String(Int(number)) : String(number)
            case .boolean:
                json = raw == "true" ? "true" : "false"
            }
            out.append(CustomFieldValue(key: field.key, valueJson: json))
        }
        return out
    }

    private func save() async {
        guard let categoryId else { return }
        error = nil
        let custom: [CustomFieldValue]
        do {
            // Fields loaded for the chosen category; if they did not load, keep what the asset had.
            custom = fields.isEmpty ? (existing?.categoryId == categoryId ? existing?.customFields ?? [] : []) : try customFieldValues()
        } catch {
            self.error = error.localizedDescription
            return
        }
        var costMinor: Double?
        if let text = cost.nilIfBlank {
            guard let value = Decimal(string: text, locale: .current) ?? Decimal(string: text) else {
                error = "Enter the cost as a number."
                return
            }
            costMinor = NSDecimalNumber(decimal: value * 100).doubleValue.rounded()
            if costMinor! < 0 { error = "The cost can't be negative."; return }
        }
        let code = currency.nilIfBlank?.uppercased() ?? defaultCurrency
        if costMinor != nil, code.count != 3 { error = "Currency must be a 3-letter code, like USD."; return }
        if existing == nil, invoiceNumber.nilIfBlank != nil, invoiceFile == nil {
            error = "Choose the invoice file, or clear the invoice number."
            return
        }
        var serials = existing?.serials.filter { !$0.isPrimary } ?? []
        if let primary = serial.nilIfBlank {
            serials.insert(AssetSerial(serialRaw: primary, isPrimary: true), at: 0)
        } else if let first = serials.first {
            serials[0] = AssetSerial(serialRaw: first.serialRaw, isPrimary: true)
        }
        let input = AssetInput(
            assetId: existing?.id,
            assetTag: tag.trimmingCharacters(in: .whitespaces),
            categoryId: categoryId,
            name: name.trimmingCharacters(in: .whitespaces),
            make: make.nilIfBlank,
            model: model.nilIfBlank,
            condition: condition,
            status: held ? (existing?.status ?? status) : status,
            locationId: held ? existing?.locationId : locationId,
            purchaseDate: hasPurchaseDate ? purchaseDate.utcMidnightMillis : nil,
            purchaseCostMinor: costMinor,
            purchaseCurrency: costMinor == nil ? nil : code,
            vendor: vendor.nilIfBlank,
            warrantyExpiresAt: hasWarranty ? warranty.utcMidnightMillis : nil,
            // Sent only when it changed (or is not owned on create), so an older server never sees it unasked.
            ownership: ownership == (existing?.ownershipOrOwned ?? .owned) ? nil : ownership,
            notes: notes.nilIfBlank,
            serials: serials,
            customFields: custom,
            extraFields: extras.compactMap { row in
                guard let label = row.label.nilIfBlank else { return nil }
                return ExtraField(label: label, value: row.value.trimmingCharacters(in: .whitespaces))
            },
            costCenter: existing == nil
                ? costCenter.nilIfBlank.map { Nullable($0) }
                : Nullable(costCenter.nilIfBlank)
        )
        busy = true
        defer { busy = false }
        do {
            if let existing {
                try await store.convex.updateAsset(input)
                saved(existing.id)
            } else {
                let id = try await store.convex.createAsset(input)
                if let invoiceFile {
                    do {
                        try await store.convex.uploadInvoice(invoiceFile.data, fileName: invoiceFile.name, contentType: invoiceFile.type, number: invoiceNumber.nilIfBlank, assetId: id, stockItemId: nil)
                    } catch {
                        // The asset exists: say so, then close, so it can't be created twice.
                        createdId = id
                        invoiceProblem = "\(error.localizedDescription) Link the invoice from the asset page."
                        return
                    }
                }
                saved(id)
            }
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// Location picker showing the tree by indentation.
/// One typed category field (text, number, date, select, yes/no).
/// A file chosen in the form, read into memory.
struct PickedFile: Equatable {
    let name: String
    let data: Data
    let type: String
}

/// A day that may be left blank: "Set date" adds it, the minus clears it.
struct DateRow: View {
    let title: String
    @Binding var isOn: Bool
    @Binding var date: Date

    var body: some View {
        if isOn {
            HStack {
                DatePicker(title, selection: $date, displayedComponents: .date)
                Button("Clear \(title.lowercased())", systemImage: "minus.circle.fill") { withAnimation { isOn = false } }
                    .labelStyle(.iconOnly)
                    .foregroundStyle(.secondary)
                    .buttonStyle(.borderless)
            }
        } else {
            LabeledContent(title) {
                Button("Set date") { withAnimation { isOn = true } }
                    .buttonStyle(.borderless)
            }
        }
    }
}

struct CategoryFieldInput: View {
    let field: CategoryField
    @Binding var value: String

    var body: some View {
        switch field.fieldType {
        case .text:
            TextField(label, text: $value)
        case .number:
            TextField(label, text: $value).keyboardType(.decimalPad)
        case .select:
            Picker(label, selection: $value) {
                Text("None").tag("")
                ForEach(field.allowedValues, id: \.self) { Text($0).tag($0) }
            }
        case .boolean:
            Toggle(label, isOn: Binding(get: { value == "true" }, set: { value = $0 ? "true" : "false" }))
        case .date:
            DateRow(
                title: label,
                isOn: Binding(get: { !value.isEmpty }, set: { value = $0 ? Self.dayFormatter.string(from: .now) : "" }),
                date: Binding(get: { Self.dayFormatter.date(from: value) ?? .now }, set: { value = Self.dayFormatter.string(from: $0) })
            )
        }
    }

    private var label: String { field.label + (field.required ? " *" : "") }

    static let dayFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .iso8601)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter
    }()

    /// A stored valueJson as plain text for editing.
    static func plain(_ json: String) -> String {
        guard let data = json.data(using: .utf8),
              let value = try? JSONSerialization.jsonObject(with: data, options: .fragmentsAllowed)
        else { return "" }
        if let string = value as? String { return string }
        if let number = value as? NSNumber {
            if CFGetTypeID(number) == CFBooleanGetTypeID() { return number.boolValue ? "true" : "false" }
            return number.stringValue
        }
        return ""
    }
}

struct ExtraRow: Identifiable, Hashable {
    let id = UUID()
    var label: String
    var value: String
}

/// Free-form label and value pairs on one record (up to 20).
struct ExtraFieldsEditor: View {
    @Binding var rows: [ExtraRow]

    var body: some View {
        Section {
            ForEach($rows) { $row in
                VStack(spacing: 6) {
                    TextField("Name", text: $row.label).font(.subheadline.weight(.medium))
                    TextField("Value", text: $row.value)
                }
            }
            .onDelete { rows.remove(atOffsets: $0) }
            if rows.count < 20 {
                Button("Add custom field", systemImage: "plus") { rows.append(ExtraRow(label: "", value: "")) }
            }
        } header: {
            Text("Custom fields")
        } footer: {
            Text("Anything else worth noting on this record. Searchable. Swipe to remove.")
        }
    }
}
