import AppKit
import SwiftUI
import UniformTypeIdentifiers

struct InvoicesView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @Environment(Reloader.self) private var reloader
    @State private var search = ""
    @State private var invoices: [Invoice] = []
    @State private var selection: ConvexID?
    @State private var uploading = false

    var body: some View {
        Table(invoices, selection: $selection) {
            TableColumn("Invoice") { Text($0.invoiceNumber ?? $0.fileName) }
            TableColumn("Vendor") { Text($0.vendor ?? "—") }
            TableColumn("Date") { Text(Fmt.date($0.invoiceDate ?? $0.createdAt)) }.width(110)
            TableColumn("Amount") { Text(Fmt.money($0.amountMinor, $0.currency)).monospacedDigit() }.width(110)
            TableColumn("Linked") { Text("\($0.assets.count) assets, \($0.stock.count) stock").foregroundStyle(.secondary) }
        }
        .contextMenu(forSelectionType: ConvexID.self) { ids in
            if let id = ids.first { OpenMenu(route: .invoice(id)) }
        } primaryAction: { ids in
            if let id = ids.first { navigator.open(.invoice(id)) }
        }
        .searchable(text: $search, prompt: "Number, vendor, file, tag or SKU")
        .overlay { if invoices.isEmpty { ContentUnavailableView("No invoices", systemImage: "doc.text", description: Text("Upload a PDF or photo of an invoice, or drop one here.")) } }
        .dropDestination(for: URL.self) { urls, _ in
            guard let url = urls.first else { return false }
            Task { await upload(url) }
            return true
        }
        .toolbar {
            if store.can("assets.write") || store.can("inventory.write") {
                ToolbarItem {
                    Button("Upload Invoice", systemImage: "plus") {
                        if let url = MacFiles.pick([.pdf, .image]) { Task { await upload(url) } }
                    }
                    .keyboardShortcut("n", modifiers: .command)
                }
            }
        }
        .sheet(isPresented: $uploading) { ProgressView("Uploading…").padding(40) }
        .task(id: "\(search)|\(reloader.tick)") {
            try? await Task.sleep(for: .milliseconds(search.isEmpty ? 0 : 250))
            invoices = (try? await store.convex.invoices(search.trimmed)) ?? []
        }
    }

    private func upload(_ url: URL) async {
        uploading = true
        defer { uploading = false }
        do {
            let data = try Data(contentsOf: url)
            try await store.convex.uploadInvoice(data, fileName: url.lastPathComponent, contentType: MacFiles.contentType(of: url), number: nil, assetId: nil, stockItemId: nil)
            invoices = (try? await store.convex.invoices(search.trimmed)) ?? []
            if let newest = invoices.max(by: { $0.createdAt < $1.createdAt }) { navigator.open(.invoice(newest.id)) }
        } catch {
            NSAlert(error: error).runModal()
        }
    }
}

struct InvoiceDetailPage: View {
    @Environment(SessionStore.self) private var store
    let id: ConvexID
    @State private var editing = false
    @State private var linking = false
    @State private var renaming = false
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(id: id, load: {
            guard let invoice = try await store.convex.invoice(id) else { throw NidusError(message: "This invoice was not found.") }
            return invoice
        }) { invoice, reload in
            Form {
                Section {
                    Field("Invoice number", invoice.invoiceNumber)
                    Field("Vendor", invoice.vendor)
                    LabeledContent("Date", value: Fmt.storedDay(invoice.invoiceDate))
                    LabeledContent("Amount", value: Fmt.money(invoice.amountMinor, invoice.currency))
                    LabeledContent("File") {
                        HStack {
                            Text(invoice.fileName)
                            if let url = invoice.url.flatMap(URL.init(string:)) {
                                Button("Open") { NSWorkspace.shared.open(url) }
                                Button("Save…") { runner.run { try await MacFiles.download(url, suggestedName: invoice.fileName) } }
                            }
                        }
                    }
                    LabeledContent("Uploaded", value: Fmt.dateTime(invoice.createdAt))
                }
                Section("Linked assets") {
                    if invoice.assets.isEmpty { Text("None").foregroundStyle(.secondary) }
                    ForEach(invoice.assets) { asset in
                        HStack {
                            RouteButton("\(asset.assetTag) · \(asset.name)", .asset(asset.id))
                            Spacer()
                            if canWrite {
                                Button("Unlink") { runner.run { try await store.convex.linkInvoice(id, assetId: asset.id, unlink: true); await reload() } }
                            }
                        }
                    }
                }
                Section("Linked stock") {
                    if invoice.stock.isEmpty { Text("None").foregroundStyle(.secondary) }
                    ForEach(invoice.stock) { item in
                        HStack {
                            RouteButton("\(item.sku) · \(item.name)", .stock(item.id))
                            Spacer()
                            if canWrite {
                                Button("Unlink") { runner.run { try await store.convex.linkInvoice(id, stockItemId: item.id, unlink: true); await reload() } }
                            }
                        }
                    }
                }
                if canWrite {
                    InvoiceItemsSection(invoice: invoice) { Task { await reload() } }
                }
                if store.has("projects") {
                    Section { RecordProjectsCard(kind: "invoice", targetId: id) }
                        .listRowBackground(Color.clear)
                }
            }
            .formStyle(.grouped)
            .navigationTitle(invoice.invoiceNumber ?? invoice.fileName)
            .toolbar {
                if canWrite {
                    ToolbarItem { Button("Details", systemImage: "pencil") { editing = true } }
                    ToolbarItem { Button("Link", systemImage: "link") { linking = true } }
                    ToolbarItem {
                        Menu {
                            Button("Rename or Renumber…") { renaming = true }
                            Button("Replace File…") {
                                guard let url = MacFiles.pick([.pdf, .jpeg, .png, .webP]) else { return }
                                runner.run {
                                    try await store.convex.replaceInvoiceFile(id, data: try Data(contentsOf: url), fileName: url.lastPathComponent, contentType: MacFiles.contentType(of: url))
                                    runner.notice = "The file was replaced. Links and details stay as they were."
                                    await reload()
                                }
                            }
                        } label: { Label("More", systemImage: "ellipsis.circle") }
                    }
                }
            }
            .sheet(isPresented: $editing) { InvoiceDetailsSheet(invoice: invoice) { Task { await reload() } } }
            .sheet(isPresented: $renaming) { InvoiceNameSheet(invoice: invoice) { Task { await reload() } } }
            .sheet(isPresented: $linking) { LinkRecordSheet(invoiceId: id) { Task { await reload() } } }
        }
        .runnerAlerts(runner)
    }

    private var canWrite: Bool { store.can("assets.write") || store.can("inventory.write") }
}

private struct InvoiceDetailsSheet: View {
    @Environment(SessionStore.self) private var store
    let invoice: Invoice
    let done: () -> Void
    @State private var amount = ""
    @State private var currency = "USD"
    @State private var hasDate = false
    @State private var date = Date()
    @State private var vendor = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Invoice Details", runner: runner, submit: {
            let minor = Fmt.minor(from: amount)
            try await store.convex.setInvoiceDetails(invoice.id, amountMinor: minor, currency: minor == nil ? nil : currency.trimmed.uppercased(), invoiceDate: hasDate ? Fmt.utcMidnight(date) : nil, vendor: vendor.blankAsNil)
            done()
        }) {
            HStack {
                TextField("Amount", text: $amount)
                TextField("Currency", text: $currency, prompt: Text("USD")).labelsHidden().frame(width: 70)
            }
            OptionalDateRow(title: "Invoice date", isOn: $hasDate, date: $date)
            TextField("Vendor", text: $vendor)
        }
        .onAppear {
            amount = Fmt.major(invoice.amountMinor)
            currency = invoice.currency ?? "USD"
            if let d = invoice.invoiceDate { hasDate = true; date = Fmt.localDay(fromUTC: d) }
            vendor = invoice.vendor ?? ""
        }
    }
}

/// The invoice's file name and number (`invoices:update`).
private struct InvoiceNameSheet: View {
    @Environment(SessionStore.self) private var store
    let invoice: Invoice
    let done: () -> Void
    @State private var fileName = ""
    @State private var number = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Rename or Renumber", disabled: fileName.trimmed.isEmpty, runner: runner, submit: {
            var args = Args()
            args["invoiceId"] = invoice.id
            args["fileName"] = fileName.trimmed
            // `null` clears the number; the server takes a string or null.
            args.values["invoiceNumber"] = AnyEncodable(number.blankAsNil)
            try await store.convex.call("mutation", "invoices:update", args)
            done()
        }) {
            TextField("File name", text: $fileName)
            TextField("Invoice number", text: $number, prompt: Text("None"))
        }
        .onAppear {
            fileName = invoice.fileName
            number = invoice.invoiceNumber ?? ""
        }
    }
}

/// Link an invoice to an asset (by tag search) or a stock item.
private struct LinkRecordSheet: View {
    @Environment(SessionStore.self) private var store
    let invoiceId: ConvexID
    let done: () -> Void
    @State private var search = ""
    @State private var assets: [AssetSummary] = []
    @State private var stock: [StockItem] = []
    @State private var runner = ActionRunner()
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        FormSheet(title: "Link Invoice", action: "Close", runner: runner, submit: {}) {
            TextField("Find an asset or stock item", text: $search)
            ForEach(assets.prefix(6)) { asset in
                Button("Asset \(asset.assetTag) · \(asset.name)") { link(assetId: asset.id) }.buttonStyle(.link)
            }
            ForEach(stock.prefix(6)) { item in
                Button("Stock \(item.sku) · \(item.name)") { link(stockId: item.id) }.buttonStyle(.link)
            }
        }
        .task(id: search) {
            guard search.trimmed.count >= 2 else { assets = []; stock = []; return }
            try? await Task.sleep(for: .milliseconds(250))
            if store.can("assets.read") { assets = (try? await store.convex.assets(query: search, status: nil, includeArchived: false, cursor: nil).page) ?? [] }
            if store.can("inventory.read") { stock = (try? await store.convex.searchStock(search).items) ?? [] }
        }
    }

    private func link(assetId: ConvexID? = nil, stockId: ConvexID? = nil) {
        runner.run {
            try await store.convex.linkInvoice(invoiceId, assetId: assetId, stockItemId: stockId)
            done()
            dismiss()
        }
    }
}

/// From an asset or stock item: link an existing invoice or upload a new one.
struct LinkInvoiceSheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let assetId: ConvexID?
    let stockItemId: ConvexID?
    let done: () -> Void
    @State private var search = ""
    @State private var invoices: [Invoice] = []
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Link Invoice", action: "Close", runner: runner, submit: {}) {
            Button("Upload a New Invoice…", systemImage: "square.and.arrow.up") {
                guard let url = MacFiles.pick([.pdf, .image]) else { return }
                runner.run {
                    try await store.convex.uploadInvoice(try Data(contentsOf: url), fileName: url.lastPathComponent, contentType: MacFiles.contentType(of: url), number: nil, assetId: assetId, stockItemId: stockItemId)
                    done()
                    dismiss()
                }
            }
            Section("Or link an existing one") {
                TextField("Search invoices", text: $search)
                ForEach(invoices.prefix(10)) { invoice in
                    Button("\(invoice.invoiceNumber ?? invoice.fileName) · \(invoice.vendor ?? "") \(Fmt.date(invoice.invoiceDate ?? invoice.createdAt))") {
                        runner.run {
                            try await store.convex.linkInvoice(invoice.id, assetId: assetId, stockItemId: stockItemId)
                            done()
                            dismiss()
                        }
                    }
                    .buttonStyle(.link)
                }
            }
        }
        .task(id: search) {
            try? await Task.sleep(for: .milliseconds(250))
            invoices = (try? await store.convex.invoices(search.trimmed)) ?? []
        }
    }
}
