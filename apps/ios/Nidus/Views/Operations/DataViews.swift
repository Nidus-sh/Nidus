import SwiftUI
import UniformTypeIdentifiers

// MARK: - Reports

struct ReportsView: View {
    @Environment(SessionStore.self) private var store
    @State private var family: ReportFamily = .assets
    @State private var filters = ReportFilters()
    @State private var result: ReportResult?
    @State private var saved: [SavedReport] = []
    @State private var locations: [Location] = []
    @State private var runner = FormRunner()
    @State private var shareURL: URL?
    @State private var naming = false
    @State private var saveName = ""

    var body: some View {
        List {
            Section {
                Picker("Report", selection: $family) { ForEach(ReportFamily.allCases) { Text($0.label).tag($0) } }
                Toggle("Include archived", isOn: Binding(get: { filters.includeArchived ?? false }, set: { filters.includeArchived = $0 ? true : nil }))
                if family == .assets || family == .financial {
                    Picker("Status", selection: $filters.assetStatus) {
                        Text("Any").tag(AssetStatus?.none)
                        ForEach(AssetStatus.allCases) { Text($0.label).tag(AssetStatus?.some($0)) }
                    }
                    Picker("Warranty ends within", selection: $filters.warrantyWithinDays) {
                        Text("Any time").tag(Int?.none)
                        ForEach([30, 60, 90, 180, 365], id: \.self) { Text("\($0) days").tag(Int?.some($0)) }
                    }
                    LocationPicker(title: "Location", locations: locations, selection: $filters.locationId, noneLabel: "All")
                }
            }

            if !saved.isEmpty {
                Section("Saved") {
                    ForEach(saved) { item in
                        Button {
                            family = item.family
                            filters = item.filters
                        } label: {
                            LabeledContent(item.name, value: item.family.label)
                        }
                        .tint(.primary)
                        .swipeActions {
                            Button("Delete", role: .destructive) {
                                Task { await runner.run { try await store.convex.removeSavedReport(item.id) }; await loadSaved() }
                            }
                        }
                    }
                }
            }

            ErrorSection(message: runner.error)

            if let result {
                Section {
                    ForEach(result.summary, id: \.self) { Text($0).font(.subheadline) }
                    if result.capped { Text("Showing the first 50 rows. Export for all of them.").font(.caption).foregroundStyle(.secondary) }
                }
                Section(result.title) {
                    if result.rows.isEmpty { Text("No rows").foregroundStyle(.secondary) }
                    ForEach(Array(result.rows.enumerated()), id: \.offset) { _, row in
                        VStack(alignment: .leading, spacing: 3) {
                            Text(row.first ?? "").font(.body.weight(.medium)).monospaced()
                            ForEach(Array(zip(result.headers, row).dropFirst().enumerated()), id: \.offset) { _, pair in
                                if !pair.1.isEmpty {
                                    LabeledContent(pair.0, value: pair.1).font(.caption)
                                }
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle("Reports")
        .task {
            locations = (try? await store.convex.locations()) ?? []
            await loadSaved()
        }
        .task(id: QueryKey(family: family, filters: filters)) {
            await runner.run { result = try await store.convex.runReport(family, filters) }
        }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Export", systemImage: "square.and.arrow.up") {
                    Button("Excel") { Task { await export(pdf: false) } }
                    Button("PDF") { Task { await export(pdf: true) } }
                    Divider()
                    Button("Save filters…", systemImage: "bookmark") { saveName = family.label; naming = true }
                }
            }
        }
        .alert("Save filters", isPresented: $naming) {
            TextField("Name", text: $saveName)
            Button("Save") {
                Task {
                    await runner.run { try await store.convex.saveReport(id: nil, name: saveName, family: family, filters: filters) }
                    await loadSaved()
                }
            }
            Button("Cancel", role: .cancel) {}
        }
        .sheet(item: $shareURL) { url in ShareSheet(items: [url]) }
    }

    private struct QueryKey: Equatable { let family: ReportFamily; let filters: ReportFilters }

    private func loadSaved() async { saved = (try? await store.convex.savedReports()) ?? [] }

    private func export(pdf: Bool) async {
        await runner.run {
            let doc = try await store.convex.exportReport(family, filters, pdf: pdf)
            let url = FileManager.default.temporaryDirectory.appending(path: doc.filename)
            try Data(doc.body.utf8).write(to: url)
            shareURL = url
        }
    }
}

extension URL: @retroactive Identifiable {
    public var id: String { absoluteString }
}

struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

// MARK: - Exports

struct ExportsView: View {
    @Environment(SessionStore.self) private var store
    @State private var jobs: [ExportJob] = []
    @State private var kind = "assets"
    @State private var includeArchived = false
    @State private var status: AssetStatus?
    @State private var runner = FormRunner()

    private static let kinds: [(String, String, [String])] = [
        ("assets", "Assets", ["assets.read"]),
        ("stock", "Stock", ["inventory.read"]),
        ("tickets", "Tickets", ["support.read"]),
        ("locations", "Locations", ["assets.read", "inventory.read"]),
        ("categories", "Categories", ["assets.read", "inventory.read"]),
    ]

    var body: some View {
        List {
            Section {
                Picker("Module", selection: $kind) {
                    ForEach(Self.kinds.filter { $0.2.contains(where: store.can) }, id: \.0) { Text($0.1).tag($0.0) }
                }
                if kind != "tickets" { Toggle("Include archived", isOn: $includeArchived) }
                if kind == "assets" {
                    Picker("Status", selection: $status) {
                        Text("Any").tag(AssetStatus?.none)
                        ForEach(AssetStatus.allCases) { Text($0.label).tag(AssetStatus?.some($0)) }
                    }
                }
                Button("Start export", systemImage: "arrow.down.doc") {
                    Task {
                        await runner.run { try await store.convex.startExport(kind: kind, includeArchived: includeArchived, status: kind == "assets" ? status : nil) }
                        await load()
                    }
                }
            } footer: {
                Text("Exports build in the background. Files are kept for 7 days.")
            }
            ErrorSection(message: runner.error)
            Section("Your exports") {
                if jobs.isEmpty { Text("No exports yet").foregroundStyle(.secondary) }
                ForEach(jobs) { job in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(job.fileName).lineLimit(1)
                            Text(jobLine(job)).font(.caption).foregroundStyle(job.status == "failed" ? .red : .secondary)
                        }
                        Spacer()
                        if let url = job.downloadUrl.flatMap(URL.init(string:)) {
                            ShareLink(item: url) { Image(systemName: "square.and.arrow.down") }
                        } else if job.status == "queued" || job.status == "running" {
                            ProgressView()
                        }
                    }
                }
            }
        }
        .navigationTitle("Exports")
        .task { await load() }
        .refreshable { await load() }
        .task(id: jobs.contains { $0.status == "queued" || $0.status == "running" }) {
            // Poll while a job is building.
            while jobs.contains(where: { $0.status == "queued" || $0.status == "running" }), !Task.isCancelled {
                try? await Task.sleep(for: .seconds(3))
                await load()
            }
        }
    }

    private func jobLine(_ job: ExportJob) -> String {
        switch job.status {
        case "ready": "\(job.rowCount?.whole ?? "0") rows\(job.truncated ? " (truncated)" : "") · expires \(job.expiresAt.date.formatted(date: .abbreviated, time: .omitted))"
        case "failed": job.error ?? "Failed"
        default: job.status.capitalized + "…"
        }
    }

    private func load() async { jobs = (try? await store.convex.exportJobs()) ?? jobs }
}

// MARK: - Import

struct ImportView: View {
    @Environment(SessionStore.self) private var store
    @State private var stock = false
    @State private var csv: String?
    @State private var fileName = ""
    @State private var preview: ImportPreview?
    @State private var recent: [ImportRun] = []
    @State private var picking = false
    @State private var done: String?
    @State private var runner = FormRunner()

    var body: some View {
        List {
            Section {
                Picker("Import", selection: $stock) {
                    if store.can("assets.write") { Text("Assets").tag(false) }
                    if store.can("inventory.write") { Text("Stock").tag(true) }
                }
                .pickerStyle(.segmented)
                Button(csv == nil ? "Choose CSV file" : "Choose another file", systemImage: "doc.badge.plus") { picking = true }
                if csv != nil { LabeledContent("File", value: fileName) }
            } footer: {
                Text(stock
                     ? "Columns: sku, name, unit, description, category, reorder_point, location, quantity. Rows match on SKU; quantity sets on-hand at that location."
                     : "Columns: asset_tag, name, category, status, condition, location, make, model, serial, additional_serials, purchase_date, purchase_cost, currency, vendor, warranty_expires, notes, plus category field keys. Rows match on asset tag.")
            }

            ErrorSection(message: runner.error)
            if let done { Section { Label(done, systemImage: "checkmark.circle.fill").foregroundStyle(.green) } }

            if let preview {
                Section("Dry run") {
                    LabeledContent("Rows", value: preview.rowCount.whole)
                    LabeledContent("New", value: preview.created.whole)
                    LabeledContent("Updated", value: preview.updated.whole)
                    LabeledContent("Unchanged", value: preview.unchanged.whole)
                }
                if !preview.issues.isEmpty {
                    Section("Fix these first") {
                        ForEach(preview.issues, id: \.self) { issue in
                            VStack(alignment: .leading) {
                                Text(issue.message)
                                Text([issue.row.map { "Row \($0.whole)" }, issue.column].compactMap { $0 }.joined(separator: " · "))
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        if preview.issuesCapped { Text("More issues not shown.").font(.caption) }
                    }
                }
                Section("Changes") {
                    ForEach(preview.rows.filter { $0.action != "unchanged" }.prefix(100)) { row in
                        VStack(alignment: .leading) {
                            HStack {
                                Text(row.key).monospaced()
                                Spacer()
                                Text(row.action.capitalized).font(.caption).foregroundStyle(row.action == "create" ? .green : .blue)
                            }
                            if !row.changes.isEmpty { Text(row.changes.joined(separator: ", ")).font(.caption).foregroundStyle(.secondary) }
                        }
                    }
                }
                Section {
                    Button("Import \(preview.rowCount.whole) rows") { Task { await commit() } }
                        .disabled(!preview.ok || runner.busy)
                } footer: {
                    Text("All rows go in together, or none do.")
                }
            }

            if !recent.isEmpty {
                Section("Recent imports") {
                    ForEach(recent) { run in
                        LabeledContent {
                            Text(run.createdAt.date, format: .dateTime.month().day())
                        } label: {
                            Text(run.fileName ?? "Import")
                            Text("\(run.created.whole) new · \(run.updated.whole) updated · by \(run.actorName)")
                        }
                    }
                }
            }
        }
        .navigationTitle("Import CSV")
        .disabled(runner.busy)
        .onAppear { if !store.can("assets.write") { stock = true } }
        .task(id: stock) {
            preview = nil
            csv = nil
            recent = (try? await store.convex.recentImports(stock: stock)) ?? []
        }
        .fileImporter(isPresented: $picking, allowedContentTypes: [.commaSeparatedText, .plainText]) { result in
            guard case let .success(url) = result else { return }
            let access = url.startAccessingSecurityScopedResource()
            defer { if access { url.stopAccessingSecurityScopedResource() } }
            guard let data = try? Data(contentsOf: url), let text = String(data: data, encoding: .utf8) ?? String(data: data, encoding: .isoLatin1) else {
                runner.error = "That file could not be read as text."
                return
            }
            csv = text
            fileName = url.lastPathComponent
            done = nil
            Task { await runner.run { preview = try await store.convex.previewImport(stock: stock, csv: text, fileName: fileName) } }
        }
    }

    private func commit() async {
        guard let csv else { return }
        await runner.run {
            let result = try await store.convex.commitImport(stock: stock, csv: csv, fileName: fileName)
            if result.ok {
                done = "Imported: \(result.created.whole) new, \(result.updated.whole) updated."
                preview = nil
                self.csv = nil
                recent = (try? await store.convex.recentImports(stock: stock)) ?? []
            } else {
                preview = result
            }
        }
    }
}
