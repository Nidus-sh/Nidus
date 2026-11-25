import AppKit
import SwiftUI
import UniformTypeIdentifiers

/// Category templates (web `/categories/templates`): built-in ones and the company's own.
/// Applying one creates a category with its fields, or adds the missing fields to the
/// category that already has that name. Nothing stays linked afterwards.
struct CategoryTemplatesView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @State private var applying: TemplateSource?
    @State private var editing: EditTarget?
    @State private var confirmDelete: CompanyTemplate?
    @State private var runner = ActionRunner()

    enum EditTarget: Identifiable {
        case new
        case existing(CompanyTemplate)
        var id: String { if case let .existing(t) = self { t.id } else { "new" } }
    }

    var body: some View {
        Loaded(load: { () async throws -> TemplateList in try await store.convex.query("categoryTemplates:list") }) { list, reload in
            List {
                Section {
                    Text("A template is a ready-made category: a name, what it holds and its custom fields. Applying one copies it into a real category; changing a template later never changes categories made from it.")
                        .foregroundStyle(.secondary)
                }
                Section("Your company's templates") {
                    if list.company.isEmpty {
                        Text(list.canEdit ? "None yet. Make one here, import a template file, or save a category as a template from its page." : "None yet.")
                            .foregroundStyle(.secondary)
                    }
                    ForEach(list.company) { template in
                        row(name: template.name, description: template.description, kind: template.kind, fields: template.fields) {
                            Button("Apply…") { applying = .company(template) }
                            Menu {
                                Button("Export File…") { export(template.draft) }
                                if list.canEdit {
                                    Button("Edit…") { editing = .existing(template) }
                                    Divider()
                                    Button("Delete…", role: .destructive) { confirmDelete = template }
                                }
                            } label: { Image(systemName: "ellipsis.circle") }
                                .menuStyle(.borderlessButton)
                                .menuIndicator(.hidden)
                                .fixedSize()
                        }
                    }
                }
                ForEach(groups(list.builtins), id: \.0) { group, templates in
                    Section(Self.groupLabels[group] ?? Fmt.title(group)) {
                        ForEach(templates) { template in
                            row(name: template.name, description: template.description, kind: template.kind, fields: template.fields) {
                                Button("Apply…") { applying = .builtin(template) }
                                Button { export(template.draft) } label: { Image(systemName: "square.and.arrow.down") }
                                    .buttonStyle(.borderless)
                                    .help("Export as a template file")
                            }
                        }
                    }
                }
            }
            .toolbar {
                if list.canEdit {
                    ToolbarItem { Button("Import File…", systemImage: "square.and.arrow.up") { importFile(reload) } }
                    ToolbarItem { Button("New Template", systemImage: "plus") { editing = .new }.keyboardShortcut("n", modifiers: .command) }
                }
            }
            .sheet(item: $applying) { source in
                ApplyTemplateSheet(source: source) { categoryId in navigator.open(.category(categoryId)) }
            }
            .sheet(item: $editing) { target in
                TemplateEditorSheet(existing: { if case let .existing(t) = target { t } else { nil } }()) { Task { await reload() } }
            }
            .confirmationDialog("Delete \(confirmDelete?.name ?? "this template")?", isPresented: Binding(get: { confirmDelete != nil }, set: { if !$0 { confirmDelete = nil } })) {
                Button("Delete Template", role: .destructive) {
                    guard let template = confirmDelete else { return }
                    runner.run {
                        try await store.convex.call("mutation", "categoryTemplates:archive", Args(values: ["templateId": AnyEncodable(template.id)]))
                        await reload()
                    }
                }
            } message: { Text("Categories already made from it stay as they are.") }
        }
        .navigationTitle("Category templates")
        .runnerAlerts(runner)
    }

    private func row(name: String, description: String?, kind: String, fields: [TemplateField], @ViewBuilder actions: () -> some View) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                HStack {
                    Text(name).fontWeight(.medium)
                    StatusBadge(text: CategoryKind(rawValue: kind)?.label ?? kind)
                }
                if let description, !description.isEmpty { Text(description).foregroundStyle(.secondary) }
                if !fields.isEmpty {
                    Text(fields.map(\.label).joined(separator: " · ")).font(.caption).foregroundStyle(.secondary).lineLimit(2)
                }
            }
            Spacer()
            actions()
        }
        .padding(.vertical, 4)
    }

    private func groups(_ builtins: [BuiltinTemplate]) -> [(String, [BuiltinTemplate])] {
        let order = ["network", "printing", "end_user", "rooms", "stock"]
        let grouped = Dictionary(grouping: builtins, by: \.group)
        return grouped.keys.sorted { (order.firstIndex(of: $0) ?? 99) < (order.firstIndex(of: $1) ?? 99) }.map { ($0, grouped[$0]!) }
    }

    static let groupLabels = [
        "network": "Network and infrastructure",
        "printing": "Printing",
        "end_user": "End user",
        "rooms": "Meeting rooms and facilities",
        "stock": "Stock",
    ]

    private func export(_ draft: TemplateDraft) {
        guard let data = try? draft.fileData() else { return }
        let slug = draft.name.lowercased().replacing(/[^a-z0-9]+/, with: "-").trimmingCharacters(in: CharacterSet(charactersIn: "-"))
        MacFiles.save(data, suggestedName: "\(slug.isEmpty ? "template" : slug).nidus-template.json")
    }

    private func importFile(_ reload: @escaping () async -> Void) {
        guard let url = MacFiles.pick([.json]) else { return }
        runner.run {
            let data = try Data(contentsOf: url)
            guard data.count <= 100_000, let json = String(data: data, encoding: .utf8) else {
                throw NidusError(message: "That file is too large for a template.")
            }
            try await store.convex.call("mutation", "categoryTemplates:importFile", Args(values: ["json": AnyEncodable(json)]))
            runner.notice = "Template imported."
            await reload()
        }
    }
}

// MARK: - Models

nonisolated struct TemplateField: Codable, Hashable {
    var key: String
    var label: String
    var fieldType: FieldType
    var required: Bool?
    var allowedValues: [String]?
}

nonisolated struct TemplateDraft: Encodable {
    var name: String
    var description: String?
    var kind: String
    var depreciationMonths: Int?
    var fields: [TemplateField]

    /// The file the web downloads and imports (`templateFileJson`).
    func fileData() throws -> Data {
        struct File: Encodable {
            let format = "nidus.category-template.v1"
            let name: String
            let description: String?
            let kind: String
            let depreciationMonths: Int?
            let fields: [TemplateField]
            enum CodingKeys: String, CodingKey { case format, name, description, kind, depreciationMonths, fields }
            func encode(to encoder: Encoder) throws {
                var c = encoder.container(keyedBy: CodingKeys.self)
                try c.encode(format, forKey: .format)
                try c.encode(name, forKey: .name)
                try c.encode(description, forKey: .description)
                try c.encode(kind, forKey: .kind)
                try c.encode(depreciationMonths, forKey: .depreciationMonths)
                try c.encode(fields, forKey: .fields)
            }
        }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .withoutEscapingSlashes]
        return try encoder.encode(File(name: name, description: description, kind: kind, depreciationMonths: depreciationMonths, fields: fields))
    }
}

nonisolated struct BuiltinTemplate: Decodable, Identifiable, Hashable {
    let key: String
    let name: String
    let description: String
    let group: String
    let kind: String
    let depreciationMonths: Int?
    let fields: [TemplateField]
    var id: String { key }
    var draft: TemplateDraft { TemplateDraft(name: name, description: description, kind: kind, depreciationMonths: depreciationMonths, fields: fields) }
}

nonisolated struct CompanyTemplate: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let name: String
    let description: String?
    let kind: String
    let depreciationMonths: Int?
    let fields: [TemplateField]
    var draft: TemplateDraft { TemplateDraft(name: name, description: description, kind: kind, depreciationMonths: depreciationMonths, fields: fields) }
}

nonisolated struct TemplateList: Decodable {
    let builtins: [BuiltinTemplate]
    let company: [CompanyTemplate]
    let canEdit: Bool
}

enum TemplateSource: Identifiable {
    case builtin(BuiltinTemplate)
    case company(CompanyTemplate)
    var id: String {
        switch self {
        case let .builtin(t): "builtin:\(t.key)"
        case let .company(t): t.id
        }
    }
    var name: String {
        switch self {
        case let .builtin(t): t.name
        case let .company(t): t.name
        }
    }
    var fieldCount: Int {
        switch self {
        case let .builtin(t): t.fields.count
        case let .company(t): t.fields.count
        }
    }
    /// `builtinKey` or `templateId` for the server.
    func addTo(_ args: inout Args) {
        switch self {
        case let .builtin(t): args["builtinKey"] = t.key
        case let .company(t): args["templateId"] = t.id
        }
    }
}

// MARK: - Apply

private struct ApplyTemplateSheet: View {
    @Environment(SessionStore.self) private var store
    let source: TemplateSource
    let applied: (ConvexID) -> Void
    @State private var name = ""
    @State private var plan: Plan?
    @State private var runner = ActionRunner()

    struct Plan: Decodable {
        struct Existing: Decodable { let id: ConvexID; let name: String; let kind: String }
        let existing: Existing?
        let missingFields: [String]
    }

    var body: some View {
        FormSheet(title: "Apply \(source.name)", action: actionTitle, disabled: name.trimmed.count < 2 || plan == nil || (plan?.existing != nil && plan?.missingFields.isEmpty == true), runner: runner, submit: {
            struct Result: Decodable { let categoryId: ConvexID; let created: Bool; let fieldsAdded: Double }
            var args = Args()
            source.addTo(&args)
            if let existing = plan?.existing {
                args["mergeIntoCategoryId"] = existing.id
            } else {
                args["name"] = name.trimmed
            }
            let result: Result = try await store.convex.mutation("categoryTemplates:apply", args)
            applied(result.categoryId)
        }) {
            Section {
                TextField("Category name", text: $name)
            } footer: {
                Group {
                    if let plan {
                        if let existing = plan.existing {
                            if plan.missingFields.isEmpty {
                                Text("\(existing.name) already has every field in this template.")
                            } else {
                                Text("A category named \(existing.name) exists. This adds the \(plan.missingFields.count) field\(plan.missingFields.count == 1 ? "" : "s") it doesn't have yet.")
                            }
                        } else {
                            Text("Creates the category with \(source.fieldCount) field\(source.fieldCount == 1 ? "" : "s"). Nothing stays linked to the template.")
                        }
                    }
                }
                .font(.caption).foregroundStyle(.secondary)
            }
        }
        .onAppear { if name.isEmpty { name = source.name } }
        .task(id: name) {
            try? await Task.sleep(for: .milliseconds(250))
            var args = Args()
            source.addTo(&args)
            args["name"] = name.trimmed.blankAsNil
            plan = try? await store.convex.query("categoryTemplates:applyPlan", args)
        }
    }

    private var actionTitle: String {
        guard let plan else { return "Apply" }
        return plan.existing == nil ? "Create Category" : "Add Fields"
    }
}

// MARK: - Editor

private struct TemplateEditorSheet: View {
    @Environment(SessionStore.self) private var store
    let existing: CompanyTemplate?
    let saved: () -> Void
    @State private var name = ""
    @State private var description = ""
    @State private var kind: CategoryKind = .asset
    @State private var hasLife = false
    @State private var months = 36
    @State private var fields: [Row] = []
    @State private var runner = ActionRunner()

    struct Row: Identifiable {
        let id = UUID()
        var label = ""
        var key = ""
        var keyTouched = false
        var type: FieldType = .text
        var required = false
        var values = ""
    }

    var body: some View {
        FormSheet(title: existing == nil ? "New Template" : "Edit \(existing!.name)", disabled: name.trimmed.count < 2, width: 680, runner: runner, submit: submit) {
            Section {
                TextField("Name", text: $name, prompt: Text("e.g. Conference room display"))
                Picker("Used for", selection: $kind) { ForEach(CategoryKind.allCases) { Text($0.label).tag($0) } }
                TextField("Description", text: $description, axis: .vertical).lineLimit(1...4)
                LabeledContent("Depreciation") {
                    HStack {
                        if hasLife {
                            Stepper(value: $months, in: 1...240) { Text("\(months) months").monospacedDigit() }
                            Button("Clear") { hasLife = false }
                        } else {
                            Text("Company default").foregroundStyle(.secondary)
                            Button("Set…") { hasLife = true }
                        }
                    }
                }
                .disabled(kind != .asset)
            } footer: {
                Text("A depreciation life is applied only by people who can change Finance settings.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            if kind == .stock {
                Section("Fields") { Text("Stock categories have no custom fields.").foregroundStyle(.secondary) }
            } else {
                Section {
                    ForEach($fields) { $row in
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                TextField("Label", text: $row.label, prompt: Text("Label"))
                                    .labelsHidden()
                                    .onChange(of: row.label) { _, label in if !row.keyTouched { row.key = Self.key(from: label) } }
                                Picker("Type", selection: $row.type) { ForEach(FieldType.allCases) { Text($0.label).tag($0) } }
                                    .labelsHidden()
                                    .frame(width: 110)
                                Toggle("Required", isOn: $row.required).toggleStyle(.checkbox)
                                Button { fields.removeAll { $0.id == row.id } } label: { Image(systemName: "minus.circle") }
                                    .buttonStyle(.borderless)
                                    .help("Remove this field")
                            }
                            HStack {
                                TextField("Key", text: Binding(get: { row.key }, set: { row.key = $0; row.keyTouched = true }), prompt: Text("key"))
                                    .labelsHidden()
                                    .font(.caption.monospaced())
                                    .frame(width: 180)
                                if row.type == .select {
                                    TextField("Choices", text: $row.values, prompt: Text("Choices, comma-separated"))
                                        .labelsHidden()
                                }
                            }
                        }
                        .padding(.vertical, 2)
                    }
                    if fields.count < 30 {
                        Button("Add Field", systemImage: "plus") { fields.append(Row()) }
                    }
                } header: {
                    Text("Fields")
                } footer: {
                    Text("Keys come from the label; they start with a letter and use lowercase letters, numbers and underscores.")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
        }
        .onAppear(perform: fill)
    }

    static func key(from label: String) -> String {
        var key = label.lowercased().replacing(/[^a-z0-9]+/, with: "_")
        key = key.trimmingCharacters(in: CharacterSet(charactersIn: "_"))
        while let first = key.first, !first.isLetter { key.removeFirst() }
        return String(key.prefix(40)).isEmpty ? "field" : String(key.prefix(40))
    }

    private func fill() {
        guard let t = existing else { return }
        name = t.name
        description = t.description ?? ""
        kind = CategoryKind(rawValue: t.kind) ?? .asset
        if let life = t.depreciationMonths { hasLife = true; months = life }
        fields = t.fields.map {
            Row(label: $0.label, key: $0.key, keyTouched: true, type: $0.fieldType, required: $0.required ?? false, values: ($0.allowedValues ?? []).joined(separator: ", "))
        }
    }

    private func submit() async throws {
        let list: [TemplateField] = kind == .stock ? [] : try fields.map { row in
            let label = row.label.trimmed
            if label.isEmpty { throw NidusError(message: "Every field needs a label.") }
            let values = row.values.split(separator: ",").map { String($0).trimmed }.filter { !$0.isEmpty }
            if row.type == .select && values.isEmpty { throw NidusError(message: "\(label) needs at least one choice.") }
            return TemplateField(key: row.key.trimmed, label: label, fieldType: row.type, required: row.required, allowedValues: row.type == .select ? values : nil)
        }
        var args = Args()
        if let existing { args["templateId"] = existing.id }
        args["name"] = name.trimmed
        args.values["description"] = AnyEncodable(description.blankAsNil)
        args["kind"] = kind.rawValue
        args.values["depreciationMonths"] = AnyEncodable(hasLife && kind == .asset ? Optional(months) : nil)
        args["fields"] = list
        try await store.convex.call("mutation", existing == nil ? "categoryTemplates:create" : "categoryTemplates:update", args)
        saved()
    }
}

// MARK: - Save a category as a template

struct SaveCategoryAsTemplateSheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    let category: CategoryDetail
    @State private var name = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Save as Template", disabled: name.trimmed.count < 2, runner: runner, submit: {
            try await store.convex.call("mutation", "categoryTemplates:saveFromCategory", Args(values: ["categoryId": AnyEncodable(category.id), "name": AnyEncodable(name.trimmed)]))
            MacAlert.later("Template saved", "\(name.trimmed) is under Categories → Templates. Apply it to make a category with the same fields.")
        }) {
            Section {
                TextField("Template name", text: $name)
            } footer: {
                Text("Copies what \(category.name) holds and its \(category.fields.filter { !$0.isArchived }.count) active fields. Later changes to either one don't affect the other.")
                    .font(.caption).foregroundStyle(.secondary)
            }
        }
        .onAppear { name = category.name }
    }
}
