import SwiftUI

// MARK: - Linked projects

/// Projects an asset or invoice is linked to (web `RecordProjects`). Nothing while Projects is off or there are none.
struct RecordProjectsCard: View {
    @Environment(SessionStore.self) private var store
    @Environment(Reloader.self) private var reloader
    /// "asset", "invoice" or "ticket".
    let kind: String
    let targetId: ConvexID
    @State private var projects: [Linked] = []

    struct Linked: Decodable, Identifiable {
        let id: ConvexID
        let name: String
        let code: String?
        let status: String
        let role: String?
    }

    var body: some View {
        Group {
            if !projects.isEmpty {
                Card(title: "Projects", systemImage: "folder") {
                    ForEach(projects) { project in
                        HStack {
                            RouteButton(project.name + (project.code.map { " (\($0))" } ?? ""), .project(project.id))
                            Spacer()
                            if let role = project.role { Text(Fmt.title(role)).foregroundStyle(.secondary) }
                            StatusBadge(text: Fmt.title(project.status), tone: StatusBadge.tone(forStatus: project.status))
                        }
                    }
                }
            }
        }
        .task(id: "\(targetId)|\(reloader.tick)") {
            guard store.has("projects"), store.can("projects.read") else { projects = []; return }
            struct R: Decodable { let projects: [Linked] }
            let args = Args(values: ["kind": AnyEncodable(kind), "targetId": AnyEncodable(targetId)])
            projects = ((try? await store.convex.query("projects:forTarget", args)) as R?)?.projects ?? []
        }
    }
}

// MARK: - Lease return

/// Sending leased or rented gear back to the lessor (web `LeaseReturn`). Works without the Maintenance module.
struct LeaseReturnCard: View {
    @Environment(SessionStore.self) private var store
    @Environment(Reloader.self) private var reloader
    let asset: AssetDetail
    let reload: () async -> Void
    @State private var state: LeaseState?
    @State private var returning = false
    @State private var runner = ActionRunner()

    struct LeaseState: Decodable {
        struct Lease: Decodable { let contractId: ConvexID; let name: String; let vendor: String? }
        struct Returned: Decodable {
            let id: ConvexID
            let returnedDay: String
            let lessor: String?
            let wipeMethod: String
            let wipeCertificateRef: String?
            let notes: String?
        }
        let lease: Lease?
        let returned: Returned?
        let canReturn: Bool
        let canUndo: Bool
        let assetHeld: Bool
    }

    private var leasedOrRented: Bool { asset.ownershipOrOwned != .owned }

    var body: some View {
        Group {
            if let state, state.returned != nil || state.canReturn || state.assetHeld {
                Card(title: "Lease return", systemImage: "arrow.uturn.left.square") {
                    if let returned = state.returned {
                        Form {
                            LabeledContent("Returned", value: Fmt.day(returned.returnedDay))
                            Field("To", returned.lessor)
                            LabeledContent("Data wipe", value: ModuleLabels.wipe[returned.wipeMethod] ?? Fmt.title(returned.wipeMethod))
                            Field("Wipe certificate", returned.wipeCertificateRef)
                        }
                        .formStyle(.columns)
                        if let notes = returned.notes { Text(notes).foregroundStyle(.secondary) }
                        if state.canUndo {
                            Button("Undo Return", systemImage: "arrow.uturn.backward") {
                                runner.run {
                                    try await store.convex.call("mutation", "leaseReturns:undoReturn", Args(values: ["assetId": AnyEncodable(asset.id)]))
                                    runner.notice = "Return undone. The asset has its earlier status again."
                                    await load()
                                    await reload()
                                }
                            }
                        }
                    } else if state.assetHeld {
                        Text("Take it back from its holder before returning it to the lessor.").foregroundStyle(.secondary)
                    } else {
                        Text(state.lease.map { "Covered by \($0.name). When it goes back, record the return here; the asset becomes Retired." }
                             ?? "When it goes back, record the return here; the asset becomes Retired.")
                            .foregroundStyle(.secondary)
                        Button("Return to Lessor…") { returning = true }
                    }
                }
            }
        }
        .task(id: "\(asset.id)|\(asset.ownershipOrOwned.rawValue)|\(reloader.tick)") { await load() }
        .sheet(isPresented: $returning) {
            ReturnToLessorSheet(assetId: asset.id, lessor: state?.lease?.vendor ?? "") {
                Task { await load(); await reload() }
            }
        }
        .runnerAlerts(runner)
    }

    private func load() async {
        guard leasedOrRented else { state = nil; return }
        state = try? await store.convex.query("leaseReturns:forAsset", Args(values: ["assetId": AnyEncodable(asset.id)]))
    }
}

struct ReturnToLessorSheet: View {
    @Environment(SessionStore.self) private var store
    let assetId: ConvexID
    let lessor: String
    let done: () -> Void
    @State private var day = Date()
    @State private var to = ""
    @State private var wipe = "nist_purge"
    @State private var wipeRef = ""
    @State private var notes = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Return to Lessor", action: "Record Return", disabled: wipe == "none" && notes.trimmed.isEmpty, runner: runner, submit: {
            var args = Args()
            args["assetId"] = assetId
            args["returnedDay"] = Fmt.dayString(day)
            args["wipeMethod"] = wipe
            args["lessor"] = to.blankAsNil
            args["wipeCertificateRef"] = wipeRef.blankAsNil
            args["notes"] = notes.blankAsNil
            try await store.convex.call("mutation", "leaseReturns:returnToLessor", args)
            done()
        }) {
            Section {
                DatePicker("Returned on", selection: $day, displayedComponents: .date)
                TextField("Returned to", text: $to, prompt: Text("Lessor"))
                Picker("Data wipe", selection: $wipe) {
                    ForEach(ModuleLabels.order.wipe.filter { $0 != "physical" }, id: \.self) { Text(ModuleLabels.wipe[$0]!).tag($0) }
                }
                TextField("Wipe certificate number", text: $wipeRef)
            } footer: {
                Text("Records how and when it went back, and retires the asset. You can undo it.")
                    .font(.caption).foregroundStyle(.secondary)
            }
            Section {
                TextField("Notes", text: $notes, prompt: Text("Return authorization, courier, tracking number"), axis: .vertical)
                    .labelsHidden()
                    .lineLimit(3...6)
            } header: {
                Text("Notes")
            } footer: {
                if wipe == "none" {
                    Text("Say why the device went back without a data wipe.").font(.caption).foregroundStyle(.orange)
                }
            }
        }
        .onAppear { to = lessor }
    }
}

// MARK: - Check out a cart with one receipt

/// Assets and stock for one person in one cart (web `CheckoutDialog`): assigns the assets,
/// issues the stock, and sends one receipt. Nothing changes unless the whole cart goes through.
struct CheckoutCartSheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    let target: ReceiptTarget
    let title: String
    let done: () -> Void
    @State private var search = ""
    @State private var assets: [AssetSummary] = []
    @State private var stock: [StockItem] = []
    @State private var assetCart: [AssetSummary] = []
    @State private var stockCart: [Line] = []
    @State private var note = ""
    @State private var signHere = false
    @State private var runner = ActionRunner()

    struct Line: Identifiable {
        let item: StockItem
        var quantity = 1
        var from: ConvexID?
        var balances: [StockBalance] = []
        var id: ConvexID { item.id }
        var available: Double { balances.first { $0.locationId == from }?.quantity ?? 0 }
    }

    private var canAssets: Bool { store.can("assets.assign") && store.can("assets.read") }
    private var canStock: Bool { store.can("inventory.write") && store.can("inventory.read") }
    private var ready: Bool {
        !(assetCart.isEmpty && stockCart.isEmpty) && stockCart.allSatisfy { $0.from != nil && $0.quantity >= 1 && Double($0.quantity) <= $0.available }
    }

    var body: some View {
        FormSheet(title: "Check Out to \(title)", action: signHere ? "Check Out and Sign Here" : "Check Out", disabled: !ready, width: 640, runner: runner, submit: submit) {
            Section {
                TextField("Find", text: $search, prompt: Text(canStock ? "Asset tag, name, SKU" : "Asset tag or name"))
                ForEach(assets.filter { a in !assetCart.contains { $0.id == a.id } }.prefix(8)) { asset in
                    HStack {
                        Text(asset.assetTag).monospaced()
                        Text(asset.name).foregroundStyle(.secondary)
                        Spacer()
                        Button("Add") { assetCart.append(asset) }
                    }
                }
                ForEach(stock.filter { s in !stockCart.contains { $0.id == s.id } }.prefix(6)) { item in
                    HStack {
                        Text(item.sku).monospaced()
                        Text(item.name).foregroundStyle(.secondary)
                        Spacer()
                        Text("\(Fmt.number(item.onHand)) \(item.unit)").foregroundStyle(.secondary)
                        Button("Add") { addStock(item) }
                    }
                }
            } header: {
                Text("Add items")
            } footer: {
                Text("Only assets in stock that nobody holds, and stock with some on hand.").font(.caption).foregroundStyle(.secondary)
            }
            Section("In the cart") {
                if assetCart.isEmpty && stockCart.isEmpty { Text("Nothing yet.").foregroundStyle(.secondary) }
                ForEach(assetCart) { asset in
                    HStack {
                        Label("\(asset.assetTag) · \(asset.name)", systemImage: "shippingbox")
                        Spacer()
                        Button { assetCart.removeAll { $0.id == asset.id } } label: { Image(systemName: "minus.circle") }.buttonStyle(.borderless)
                    }
                }
                ForEach($stockCart) { $line in
                    HStack {
                        Label("\(line.item.sku) · \(line.item.name)", systemImage: "archivebox")
                        Spacer()
                        Picker("From", selection: $line.from) {
                            Text("From…").tag(ConvexID?.none)
                            ForEach(line.balances.filter { $0.quantity > 0 }, id: \.locationId) { b in
                                Text("\(b.locationName ?? "?") (\(Fmt.number(b.quantity)))").tag(ConvexID?.some(b.locationId))
                            }
                        }
                        .labelsHidden()
                        .frame(width: 180)
                        Stepper(value: $line.quantity, in: 1...100_000) { Text("\(line.quantity) \(line.item.unit)").monospacedDigit() }
                        Button { stockCart.removeAll { $0.id == line.id } } label: { Image(systemName: "minus.circle") }.buttonStyle(.borderless)
                    }
                    if line.from != nil, Double(line.quantity) > line.available {
                        Text("Only \(Fmt.number(line.available)) there.").font(.caption).foregroundStyle(.orange)
                    }
                }
            }
            Section {
                TextField("Note for them", text: $note, prompt: Text("Optional"), axis: .vertical).lineLimit(2...4)
                Toggle("They'll sign on this Mac now", isOn: $signHere)
            } footer: {
                Text(signHere ? "Opens the receipt so they can sign it here." : "They get one receipt to sign by email or in their Nidus inbox.")
                    .font(.caption).foregroundStyle(.secondary)
            }
        }
        .task(id: search) {
            let term = search.trimmed
            guard term.count >= 2 else { assets = []; stock = []; return }
            try? await Task.sleep(for: .milliseconds(250))
            if canAssets {
                let page = (try? await store.convex.assets(query: term, status: .inStock, includeArchived: false, cursor: nil).page) ?? []
                assets = page.filter { $0.assigneeId == nil && $0.assigneePersonId == nil && $0.assigneeLocationId == nil }
            }
            if canStock {
                stock = ((try? await store.convex.searchStock(term).items) ?? []).filter { !$0.isArchived && ($0.onHand ?? 0) > 0 }
            }
        }
    }

    private func addStock(_ item: StockItem) {
        stockCart.append(Line(item: item))
        Task {
            guard let detail = try? await store.convex.stockItem(item.id),
                  let index = stockCart.firstIndex(where: { $0.id == item.id }) else { return }
            stockCart[index].balances = detail.balances
            stockCart[index].from = detail.balances.filter { $0.quantity > 0 }.max { $0.quantity < $1.quantity }?.locationId
        }
    }

    private func submit() async throws {
        struct StockLine: Encodable { let stockItemId: ConvexID; let fromLocationId: ConvexID; let quantity: Double }
        var args = Args()
        if let userId = target.userId { args["userId"] = userId } else { args["personId"] = target.personId }
        args["assetIds"] = assetCart.map(\.id)
        args["stock"] = stockCart.compactMap { line in line.from.map { StockLine(stockItemId: line.id, fromLocationId: $0, quantity: Double(line.quantity)) } }
        args["note"] = note.blankAsNil
        if signHere { args["signInPerson"] = true }
        let created: CreatedReceipt = try await store.convex.mutation("receipts:checkout", args)
        done()
        navigator.open(.receipt(created.receiptId))
        if !created.inPerson {
            MacAlert.later("Checked out", created.emailed ? "Receipt \(created.reference) was emailed to them." : "Receipt \(created.reference) is in their Nidus inbox.")
        }
    }
}
