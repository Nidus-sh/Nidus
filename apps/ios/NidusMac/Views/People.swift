import AppKit
import SwiftUI

// MARK: - API the iOS app does not use

nonisolated struct DirectoryFacets: Decodable {
    struct Settings: Decodable { let includeGuests, syncCostCenter, allowEditing, hideUnlicensed: Bool }
    let hasDirectory: Bool
    let departments: [String]
    let costCenters: [String]
    let unlicensedHidden: Double
    let settings: Settings
}

nonisolated struct DirectoryRow: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let displayName: String
    let mail: String?
    let userPrincipalName: String?
    let jobTitle: String?
    let department: String?
    let officeLocation: String?
    let costCenter: String?
    let userType: String
    let status: String
    let departedWithAssets: Double
    let edited: Bool
    let userId: ConvexID?
    let unlicensed: Bool
}

nonisolated struct AccountRow: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let displayName: String
    let email: String?
    let department: String?
    let jobTitle: String?
    let lifecycle: String
    let activeAssignmentCount: Double
    let returnRequestedCount: Double
}

nonisolated struct ReceiptRow: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let reference: String
    let status: ReceiptStatus
    let recipientUserId: ConvexID?
    let recipientPersonId: ConvexID?
    let recipientName: String
    let lineCount: Double
    let requestedAt: Double
    let signedAt: Double?
    let itemsChanged: Bool?
}

extension ConvexClient {
    func directoryFacets() async throws -> DirectoryFacets { try await query("directory:facets") }

    func directoryPage(search: String, department: String?, status: String?, showHidden: Bool, cursor: String?) async throws -> Page<DirectoryRow> {
        struct A: Encodable { let paginationOpts: PageOptions; let search: String?; let department: String?; let status: String?; let showHidden: Bool }
        return try await query("directory:listPeople", A(paginationOpts: .init(numItems: 60, cursor: cursor), search: search.blankAsNil, department: department, status: status, showHidden: showHidden))
    }

    func accountPage(search: String, lifecycle: String?, cursor: String?) async throws -> Page<AccountRow> {
        struct A: Encodable { let paginationOpts: PageOptions; let search: String?; let lifecycle: String? }
        return try await query("people:listPage", A(paginationOpts: .init(numItems: 60, cursor: cursor), search: search.blankAsNil, lifecycle: lifecycle))
    }

    func allReceipts(status: String?) async throws -> [ReceiptRow] {
        struct A: Encodable { let status: String? }
        struct R: Decodable { let receipts: [ReceiptRow] }
        let r: R = try await query("receipts:list", A(status: status))
        return r.receipts
    }

    func myReceipts() async throws -> [ReceiptRow] {
        struct R: Decodable { let receipts: [ReceiptRow] }
        let r: R = try await query("receipts:listMine")
        return r.receipts
    }

    func receiptAction(_ name: String, _ id: ConvexID, reason: String? = nil, note: String? = nil) async throws {
        struct A: Encodable { let receiptId: ConvexID; let reason: String?; let note: String? }
        let _: Ignored = try await mutation("receipts:\(name)", A(receiptId: id, reason: reason, note: note))
    }
}

// MARK: - People list

struct PeopleView: View {
    @Environment(SessionStore.self) private var store
    var body: some View {
        Loaded(load: { try await store.convex.directoryFacets() }) { facets, _ in
            if facets.hasDirectory {
                DirectoryList(facets: facets)
            } else {
                AccountList()
            }
        }
    }
}

private struct PeopleStatsBar: View {
    @Environment(SessionStore.self) private var store
    @Environment(Reloader.self) private var reloader
    @State private var stats: PeopleStats?

    var body: some View {
        HStack(spacing: 20) {
            if let stats {
                stat("People", stats.total)
                stat("Holding assets", stats.holding)
                stat("Offboarding", stats.offboarding)
                stat("Offboarded", stats.offboarded)
            }
            Spacer()
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(.bar)
        .task(id: reloader.tick) { stats = try? await store.convex.peopleStats() }
    }

    private func stat(_ label: String, _ value: Double) -> some View {
        HStack(spacing: 4) {
            Text(value.whole).font(.headline).monospacedDigit()
            Text(label).foregroundStyle(.secondary)
        }
    }
}

private struct DirectoryList: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @Environment(Reloader.self) private var reloader
    let facets: DirectoryFacets
    @State private var search = ""
    @State private var department: String?
    @State private var status: String?
    @State private var showHidden = false
    @State private var rows: [DirectoryRow] = []
    @State private var cursor: String?
    @State private var done = false
    @State private var selection: ConvexID?

    var body: some View {
        Table(rows, selection: $selection) {
            TableColumn("Name") { row in
                HStack {
                    Text(row.displayName)
                    if row.userType == "Guest" { StatusBadge(text: "Guest") }
                    if row.unlicensed { StatusBadge(text: "Unlicensed") }
                    if row.departedWithAssets > 0 { StatusBadge(text: "Departed with \(row.departedWithAssets.whole)", tone: .bad) }
                }
            }
            TableColumn("Email") { Text($0.mail ?? $0.userPrincipalName ?? "").foregroundStyle(.secondary) }
            TableColumn("Title") { Text($0.jobTitle ?? "") }
            TableColumn("Department") { Text($0.department ?? "") }
            TableColumn("Office") { Text($0.officeLocation ?? "").foregroundStyle(.secondary) }
            TableColumn("Status") { StatusBadge(text: Fmt.title($0.status), tone: $0.status == "active" ? .good : .warn) }.width(90)
        }
        .contextMenu(forSelectionType: ConvexID.self) { ids in
            if let id = ids.first { OpenMenu(route: .directoryPerson(id)) }
        } primaryAction: { ids in
            if let id = ids.first { navigator.open(.directoryPerson(id)) }
        }
        .searchable(text: $search, prompt: "Name, email or title")
        .safeAreaInset(edge: .top, spacing: 0) {
            VStack(spacing: 0) {
                PeopleStatsBar()
                HStack {
                    Picker("Department", selection: $department) {
                        Text("All departments").tag(String?.none)
                        ForEach(facets.departments, id: \.self) { Text($0).tag(String?.some($0)) }
                    }
                    .frame(width: 240)
                    Picker("Status", selection: $status) {
                        Text("Any status").tag(String?.none)
                        Text("Active").tag(String?.some("active"))
                        Text("Disabled").tag(String?.some("disabled"))
                        Text("Departed").tag(String?.some("departed"))
                    }
                    .frame(width: 180)
                    if facets.settings.hideUnlicensed {
                        Toggle("Show unlicensed (\(facets.unlicensedHidden.whole))", isOn: $showHidden).toggleStyle(.checkbox)
                    }
                    Spacer()
                    if store.can("admin.access") {
                        Button("Export CSV…", systemImage: "square.and.arrow.down") { exportCSV() }
                            .labelStyle(.titleAndIcon)
                            .help("The people these filters show, up to 5,000")
                    }
                }
                .labelsHidden()
                .padding(8)
                .background(.bar)
            }
        }
        .safeAreaInset(edge: .bottom) {
            if !done { Button("Load More") { Task { await loadMore() } }.padding(8) }
        }
        .task(id: "\(search)|\(department ?? "")|\(status ?? "")|\(showHidden)|\(reloader.tick)") {
            try? await Task.sleep(for: .milliseconds(search.isEmpty ? 0 : 250))
            cursor = nil
            done = false
            rows = []
            await loadMore()
        }
    }

    /// Same columns as the web's people export.
    private func exportCSV() {
        struct Row: Decodable {
            let displayName: String
            let mail: String?
            let userPrincipalName: String?
            let jobTitle: String?
            let department: String?
            let costCenter: String?
            let officeLocation: String?
            let manager: String?
            let employeeId: String?
            let userType: String?
            let unlicensed: Bool
            let status: String
            let edited: Bool?
        }
        struct Export: Decodable { let rows: [Row]; let capped: Bool; let costCenter: Bool }
        Task {
            do {
                var args = Args()
                args["search"] = search.blankAsNil
                args["department"] = department
                args["status"] = status
                args["showHidden"] = showHidden
                let data: Export = try await store.convex.query("directory:exportPeople", args)
                func cell(_ value: String?) -> String {
                    let text = value ?? ""
                    return text.contains(where: { $0 == "," || $0 == "\"" || $0 == "\n" || $0 == "\r" }) ? "\"" + text.replacingOccurrences(of: "\"", with: "\"\"") + "\"" : text
                }
                var header = ["Name", "Email", "UPN", "Job title", "Department"]
                if data.costCenter { header.append("Cost center") }
                header += ["Office", "Manager", "Employee ID", "Type", "Licensed", "Status", "Edited in Nidus"]
                var lines = [header.map(cell).joined(separator: ",")]
                for r in data.rows {
                    var fields: [String?] = [r.displayName, r.mail, r.userPrincipalName, r.jobTitle, r.department]
                    if data.costCenter { fields.append(r.costCenter) }
                    fields += [r.officeLocation, r.manager, r.employeeId, r.userType, r.unlicensed ? "no" : "yes", r.status, r.edited == true ? "yes" : ""]
                    lines.append(fields.map(cell).joined(separator: ","))
                }
                let saved = MacFiles.save(Data(lines.joined(separator: "\r\n").utf8), suggestedName: "people-\(Fmt.dayString(Date())).csv")
                if saved != nil, data.capped {
                    MacAlert.later("Export stopped at 5,000 people", "Narrow the filters for the rest.")
                }
            } catch {
                MacAlert.later("Export failed", error.localizedDescription)
            }
        }
    }

    private func loadMore() async {
        guard let page = try? await store.convex.directoryPage(search: search, department: department, status: status, showHidden: showHidden, cursor: cursor) else {
            done = true
            return
        }
        rows += page.page
        cursor = page.continueCursor
        done = page.isDone
    }
}

private struct AccountList: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @Environment(Reloader.self) private var reloader
    @State private var search = ""
    @State private var lifecycle: String?
    @State private var rows: [AccountRow] = []
    @State private var cursor: String?
    @State private var done = false
    @State private var selection: ConvexID?

    var body: some View {
        Table(rows, selection: $selection) {
            TableColumn("Name") { Text($0.displayName) }
            TableColumn("Email") { Text($0.email ?? "").foregroundStyle(.secondary) }
            TableColumn("Title") { Text($0.jobTitle ?? "") }
            TableColumn("Department") { Text($0.department ?? "") }
            TableColumn("Assets") { Text($0.activeAssignmentCount.whole).monospacedDigit() }.width(60)
            TableColumn("Lifecycle") { StatusBadge(text: Fmt.title($0.lifecycle), tone: $0.lifecycle == "active" ? .good : .warn) }.width(100)
        }
        .contextMenu(forSelectionType: ConvexID.self) { ids in
            if let id = ids.first { OpenMenu(route: .account(userId: id, personId: nil)) }
        } primaryAction: { ids in
            if let id = ids.first { navigator.open(.account(userId: id, personId: nil)) }
        }
        .searchable(text: $search, prompt: "Name or email")
        .safeAreaInset(edge: .top, spacing: 0) {
            VStack(spacing: 0) {
                PeopleStatsBar()
                Picker("Lifecycle", selection: $lifecycle) {
                    Text("Everyone").tag(String?.none)
                    Text("Active").tag(String?.some("active"))
                    Text("Offboarding").tag(String?.some("offboarding"))
                    Text("Offboarded").tag(String?.some("offboarded"))
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .padding(8)
                .background(.bar)
            }
        }
        .safeAreaInset(edge: .bottom) {
            if !done { Button("Load More") { Task { await loadMore() } }.padding(8) }
        }
        .task(id: "\(search)|\(lifecycle ?? "")|\(reloader.tick)") {
            try? await Task.sleep(for: .milliseconds(search.isEmpty ? 0 : 250))
            cursor = nil
            done = false
            rows = []
            await loadMore()
        }
    }

    private func loadMore() async {
        guard let page = try? await store.convex.accountPage(search: search, lifecycle: lifecycle, cursor: cursor) else {
            done = true
            return
        }
        rows += page.page
        cursor = page.continueCursor
        done = page.isDone
    }
}

// MARK: - Person pages

/// What a person holds: current assets, history and stock issued.
private struct HoldingsCards: View {
    let current: [HeldAsset]
    let history: [HeldAsset]
    let stock: [IssuedStock]

    var body: some View {
        Card(title: "Assets (\(current.count))", systemImage: "shippingbox") {
            if current.isEmpty { Text("No assets.").foregroundStyle(.secondary) }
            ForEach(current) { item in
                HStack {
                    RouteButton("\(item.assetTag) · \(item.assetName)", .asset(item.assetId))
                    if !item.handoffComplete { StatusBadge(text: "Not signed", tone: .warn) }
                    Spacer()
                    Text("Since \(Fmt.date(item.assignedAt))").foregroundStyle(.secondary)
                }
            }
        }
        if !stock.isEmpty {
            Card(title: "Stock issued", systemImage: "archivebox") {
                ForEach(stock) { item in
                    HStack {
                        RouteButton("\(item.sku) · \(item.name)", .stock(item.stockItemId))
                        Spacer()
                        Text("\(Fmt.number(item.quantity)) \(item.unit) · \(Fmt.date(item.createdAt))").foregroundStyle(.secondary)
                    }
                }
            }
        }
        if !history.isEmpty {
            Card(title: "Past assets", systemImage: "clock.arrow.circlepath") {
                ForEach(history) { item in
                    HStack {
                        RouteButton("\(item.assetTag) · \(item.assetName)", .asset(item.assetId))
                        Spacer()
                        Text("\(Fmt.date(item.assignedAt)) – \(Fmt.date(item.returnedAt))").foregroundStyle(.secondary)
                    }
                }
            }
        }
    }
}

struct AccountPersonPage: View {
    @Environment(SessionStore.self) private var store
    let userId: ConvexID
    let personId: ConvexID?
    @State private var requesting = false
    @State private var checkingOut = false
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(id: userId, load: { try await store.convex.accountHoldings(userId) }) { data, reload in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(data.person.displayName).font(.largeTitle.weight(.semibold))
                        Text([data.person.jobTitle, data.person.department, data.person.email].compactMap { $0 }.joined(separator: " · ")).foregroundStyle(.secondary)
                        HStack {
                            StatusBadge(text: Fmt.title(data.person.lifecycle), tone: data.person.lifecycle == "active" ? .good : .warn)
                            if !data.person.accountEnabled { StatusBadge(text: "Account disabled", tone: .bad) }
                            if let personId { RouteButton("Directory record", .directoryPerson(personId)) }
                        }
                    }
                    HoldingsCards(current: data.currentAssets, history: data.history, stock: data.stockIssued)
                    if store.has("receipts") { PersonReceiptsCard(target: ReceiptTarget(userId: userId, personId: personId)) }
                }
                .padding(24)
            }
            .navigationTitle(data.person.displayName)
            .toolbar {
                if store.can("people.write") {
                    ToolbarItem {
                        Menu("Lifecycle") {
                            ForEach(["active", "offboarding", "offboarded"], id: \.self) { value in
                                Button(Fmt.title(value)) { runner.run { try await store.convex.setLifecycle(userId, value); await reload() } }
                                    .disabled(value == data.person.lifecycle)
                            }
                        }
                    }
                }
                if store.has("receipts"), store.can("assets.assign") || store.can("inventory.write") {
                    ToolbarItem { Button("Check Out…", systemImage: "cart") { checkingOut = true } }
                }
                if store.has("receipts"), store.can("assets.assign") {
                    ToolbarItem { Button("Request Receipt", systemImage: "signature") { requesting = true } }
                }
            }
            .sheet(isPresented: $requesting) {
                RequestReceiptSheet(target: ReceiptTarget(userId: userId, personId: personId), title: data.person.displayName) { Task { await reload() } }
            }
            .sheet(isPresented: $checkingOut) {
                CheckoutCartSheet(target: ReceiptTarget(userId: userId), title: data.person.displayName) { Task { await reload() } }
            }
        }
        .runnerAlerts(runner)
    }
}

struct DirectoryPersonPage: View {
    @Environment(SessionStore.self) private var store
    let personId: ConvexID
    @State private var editing: String?
    @State private var requesting = false
    @State private var checkingOut = false
    @State private var runner = ActionRunner()

    private struct Data { var detail: DirectoryPersonDetail; var holdings: DirectoryHoldings }

    private static let editable: [(key: String, label: String)] = [
        ("displayName", "Name"), ("jobTitle", "Title"), ("department", "Department"), ("officeLocation", "Office"),
        ("costCenter", "Cost center"), ("employeeId", "Employee ID"), ("city", "City"), ("country", "Country"),
    ]

    var body: some View {
        Loaded(id: personId, load: {
            async let detail = store.convex.directoryPerson(personId)
            async let holdings = store.convex.directoryHoldings(personId)
            return try await Data(detail: detail, holdings: holdings)
        }) { data, reload in
            let person = data.detail.person
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(person.displayName).font(.largeTitle.weight(.semibold))
                        Text([person.jobTitle, person.department, person.mail ?? person.userPrincipalName].compactMap { $0 }.joined(separator: " · ")).foregroundStyle(.secondary)
                        HStack {
                            StatusBadge(text: Fmt.title(person.status), tone: person.status == "active" ? .good : .warn)
                            if !person.accountEnabled { StatusBadge(text: "Sign-in blocked", tone: .bad) }
                            if person.unlicensed { StatusBadge(text: "Unlicensed") }
                        }
                    }
                    HStack(alignment: .top, spacing: 16) {
                        VStack(spacing: 16) {
                            HoldingsCards(current: data.holdings.currentAssets, history: data.holdings.history, stock: data.holdings.stockIssued)
                            if store.has("receipts") { PersonReceiptsCard(target: ReceiptTarget(personId: personId)) }
                        }
                        Card(title: "Directory", systemImage: "person.text.rectangle") {
                            Form {
                                ForEach(Self.editable, id: \.key) { field in
                                    if field.key != "costCenter" || data.detail.syncCostCenter {
                                        LabeledContent(field.label) {
                                            HStack {
                                                Text(value(person, field.key) ?? "—")
                                                if data.detail.overrides[field.key] != nil { StatusBadge(text: "Edited", tone: .info) }
                                                if data.detail.canEdit {
                                                    Button { editing = field.key } label: { Image(systemName: "pencil") }.buttonStyle(.borderless)
                                                    if data.detail.overrides[field.key] != nil {
                                                        Button { runner.run { try await resetField(field.key); await reload() } } label: { Image(systemName: "arrow.uturn.backward") }
                                                            .buttonStyle(.borderless).help("Use the directory's value")
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                                if let manager = person.manager { LabeledContent("Manager") { RouteButton(manager.displayName, .directoryPerson(manager.id)) } }
                                Field("Email", person.mail)
                                Field("UPN", person.userPrincipalName)
                            }
                            .formStyle(.columns)
                            if !data.detail.directReports.isEmpty {
                                Divider()
                                Text("Direct reports").font(.headline)
                                ForEach(data.detail.directReports) { RouteButton($0.displayName, .directoryPerson($0.id)) }
                            }
                        }
                        .frame(width: 360)
                    }
                }
                .padding(24)
            }
            .navigationTitle(person.displayName)
            .toolbar {
                if store.has("receipts"), store.can("assets.assign") || store.can("inventory.write") {
                    ToolbarItem { Button("Check Out…", systemImage: "cart") { checkingOut = true } }
                }
                if store.has("receipts"), store.can("assets.assign") {
                    ToolbarItem { Button("Request Receipt", systemImage: "signature") { requesting = true } }
                }
            }
            .sheet(isPresented: $checkingOut) {
                CheckoutCartSheet(target: ReceiptTarget(personId: personId), title: person.displayName) { Task { await reload() } }
            }
            .sheet(item: Binding(get: { editing.map { EditBox(value: $0) } }, set: { editing = $0?.value })) { box in
                TextPromptSheet(title: "Edit \(Self.editable.first { $0.key == box.value }?.label ?? box.value)", label: "Value", initial: value(person, box.value) ?? "") { text in
                    try await store.convex.editDirectoryField(personId, field: box.value, value: text.blankAsNil)
                    await reload()
                }
            }
            .sheet(isPresented: $requesting) {
                RequestReceiptSheet(target: ReceiptTarget(personId: personId), title: person.displayName) { Task { await reload() } }
            }
        }
        .runnerAlerts(runner)
    }

    private func resetField(_ key: String) async throws {
        struct A: Encodable { let personId: ConvexID; let field: String }
        let _: Ignored = try await store.convex.mutation("directory:resetField", A(personId: personId, field: key))
    }

    private func value(_ p: DirectoryPersonDetail.Person, _ key: String) -> String? {
        switch key {
        case "displayName": p.displayName
        case "jobTitle": p.jobTitle
        case "department": p.department
        case "officeLocation": p.officeLocation
        case "costCenter": p.costCenter
        case "employeeId": p.employeeId
        case "city": p.city
        case "country": p.country
        default: nil
        }
    }
}

// MARK: - Receipts

struct PersonReceiptsCard: View {
    @Environment(SessionStore.self) private var store
    @Environment(Reloader.self) private var reloader
    let target: ReceiptTarget
    @State private var receipts: [ReceiptSummary] = []

    var body: some View {
        Card(title: "Signed receipts", systemImage: "signature") {
            if receipts.isEmpty { Text("No receipts.").foregroundStyle(.secondary) }
            ForEach(receipts) { receipt in
                HStack {
                    RouteButton(receipt.reference, .receipt(receipt.id))
                    Text("\(receipt.lineCount.whole) items").foregroundStyle(.secondary)
                    Spacer()
                    StatusBadge(text: receipt.status.label, tone: StatusBadge.tone(forStatus: receipt.status.rawValue))
                    Text(Fmt.date(receipt.signedAt ?? receipt.requestedAt)).foregroundStyle(.secondary)
                }
            }
        }
        .task(id: reloader.tick) { receipts = (try? await store.convex.receipts(for: target).receipts) ?? [] }
    }
}

struct RequestReceiptSheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    let target: ReceiptTarget
    let title: String
    let done: () -> Void
    @State private var candidates: ReceiptCandidates?
    @State private var assets = Set<ConvexID>()
    @State private var stock = Set<ConvexID>()
    @State private var note = ""
    @State private var inPerson = false
    @State private var runner = ActionRunner()
    @State private var signing: ConvexID?

    var body: some View {
        FormSheet(title: "Receipt for \(title)", action: inPerson ? "Sign Now" : "Send", disabled: assets.isEmpty && stock.isEmpty, width: 560, runner: runner, submit: {
            let created = try await store.convex.requestReceipt(target, assignmentIds: Array(assets), stockMovementIds: Array(stock), note: note.blankAsNil, signInPerson: inPerson)
            done()
            navigator.open(.receipt(created.receiptId))
        }) {
            if let candidates {
                if let reason = candidates.reason, !candidates.reachable { Text(reason).foregroundStyle(.orange) }
                if !candidates.assets.isEmpty {
                    Section("Assets") {
                        ForEach(candidates.assets) { item in
                            Toggle(isOn: binding(item.id, in: $assets)) {
                                HStack {
                                    Text("\(item.assetTag) · \(item.name)")
                                    if let on = item.onReceipt { StatusBadge(text: "On \(on.reference)") }
                                }
                            }
                        }
                    }
                }
                if !candidates.stock.isEmpty {
                    Section("Stock") {
                        ForEach(candidates.stock) { item in
                            Toggle("\(item.sku) · \(item.name) × \(Fmt.number(item.quantity)) \(item.unit)", isOn: binding(item.id, in: $stock))
                        }
                    }
                }
                if candidates.assets.isEmpty && candidates.stock.isEmpty { Text("Nothing to put on a receipt.").foregroundStyle(.secondary) }
                Section {
                    TextField("Note", text: $note)
                    Toggle("Sign in person on this Mac", isOn: $inPerson)
                    if !inPerson, let email = candidates.emailTo { Text("Emails a signing link to \(email).").foregroundStyle(.secondary) }
                }
            } else {
                ProgressView()
            }
        }
        .task {
            candidates = try? await store.convex.receiptCandidates(target)
            assets = Set(candidates?.assets.filter { $0.onReceipt == nil }.map(\.id) ?? [])
            inPerson = candidates?.reachable == false
        }
    }

    private func binding(_ id: ConvexID, in set: Binding<Set<ConvexID>>) -> Binding<Bool> {
        Binding(get: { set.wrappedValue.contains(id) }, set: { if $0 { set.wrappedValue.insert(id) } else { set.wrappedValue.remove(id) } })
    }
}

struct ReceiptsView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @State private var status: String?
    @State private var mine = false

    var body: some View {
        Loaded(id: "\(status ?? "")\(mine)", load: {
            mine || !store.can("assets.assign") ? try await store.convex.myReceipts() : try await store.convex.allReceipts(status: status)
        }) { rows, _ in
            Table(rows) {
                TableColumn("Reference") { row in RouteButton(row.reference, .receipt(row.id)) }.width(120)
                TableColumn("For") { Text($0.recipientName) }
                TableColumn("Items") { Text($0.lineCount.whole) }.width(50)
                TableColumn("Status") { row in
                    HStack {
                        StatusBadge(text: row.status.label, tone: StatusBadge.tone(forStatus: row.status.rawValue))
                        if row.itemsChanged == true { StatusBadge(text: "Items changed", tone: .warn) }
                    }
                }
                TableColumn("Requested") { Text(Fmt.date($0.requestedAt)) }.width(110)
                TableColumn("Signed") { Text(Fmt.date($0.signedAt)) }.width(110)
            }
            .overlay { if rows.isEmpty { ContentUnavailableView("No receipts", systemImage: "signature") } }
        }
        .toolbar {
            if store.can("assets.assign") {
                ToolbarItem {
                    Picker("Show", selection: $mine) {
                        Text("Everyone").tag(false)
                        Text("Mine").tag(true)
                    }
                    .pickerStyle(.segmented)
                }
                if !mine {
                    ToolbarItem {
                        Picker("Status", selection: $status) {
                            Text("Any").tag(String?.none)
                            ForEach(["pending", "signed", "declined", "revoked", "superseded"], id: \.self) { Text(Fmt.title($0)).tag(String?.some($0)) }
                        }
                    }
                }
            }
        }
    }
}

struct ReceiptDetailPage: View {
    @Environment(SessionStore.self) private var store
    let id: ConvexID
    @State private var signing = false
    @State private var prompt: Prompt?
    @State private var copying = false
    @State private var runner = ActionRunner()

    enum Prompt: String, Identifiable { case revoke, remove, reissue, decline, declineInPerson; var id: String { rawValue } }

    var body: some View {
        Loaded(id: id, load: {
            guard let receipt = try await store.convex.receipt(id) else { throw NidusError(message: "This receipt was not found.") }
            return receipt
        }) { receipt, reload in
            Form {
                Section {
                    LabeledContent("For", value: receipt.recipientName)
                    LabeledContent("Status") { StatusBadge(text: receipt.status.label, tone: StatusBadge.tone(forStatus: receipt.status.rawValue)) }
                    LabeledContent("Requested", value: "\(Fmt.dateTime(receipt.requestedAt))\(receipt.requestedByName.map { " by \($0)" } ?? "")")
                    if let signed = receipt.signedAt { LabeledContent("Signed", value: Fmt.dateTime(signed)) }
                    Field("Signed by", receipt.signerName)
                    Field("How", receipt.howSigned)
                    Field("Declined because", receipt.declineReason)
                    Field("Note", receipt.note)
                    LabeledContent("Integrity", value: receipt.verification.intact ? "Verified, unchanged since signing" : "Does not match its hash")
                    if let to = receipt.email.to { LabeledContent("Emailed to", value: "\(to) (\(receipt.email.delivery ?? "pending"))") }
                    if let to = receipt.signedCopy.to { LabeledContent("Signed copy sent to", value: "\(to) (\(receipt.signedCopy.delivery ?? "pending"))") }
                }
                Section("Items") {
                    ForEach(Array(receipt.lines.enumerated()), id: \.offset) { index, line in
                        HStack {
                            Text(line.code).monospaced()
                            Text(line.name)
                            if let serial = line.serial { Text("SN \(serial)").foregroundStyle(.secondary) }
                            Spacer()
                            Text(line.quantityText)
                            if let change = receipt.changes.first(where: { Int($0.index) == index }) { StatusBadge(text: change.reason, tone: .warn) }
                        }
                    }
                }
                if !receipt.extraCopies.isEmpty {
                    Section("Copies sent") {
                        ForEach(receipt.extraCopies, id: \.self) { copy in
                            LabeledContent(copy.name ?? copy.to, value: "\(Fmt.date(copy.requestedAt)) · \(copy.delivery)")
                        }
                    }
                }
            }
            .formStyle(.grouped)
            .navigationTitle(receipt.reference)
            .toolbar {
                if receipt.canSign || receipt.canSignInPerson {
                    ToolbarItem { Button("Sign", systemImage: "signature") { signing = true } }
                }
                if receipt.canDownload {
                    ToolbarItem {
                        Button("Download PDF", systemImage: "arrow.down.doc") {
                            runner.run {
                                let url = try await store.convex.downloadSignedPdf(id)
                                MacFiles.save(try Data(contentsOf: url), suggestedName: url.lastPathComponent)
                            }
                        }
                    }
                }
                ToolbarItem {
                    Menu {
                        if receipt.canSendCopy { Button("Send a Copy…") { copying = true } }
                        if receipt.canResendSignedCopy { Button("Resend Signed Copy") { runner.run { try await store.convex.resendSignedCopy(id); runner.notice = "Sent." } } }
                        if receipt.status == .pending, store.can("assets.assign") {
                            Button("Resend Signing Email") { runner.run { try await store.convex.receiptAction("resendEmail", id); runner.notice = "Sent." } }
                            Button("Revoke…") { prompt = .revoke }
                        }
                        if receipt.canSign { Button("Decline…") { prompt = .decline } }
                        if receipt.canSignInPerson { Button("Declined in Person…") { prompt = .declineInPerson } }
                        if store.can("assets.assign"), receipt.changes.isEmpty == false || receipt.status == .declined {
                            Button("Reissue…") { prompt = .reissue }
                        }
                        if store.can("admin.access") { Divider(); Button("Delete…", role: .destructive) { prompt = .remove } }
                    } label: { Label("More", systemImage: "ellipsis.circle") }
                }
            }
            .sheet(isPresented: $signing) {
                SignReceiptSheet(receipt: receipt) { Task { await reload() } }
            }
            .sheet(isPresented: $copying) {
                SendCopySheet(receiptId: id)
            }
            .sheet(item: $prompt) { prompt in
                TextPromptSheet(title: title(prompt), label: prompt == .reissue ? "Note" : "Reason", action: title(prompt)) { text in
                    switch prompt {
                    case .revoke: try await store.convex.receiptAction("revoke", id, reason: text)
                    case .remove: try await store.convex.receiptAction("remove", id, reason: text)
                    case .reissue: try await store.convex.receiptAction("reissue", id, note: text.blankAsNil)
                    case .decline: try await store.convex.declineOwnReceipt(id, reason: text.blankAsNil)
                    case .declineInPerson: try await store.convex.declineReceiptInPerson(id, reason: text.blankAsNil)
                    }
                    await reload()
                }
            }
        }
        .runnerAlerts(runner)
    }

    private func title(_ prompt: Prompt) -> String {
        switch prompt {
        case .revoke: "Revoke"
        case .remove: "Delete"
        case .reissue: "Reissue"
        case .decline, .declineInPerson: "Decline"
        }
    }
}

private struct SendCopySheet: View {
    @Environment(SessionStore.self) private var store
    let receiptId: ConvexID
    @State private var person: Recipient?
    @State private var email = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Send a Copy", action: "Send", disabled: person == nil && !email.contains("@"), runner: runner, submit: {
            _ = try await store.convex.sendSignedCopy(receiptId, to: person, email: person == nil ? email.trimmed : nil)
        }) {
            RecipientField(title: "Person", selection: $person)
            if person == nil { TextField("Or an email address", text: $email) }
        }
    }
}

/// The recipient signs with the mouse or trackpad; the typed name is the signature when nothing is drawn.
struct SignReceiptSheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let receipt: ReceiptDetail
    let done: () -> Void
    @State private var name = ""
    @State private var strokes: [[CGPoint]] = []
    @State private var current: [CGPoint] = []
    @State private var confirmed = false
    @State private var runner = ActionRunner()

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Sign for \(receipt.lineCount.whole) item\(receipt.lineCount == 1 ? "" : "s")").font(.title2.weight(.semibold))
            ForEach(Array(receipt.lines.enumerated()), id: \.offset) { _, line in
                Text("• \(line.code) \(line.name) \(line.kind == "stock" ? "× \(line.quantityText)" : "")")
            }
            TextField("Full name", text: $name).textFieldStyle(.roundedBorder)
            Text("Signature (optional)").font(.caption).foregroundStyle(.secondary)
            GeometryReader { geo in
                Canvas { context, _ in
                    for stroke in strokes + [current] where stroke.count > 1 {
                        var path = Path()
                        path.addLines(stroke.map { CGPoint(x: $0.x * geo.size.width, y: $0.y * geo.size.height) })
                        context.stroke(path, with: .color(.primary), style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
                    }
                }
                .background(.background.secondary, in: .rect(cornerRadius: 8))
                .gesture(DragGesture(minimumDistance: 0).onChanged { value in
                    current.append(CGPoint(x: max(0, min(1, value.location.x / geo.size.width)), y: max(0, min(1, value.location.y / geo.size.height))))
                }.onEnded { _ in
                    if current.count > 1, strokes.count < 30 { strokes.append(Self.resample(current)) }
                    current = []
                })
            }
            .frame(height: 160)
            HStack {
                Button("Clear") { strokes = [] }
                Spacer()
            }
            Toggle("I received these items in good order.", isOn: $confirmed)
            HStack {
                Spacer()
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Button("Sign") {
                    Task {
                        let ok = await runner.perform {
                            let json = Self.json(strokes)
                            if receipt.canSignInPerson && !receipt.viewerIsRecipient {
                                let result = try await store.convex.signReceiptInPerson(receipt.id, signerName: name.trimmed, strokesJson: json)
                                if let to = result.copyEmailedTo { runner.notice = "A signed copy was emailed to \(to)." }
                            } else {
                                try await store.convex.signOwnReceipt(receipt.id, signerName: name.trimmed, strokesJson: json)
                            }
                        }
                        if ok { done(); dismiss() }
                    }
                }
                .keyboardShortcut(.defaultAction)
                .disabled(name.trimmed.count < 2 || !confirmed || runner.busy)
            }
        }
        .padding(24)
        .frame(width: 520)
        .onAppear { name = receipt.recipientName }
        .runnerAlerts(runner)
    }

    static func resample(_ points: [CGPoint]) -> [CGPoint] {
        let maxPoints = 80
        guard points.count > maxPoints else { return points }
        let step = Double(points.count - 1) / Double(maxPoints - 1)
        return (0..<maxPoints).map { points[Int((Double($0) * step).rounded())] }
    }

    static func json(_ strokes: [[CGPoint]]) -> String? {
        guard !strokes.isEmpty else { return nil }
        struct Point: Encodable { let x: Double; let y: Double }
        struct Stroke: Encodable { let points: [Point] }
        let round = { (value: CGFloat) in (Double(value) * 10_000).rounded() / 10_000 }
        let payload = strokes.prefix(30).map { Stroke(points: $0.map { Point(x: round($0.x), y: round($0.y)) }) }
        return (try? JSONEncoder().encode(payload)).flatMap { String(data: $0, encoding: .utf8) }
    }
}
