import AppKit
import SwiftUI
import UniformTypeIdentifiers

// Licenses, contracts, repairs and disposal, loaners and onboarding checklists (Nov 2026 roadmap).
// Shapes mirror packages/convex/convex/{licenses,contracts,maintenance,loaners,lifecycle}.ts.

// MARK: - Models

nonisolated struct LicenseSummary: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let name: String
    let vendor: String?
    let kind: String
    let seats: Double?
    let seatsUsed: Double
    let seatsFree: Double?
    let overAllocated: Bool
    let costMinor: Double?
    let currency: String?
    let billing: String?
    let annualCostMinor: Double
    let renewalDay: String?
    let renewalState: String?
    let daysToRenewal: Double?
    let autoRenews: Bool
    let isArchived: Bool
    var ownerUserId: ConvexID?
    var ownerName: String?
    var notes: String?
}

nonisolated struct LicenseList: Decodable {
    struct Totals: Decodable { let count, renewingSoon, overAllocated, annualCostMinor: Double; let annualCurrency: String?; let mixedCurrencies: Bool }
    let licenses: [LicenseSummary]
    let totals: Totals
    let canManage: Bool
}

nonisolated struct LicenseDetail: Decodable {
    struct Seat: Decodable, Identifiable {
        let id: ConvexID
        let holderName: String
        let userId: ConvexID?
        let personId: ConvexID?
        let assetId: ConvexID?
        let assetTag: String?
        let note: String?
        let assignedAt: Double
    }
    let license: LicenseSummary
    let seats: [Seat]
    let canManage: Bool
}

nonisolated struct ContractSummary: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let name: String
    let vendor: String?
    let kind: String
    let reference: String?
    let startDay: String?
    let endDay: String?
    let noticeDays: Double?
    let decisionDay: String?
    let daysToDecision: Double?
    let state: String
    let autoRenews: Bool
    let costMinor: Double?
    let currency: String?
    let billing: String?
    let annualCostMinor: Double
    let coveredAssets: Double
    let isArchived: Bool
    var ownerUserId: ConvexID?
    var ownerName: String?
    var notes: String?
}

nonisolated struct ContractList: Decodable {
    struct Totals: Decodable { let count, decideSoon, ended: Double }
    let contracts: [ContractSummary]
    let totals: Totals
    let canManage: Bool
}

nonisolated struct ContractDetail: Decodable {
    struct Asset: Decodable, Identifiable {
        let linkId: ConvexID
        let assetId: ConvexID
        let assetTag: String
        let name: String
        let status: String
        let isArchived: Bool
        var id: ConvexID { linkId }
    }
    let contract: ContractSummary
    let assets: [Asset]
    let canManage: Bool
}

nonisolated struct RepairRecord: Decodable, Identifiable {
    let id: ConvexID
    let assetId: ConvexID
    let kind: String
    let status: String
    let title: String
    let vendor: String?
    let reference: String?
    let costMinor: Double?
    let currency: String?
    let resolution: String?
    let openedAt: Double
    let closedAt: Double?
    let assetTag: String?
    let assetName: String?
}

nonisolated struct DisposalRecord: Decodable, Identifiable {
    let id: ConvexID
    let assetId: ConvexID
    let method: String
    let disposedDay: String
    let vendor: String?
    let wipeMethod: String
    let wipeCertificateRef: String?
    let ewasteCertificateRef: String?
    let certificateFileName: String?
    let certificateUrl: String?
    let proceedsMinor: Double?
    let currency: String?
    let notes: String?
    let assetTag: String?
    let assetName: String?
}

nonisolated struct RepairsOverview: Decodable {
    let records: [RepairRecord]
    let disposals: [DisposalRecord]
    let missingWipeEvidence: Double
}

nonisolated struct AssetMaintenance: Decodable {
    let records: [RepairRecord]
    let disposal: DisposalRecord?
    let assetHeld: Bool
    let canRepair: Bool
    let canDispose: Bool
}

nonisolated struct Loan: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let assetId: ConvexID
    let borrowerName: String
    let userId: ConvexID?
    let startAt: Double
    let endAt: Double
    let status: String
    let purpose: String?
    let overdue: Bool
}

nonisolated struct LoanerPool: Decodable {
    struct Loaner: Decodable, Identifiable {
        let assetId: ConvexID
        let assetTag: String
        let name: String
        let notes: String?
        let state: String
        let current: Loan?
        let upcoming: [Loan]
        var id: ConvexID { assetId }
    }
    struct Me: Decodable { let userId: ConvexID; let name: String }
    let loaners: [Loaner]
    let canRunDesk: Bool
    let canManagePool: Bool
    let me: Me
}

nonisolated struct LifecycleTemplate: Decodable, Identifiable {
    struct Step: Codable, Hashable { var title: String; var description: String? }
    let id: ConvexID
    let kind: String
    let name: String
    let steps: [Step]
    let autoStart: Bool
}

nonisolated struct ChecklistProgress: Decodable { let done: Double; let total: Double; let complete: Bool }

nonisolated struct ChecklistRow: Decodable, Identifiable {
    let id: ConvexID
    let kind: String
    let personName: String
    let personStatus: String?
    let trigger: String
    let status: String
    let dueDay: String?
    let ownerName: String?
    let startedAt: Double
    let progress: ChecklistProgress
}

nonisolated struct ChecklistDetail: Decodable {
    struct Checklist: Decodable {
        let id: ConvexID
        let kind: String
        let personId: ConvexID
        let personName: String
        let personStatus: String?
        let personEmail: String?
        let personTitle: String?
        let personDepartment: String?
        let status: String
        let trigger: String
        let dueDay: String?
        let ownerName: String?
        let startedAt: Double
        let closedAt: Double?
    }
    struct Task: Decodable, Identifiable {
        let id: ConvexID
        let kind: String
        let title: String
        let description: String?
        let done: Bool
        let doneAt: Double?
    }
    struct Receipt: Decodable, Identifiable {
        let id: ConvexID
        let number: String
        let issuedAt: Double
        let issuedByName: String
        let email: String?
        let emailStatus: String
    }
    let checklist: Checklist
    let tasks: [Task]
    let progress: ChecklistProgress
    let receipts: [Receipt]
    let returnable: Double
    let licensesOn: Bool
    let canManage: Bool
}

enum ModuleLabels {
    static let licenseKinds = ["subscription": "Subscription", "perpetual": "Perpetual", "saas": "SaaS (per user)"]
    static let billing = ["monthly": "Monthly", "yearly": "Yearly", "one_time": "One time"]
    static let contractKinds = ["support": "Support", "maintenance": "Maintenance", "lease": "Lease", "warranty": "Extended warranty", "service": "Service agreement", "other": "Other"]
    static let repairKinds = ["repair": "Repair", "maintenance": "Maintenance", "upgrade": "Upgrade", "inspection": "Inspection"]
    static let disposal = ["recycled": "Recycled (e-waste)", "resold": "Resold", "donated": "Donated", "destroyed": "Destroyed", "returned": "Returned to lessor or vendor"]
    static let wipe = ["nist_clear": "Cleared (NIST 800-88 Clear)", "nist_purge": "Purged (NIST 800-88 Purge)", "physical": "Physically destroyed", "none": "Not wiped", "not_applicable": "No storage"]
    static let order = (
        licenseKinds: ["subscription", "perpetual", "saas"],
        billing: ["monthly", "yearly", "one_time"],
        contractKinds: ["support", "maintenance", "lease", "warranty", "service", "other"],
        repairKinds: ["repair", "maintenance", "upgrade", "inspection"],
        disposal: ["recycled", "resold", "donated", "destroyed", "returned"],
        wipe: ["nist_clear", "nist_purge", "physical", "none", "not_applicable"]
    )
}

// MARK: - Licenses

struct LicensesView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @State private var archived = false
    @State private var creating = false
    @State private var selection: ConvexID?

    var body: some View {
        Loaded(id: archived, load: { () async throws -> LicenseList in
            try await store.convex.query("licenses:list", Args(values: ["includeArchived": AnyEncodable(archived)]))
        }) { list, reload in
            VStack(spacing: 0) {
                HStack(spacing: 24) {
                    LabeledContent("Licenses", value: list.totals.count.whole)
                    LabeledContent("Renewing soon", value: list.totals.renewingSoon.whole)
                    LabeledContent("Over-allocated", value: list.totals.overAllocated.whole)
                    LabeledContent("Annual cost", value: Fmt.money(list.totals.annualCostMinor, list.totals.annualCurrency))
                    Spacer()
                }
                .padding(12)
                .background(.bar)
                Table(list.licenses, selection: $selection) {
                    TableColumn("Name") { row in
                        HStack {
                            Text(row.name)
                            if row.isArchived { StatusBadge(text: "Archived") }
                        }
                    }
                    TableColumn("Vendor") { Text($0.vendor ?? "—") }
                    TableColumn("Kind") { Text(ModuleLabels.licenseKinds[$0.kind] ?? $0.kind) }.width(120)
                    TableColumn("Seats") { row in
                        HStack {
                            Text("\(row.seatsUsed.whole) / \(row.seats.map { $0.whole } ?? "∞")").monospacedDigit()
                            if row.overAllocated { StatusBadge(text: "Over", tone: .bad) }
                        }
                    }
                    .width(110)
                    TableColumn("Annual cost") { Text(Fmt.money($0.annualCostMinor, $0.currency)).monospacedDigit() }.width(110)
                    TableColumn("Renews") { row in
                        HStack {
                            Text(Fmt.day(row.renewalDay))
                            if let state = row.renewalState, state == "soon" || state == "overdue" { StatusBadge(text: Fmt.title(state), tone: state == "overdue" ? .bad : .warn) }
                        }
                    }
                }
                .contextMenu(forSelectionType: ConvexID.self) { ids in
                    if let id = ids.first { OpenMenu(route: .license(id)) }
                } primaryAction: { ids in
                    if let id = ids.first { navigator.open(.license(id)) }
                }
            }
            .toolbar {
                ToolbarItem { FilterToggle(title: "Show archived", systemImage: "archivebox", isOn: $archived) }
                if list.canManage {
                    ToolbarItem { Button("New License", systemImage: "plus") { creating = true }.keyboardShortcut("n", modifiers: .command) }
                }
            }
            .sheet(isPresented: $creating) { LicenseFormSheet(existing: nil) { id in Task { await reload() }; if let id { navigator.open(.license(id)) } } }
        }
    }
}

struct LicenseFormSheet: View {
    @Environment(SessionStore.self) private var store
    let existing: LicenseSummary?
    let saved: (ConvexID?) -> Void
    @State private var name = ""
    @State private var vendor = ""
    @State private var kind = "subscription"
    @State private var seats = ""
    @State private var cost = ""
    @State private var currency = "USD"
    @State private var billing = "yearly"
    @State private var hasRenewal = false
    @State private var renewal = Date()
    @State private var autoRenews = true
    @State private var notes = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: existing == nil ? "New License" : "Edit License", disabled: name.trimmed.isEmpty, runner: runner, submit: {
            var args = Args()
            args["name"] = name.trimmed
            args["vendor"] = vendor.blankAsNil
            args["kind"] = kind
            args["seats"] = Double(seats.trimmed)
            if let minor = Fmt.minor(from: cost) {
                args["costMinor"] = minor
                args["currency"] = currency.trimmed.uppercased()
                args["billing"] = billing
            }
            args["renewalDay"] = hasRenewal ? Fmt.dayString(renewal) : nil
            args["autoRenews"] = autoRenews
            args["ownerUserId"] = existing?.ownerUserId
            args["notes"] = notes.blankAsNil
            if let existing {
                args["licenseId"] = existing.id
                try await store.convex.call("mutation", "licenses:update", args)
                saved(existing.id)
            } else {
                struct R: Decodable { let licenseId: ConvexID }
                let r: R = try await store.convex.mutation("licenses:create", args)
                saved(r.licenseId)
            }
        }) {
            TextField("Name", text: $name)
            TextField("Vendor", text: $vendor)
            Picker("Kind", selection: $kind) { ForEach(ModuleLabels.order.licenseKinds, id: \.self) { Text(ModuleLabels.licenseKinds[$0]!).tag($0) } }
            TextField("Seats", text: $seats, prompt: Text("Unlimited"))
            HStack {
                TextField("Cost", text: $cost)
                TextField("Currency", text: $currency, prompt: Text("USD")).labelsHidden().frame(width: 70)
                Picker("", selection: $billing) { ForEach(ModuleLabels.order.billing, id: \.self) { Text(ModuleLabels.billing[$0]!).tag($0) } }.labelsHidden().frame(width: 120)
            }
            Toggle("Renewal date", isOn: $hasRenewal)
            if hasRenewal { DatePicker("Renews", selection: $renewal, displayedComponents: .date) }
            Toggle("Renews automatically", isOn: $autoRenews)
            TextField("Notes", text: $notes, axis: .vertical)
        }
        .onAppear {
            guard let e = existing else { return }
            name = e.name; vendor = e.vendor ?? ""; kind = e.kind
            seats = e.seats.map { String(Int($0)) } ?? ""
            cost = Fmt.major(e.costMinor); currency = e.currency ?? "USD"; billing = e.billing ?? "yearly"
            if let day = e.renewalDay, let date = Fmt.dayFormatter.date(from: day) { hasRenewal = true; renewal = date }
            autoRenews = e.autoRenews; notes = e.notes ?? ""
        }
    }
}

struct LicenseDetailPage: View {
    @Environment(SessionStore.self) private var store
    let id: ConvexID
    @State private var editing = false
    @State private var assigning = false
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(id: id, load: { () async throws -> LicenseDetail in try await store.convex.query("licenses:get", Args(values: ["licenseId": AnyEncodable(id)])) }) { detail, reload in
            let license = detail.license
            Form {
                Section {
                    Field("Vendor", license.vendor)
                    LabeledContent("Kind", value: ModuleLabels.licenseKinds[license.kind] ?? license.kind)
                    LabeledContent("Seats", value: "\(license.seatsUsed.whole) used of \(license.seats.map { $0.whole } ?? "unlimited")")
                    LabeledContent("Cost", value: "\(Fmt.money(license.costMinor, license.currency)) \(license.billing.flatMap { ModuleLabels.billing[$0] } ?? "")")
                    LabeledContent("Annual cost", value: Fmt.money(license.annualCostMinor, license.currency))
                    LabeledContent("Renews", value: "\(Fmt.day(license.renewalDay))\(license.autoRenews ? " (automatic)" : "")")
                    Field("Owner", license.ownerName)
                    Field("Notes", license.notes)
                }
                Section("Seats (\(detail.seats.count))") {
                    if detail.seats.isEmpty { Text("No seats assigned.").foregroundStyle(.secondary) }
                    ForEach(detail.seats) { seat in
                        HStack {
                            if let userId = seat.userId {
                                RouteButton(seat.holderName, .account(userId: userId, personId: seat.personId))
                            } else if let personId = seat.personId {
                                RouteButton(seat.holderName, .directoryPerson(personId))
                            } else if let assetId = seat.assetId {
                                RouteButton(seat.assetTag ?? seat.holderName, .asset(assetId))
                            } else {
                                Text(seat.holderName)
                            }
                            if let note = seat.note { Text(note).foregroundStyle(.secondary) }
                            Spacer()
                            Text(Fmt.date(seat.assignedAt)).foregroundStyle(.secondary)
                            if detail.canManage {
                                Button("Release") {
                                    runner.run { try await store.convex.call("mutation", "licenses:releaseSeat", Args(values: ["seatId": AnyEncodable(seat.id)])); await reload() }
                                }
                            }
                        }
                    }
                }
            }
            .formStyle(.grouped)
            .navigationTitle(license.name)
            .toolbar {
                if detail.canManage {
                    ToolbarItem { Button("Assign Seat", systemImage: "person.badge.plus") { assigning = true } }
                    ToolbarItem { Button("Edit", systemImage: "pencil") { editing = true } }
                    ToolbarItem {
                        Button(license.isArchived ? "Restore" : "Archive", systemImage: "archivebox") {
                            runner.run {
                                try await store.convex.call("mutation", "licenses:setArchived", Args(values: ["licenseId": AnyEncodable(id), "archived": AnyEncodable(!license.isArchived)]))
                                await reload()
                            }
                        }
                    }
                }
            }
            .sheet(isPresented: $editing) {
                LicenseFormSheet(existing: license) { _ in Task { await reload() } }
            }
            .sheet(isPresented: $assigning) { AssignSeatSheet(licenseId: id) { Task { await reload() } } }
        }
        .runnerAlerts(runner)
    }
}

private struct AssignSeatSheet: View {
    @Environment(SessionStore.self) private var store
    let licenseId: ConvexID
    let done: () -> Void
    @State private var toDevice = false
    @State private var person: Recipient?
    @State private var assetSearch = ""
    @State private var assets: [AssetSummary] = []
    @State private var asset: AssetSummary?
    @State private var note = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Assign Seat", action: "Assign", disabled: toDevice ? asset == nil : person == nil, runner: runner, submit: {
            var args = Args()
            args["licenseId"] = licenseId
            if toDevice {
                args["assetId"] = asset?.id
            } else if let person {
                if let userId = person.userId { args["userId"] = userId } else { args["personId"] = person.personId }
            }
            args["note"] = note.blankAsNil
            try await store.convex.call("mutation", "licenses:assignSeat", args)
            done()
        }) {
            Picker("Assign to", selection: $toDevice) {
                Text("A person").tag(false)
                Text("A device").tag(true)
            }
            .pickerStyle(.segmented)
            if toDevice {
                if let asset {
                    LabeledContent("Device") { HStack { Text("\(asset.assetTag) · \(asset.name)"); Button("Change") { self.asset = nil }.buttonStyle(.link) } }
                } else {
                    TextField("Find device", text: $assetSearch)
                    ForEach(assets.prefix(6)) { item in Button("\(item.assetTag) · \(item.name)") { asset = item }.buttonStyle(.link) }
                }
            } else {
                RecipientField(title: "Person", selection: $person)
            }
            TextField("Note", text: $note)
        }
        .task(id: assetSearch) {
            guard assetSearch.trimmed.count >= 2 else { assets = []; return }
            try? await Task.sleep(for: .milliseconds(250))
            assets = (try? await store.convex.assets(query: assetSearch, status: nil, includeArchived: false, cursor: nil).page) ?? []
        }
    }
}

// MARK: - Contracts

struct ContractsView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @State private var archived = false
    @State private var creating = false
    @State private var selection: ConvexID?

    var body: some View {
        Loaded(id: archived, load: { () async throws -> ContractList in
            try await store.convex.query("contracts:list", Args(values: ["includeArchived": AnyEncodable(archived)]))
        }) { list, reload in
            VStack(spacing: 0) {
                HStack(spacing: 24) {
                    LabeledContent("Contracts", value: list.totals.count.whole)
                    LabeledContent("Decide soon", value: list.totals.decideSoon.whole)
                    LabeledContent("Ended", value: list.totals.ended.whole)
                    Spacer()
                }
                .padding(12)
                .background(.bar)
                Table(list.contracts, selection: $selection) {
                    TableColumn("Name") { row in HStack { Text(row.name); if row.isArchived { StatusBadge(text: "Archived") } } }
                    TableColumn("Vendor") { Text($0.vendor ?? "—") }
                    TableColumn("Kind") { Text(ModuleLabels.contractKinds[$0.kind] ?? $0.kind) }.width(130)
                    TableColumn("Ends") { Text(Fmt.day($0.endDay)) }.width(110)
                    TableColumn("Decide by") { row in
                        HStack {
                            Text(Fmt.day(row.decisionDay))
                            if row.state != "active" { StatusBadge(text: Fmt.title(row.state), tone: row.state == "ended" || row.state == "decision_passed" ? .bad : .warn) }
                        }
                    }
                    TableColumn("Assets") { Text($0.coveredAssets.whole) }.width(60)
                    TableColumn("Annual cost") { Text(Fmt.money($0.annualCostMinor, $0.currency)) }.width(110)
                }
                .contextMenu(forSelectionType: ConvexID.self) { ids in
                    if let id = ids.first { OpenMenu(route: .contract(id)) }
                } primaryAction: { ids in
                    if let id = ids.first { navigator.open(.contract(id)) }
                }
            }
            .toolbar {
                ToolbarItem { FilterToggle(title: "Show archived", systemImage: "archivebox", isOn: $archived) }
                if list.canManage {
                    ToolbarItem { Button("New Contract", systemImage: "plus") { creating = true }.keyboardShortcut("n", modifiers: .command) }
                }
            }
            .sheet(isPresented: $creating) { ContractFormSheet(existing: nil) { id in Task { await reload() }; if let id { navigator.open(.contract(id)) } } }
        }
    }
}

struct ContractFormSheet: View {
    @Environment(SessionStore.self) private var store
    let existing: ContractSummary?
    let saved: (ConvexID?) -> Void
    @State private var name = ""
    @State private var vendor = ""
    @State private var kind = "support"
    @State private var reference = ""
    @State private var hasStart = false
    @State private var start = Date()
    @State private var hasEnd = false
    @State private var end = Date()
    @State private var notice = ""
    @State private var autoRenews = false
    @State private var cost = ""
    @State private var currency = "USD"
    @State private var billing = "yearly"
    @State private var notes = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: existing == nil ? "New Contract" : "Edit Contract", disabled: name.trimmed.isEmpty, runner: runner, submit: {
            var args = Args()
            args["name"] = name.trimmed
            args["vendor"] = vendor.blankAsNil
            args["kind"] = kind
            args["reference"] = reference.blankAsNil
            args["startDay"] = hasStart ? Fmt.dayString(start) : nil
            args["endDay"] = hasEnd ? Fmt.dayString(end) : nil
            args["noticeDays"] = Double(notice.trimmed)
            args["autoRenews"] = autoRenews
            if let minor = Fmt.minor(from: cost) {
                args["costMinor"] = minor
                args["currency"] = currency.trimmed.uppercased()
                args["billing"] = billing
            }
            args["ownerUserId"] = existing?.ownerUserId
            args["notes"] = notes.blankAsNil
            if let existing {
                args["contractId"] = existing.id
                try await store.convex.call("mutation", "contracts:update", args)
                saved(existing.id)
            } else {
                struct R: Decodable { let contractId: ConvexID }
                let r: R = try await store.convex.mutation("contracts:create", args)
                saved(r.contractId)
            }
        }) {
            TextField("Name", text: $name)
            TextField("Vendor", text: $vendor)
            Picker("Kind", selection: $kind) { ForEach(ModuleLabels.order.contractKinds, id: \.self) { Text(ModuleLabels.contractKinds[$0]!).tag($0) } }
            TextField("Reference", text: $reference)
            Toggle("Start date", isOn: $hasStart)
            if hasStart { DatePicker("Starts", selection: $start, displayedComponents: .date) }
            Toggle("End date", isOn: $hasEnd)
            if hasEnd { DatePicker("Ends", selection: $end, displayedComponents: .date) }
            TextField("Notice period (days)", text: $notice)
            Toggle("Renews automatically", isOn: $autoRenews)
            HStack {
                TextField("Cost", text: $cost)
                TextField("Currency", text: $currency, prompt: Text("USD")).labelsHidden().frame(width: 70)
                Picker("", selection: $billing) { ForEach(ModuleLabels.order.billing, id: \.self) { Text(ModuleLabels.billing[$0]!).tag($0) } }.labelsHidden().frame(width: 120)
            }
            TextField("Notes", text: $notes, axis: .vertical)
        }
        .onAppear {
            guard let e = existing else { return }
            name = e.name; vendor = e.vendor ?? ""; kind = e.kind; reference = e.reference ?? ""
            if let d = e.startDay.flatMap(Fmt.dayFormatter.date(from:)) { hasStart = true; start = d }
            if let d = e.endDay.flatMap(Fmt.dayFormatter.date(from:)) { hasEnd = true; end = d }
            notice = e.noticeDays.map { String(Int($0)) } ?? ""
            autoRenews = e.autoRenews
            cost = Fmt.major(e.costMinor); currency = e.currency ?? "USD"; billing = e.billing ?? "yearly"
            notes = e.notes ?? ""
        }
    }
}

struct ContractDetailPage: View {
    @Environment(SessionStore.self) private var store
    let id: ConvexID
    @State private var editing = false
    @State private var adding = false
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(id: id, load: { () async throws -> ContractDetail in try await store.convex.query("contracts:get", Args(values: ["contractId": AnyEncodable(id)])) }) { detail, reload in
            let c = detail.contract
            Form {
                Section {
                    Field("Vendor", c.vendor)
                    LabeledContent("Kind", value: ModuleLabels.contractKinds[c.kind] ?? c.kind)
                    Field("Reference", c.reference)
                    LabeledContent("Term", value: "\(Fmt.day(c.startDay)) – \(Fmt.day(c.endDay))")
                    LabeledContent("Decide by") {
                        HStack {
                            Text(Fmt.day(c.decisionDay))
                            StatusBadge(text: Fmt.title(c.state), tone: c.state == "active" ? .good : .warn)
                        }
                    }
                    LabeledContent("Renews automatically", value: c.autoRenews ? "Yes" : "No")
                    LabeledContent("Cost", value: "\(Fmt.money(c.costMinor, c.currency)) \(c.billing.flatMap { ModuleLabels.billing[$0] } ?? "")")
                    Field("Owner", c.ownerName)
                    Field("Notes", c.notes)
                }
                Section("Covered assets (\(detail.assets.count))") {
                    ForEach(detail.assets) { asset in
                        HStack {
                            RouteButton("\(asset.assetTag) · \(asset.name)", .asset(asset.assetId))
                            Spacer()
                            StatusBadge(text: Fmt.title(asset.status), tone: StatusBadge.tone(forStatus: asset.status))
                            if detail.canManage {
                                Button("Remove") { runner.run { try await store.convex.call("mutation", "contracts:removeAsset", Args(values: ["linkId": AnyEncodable(asset.linkId)])); await reload() } }
                            }
                        }
                    }
                }
            }
            .formStyle(.grouped)
            .navigationTitle(c.name)
            .toolbar {
                if detail.canManage {
                    ToolbarItem { Button("Add Assets", systemImage: "plus") { adding = true } }
                    ToolbarItem { Button("Edit", systemImage: "pencil") { editing = true } }
                    ToolbarItem {
                        Button(c.isArchived ? "Restore" : "Archive", systemImage: "archivebox") {
                            runner.run {
                                try await store.convex.call("mutation", "contracts:setArchived", Args(values: ["contractId": AnyEncodable(id), "archived": AnyEncodable(!c.isArchived)]))
                                await reload()
                            }
                        }
                    }
                }
            }
            .sheet(isPresented: $editing) { ContractFormSheet(existing: c) { _ in Task { await reload() } } }
            .sheet(isPresented: $adding) {
                PickAssetsSheet(title: "Add assets to \(c.name)") { ids in
                    try await store.convex.call("mutation", "contracts:addAssets", Args(values: ["contractId": AnyEncodable(id), "assetIds": AnyEncodable(ids)]))
                    await reload()
                }
            }
        }
        .runnerAlerts(runner)
    }
}

/// Search and pick several assets.
struct PickAssetsSheet: View {
    @Environment(SessionStore.self) private var store
    let title: String
    let submit: ([ConvexID]) async throws -> Void
    @State private var search = ""
    @State private var results: [AssetSummary] = []
    @State private var chosen: [AssetSummary] = []
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: title, action: "Add \(chosen.count)", disabled: chosen.isEmpty, runner: runner, submit: { try await submit(chosen.map(\.id)) }) {
            TextField("Find asset", text: $search, prompt: Text("Tag, name or serial"))
            ForEach(results.filter { r in !chosen.contains { $0.id == r.id } }.prefix(8)) { asset in
                Button("\(asset.assetTag) · \(asset.name)") { chosen.append(asset) }.buttonStyle(.link)
            }
            if !chosen.isEmpty {
                Section("Chosen") {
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

// MARK: - Repairs and disposal

struct RepairsView: View {
    @Environment(SessionStore.self) private var store
    @State private var tab = 0
    @State private var opening = false
    @State private var closing: RepairRecord?
    @State private var disposing = false
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(load: { () async throws -> RepairsOverview in try await store.convex.query("maintenance:overview") }) { overview, reload in
            VStack(spacing: 0) {
                Picker("", selection: $tab) {
                    Text("Open (\(overview.records.count))").tag(0)
                    Text("Disposals (\(overview.disposals.count))").tag(1)
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .padding()
                if overview.missingWipeEvidence > 0 {
                    Label("\(overview.missingWipeEvidence.whole) disposals have no wipe certificate.", systemImage: "exclamationmark.triangle").foregroundStyle(.orange).padding(.bottom, 8)
                }
                if tab == 0 {
                    Table(overview.records) {
                        TableColumn("Asset") { row in RouteButton(row.assetTag ?? "Asset", .asset(row.assetId)) }.width(110)
                        TableColumn("Title") { Text($0.title) }
                        TableColumn("Kind") { Text(ModuleLabels.repairKinds[$0.kind] ?? $0.kind) }.width(100)
                        TableColumn("Vendor") { Text($0.vendor ?? "") }
                        TableColumn("Opened") { Text(Fmt.date($0.openedAt)) }.width(110)
                        TableColumn("") { row in
                            if store.can("assets.write") { Button("Close…") { closing = row } }
                        }
                        .width(70)
                    }
                    .overlay { if overview.records.isEmpty { ContentUnavailableView("No open repairs", systemImage: "wrench.and.screwdriver") } }
                } else {
                    Table(overview.disposals) {
                        TableColumn("Asset") { row in RouteButton(row.assetTag ?? "Asset", .asset(row.assetId)) }.width(110)
                        TableColumn("Method") { Text(ModuleLabels.disposal[$0.method] ?? $0.method) }
                        TableColumn("Day") { Text(Fmt.day($0.disposedDay)) }.width(110)
                        TableColumn("Wipe") { Text(ModuleLabels.wipe[$0.wipeMethod] ?? $0.wipeMethod) }
                        TableColumn("Certificate") { row in
                            if let url = row.certificateUrl.flatMap(URL.init(string:)) { Link(row.certificateFileName ?? "Open", destination: url) } else { Text(row.wipeCertificateRef ?? "—") }
                        }
                        TableColumn("") { row in
                            if store.can("assets.archive") {
                                Button("Undo") { runner.run { try await store.convex.call("mutation", "maintenance:undoDisposal", Args(values: ["disposalId": AnyEncodable(row.id)])); await reload() } }
                            }
                        }
                        .width(60)
                    }
                }
            }
            .toolbar {
                if store.can("assets.write") { ToolbarItem { Button("Open Repair", systemImage: "plus") { opening = true } } }
                if store.can("assets.archive") { ToolbarItem { Button("Record Disposal", systemImage: "trash") { disposing = true } } }
            }
            .sheet(isPresented: $opening) { OpenRepairSheet(assetId: nil) { Task { await reload() } } }
            .sheet(item: $closing) { record in CloseRepairSheet(record: record) { Task { await reload() } } }
            .sheet(isPresented: $disposing) { DisposeSheet(assetId: nil) { Task { await reload() } } }
        }
        .runnerAlerts(runner)
    }
}

/// Picks one asset by search, unless the sheet was opened from one.
private struct OneAssetField: View {
    @Environment(SessionStore.self) private var store
    @Binding var asset: AssetSummary?
    @State private var search = ""
    @State private var results: [AssetSummary] = []

    var body: some View {
        if let asset {
            LabeledContent("Asset") { HStack { Text("\(asset.assetTag) · \(asset.name)"); Button("Change") { self.asset = nil }.buttonStyle(.link) } }
        } else {
            TextField("Asset", text: $search, prompt: Text("Find by tag, name or serial"))
                .task(id: search) {
                    guard search.trimmed.count >= 2 else { results = []; return }
                    try? await Task.sleep(for: .milliseconds(250))
                    results = (try? await store.convex.assets(query: search, status: nil, includeArchived: false, cursor: nil).page) ?? []
                }
            ForEach(results.prefix(6)) { item in Button("\(item.assetTag) · \(item.name)") { asset = item }.buttonStyle(.link) }
        }
    }
}

struct OpenRepairSheet: View {
    @Environment(SessionStore.self) private var store
    let assetId: ConvexID?
    let done: () -> Void
    @State private var asset: AssetSummary?
    @State private var kind = "repair"
    @State private var title = ""
    @State private var vendor = ""
    @State private var reference = ""
    @State private var markInRepair = true
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Open Repair", action: "Open", disabled: (assetId == nil && asset == nil) || title.trimmed.isEmpty, runner: runner, submit: {
            var args = Args()
            args["assetId"] = assetId ?? asset?.id
            args["kind"] = kind
            args["title"] = title.trimmed
            args["vendor"] = vendor.blankAsNil
            args["reference"] = reference.blankAsNil
            args["markInRepair"] = markInRepair
            try await store.convex.call("mutation", "maintenance:open", args)
            done()
        }) {
            if assetId == nil { OneAssetField(asset: $asset) }
            Picker("Kind", selection: $kind) { ForEach(ModuleLabels.order.repairKinds, id: \.self) { Text(ModuleLabels.repairKinds[$0]!).tag($0) } }
            TextField("What's wrong", text: $title)
            TextField("Vendor", text: $vendor)
            TextField("Reference / RMA", text: $reference)
            Toggle("Set the asset to In repair until closed", isOn: $markInRepair)
        }
    }
}

struct CloseRepairSheet: View {
    @Environment(SessionStore.self) private var store
    let record: RepairRecord
    let done: () -> Void
    @State private var outcome = "done"
    @State private var resolution = ""
    @State private var cost = ""
    @State private var currency = "USD"
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Close \(record.title)", action: "Close", runner: runner, submit: {
            var args = Args()
            args["recordId"] = record.id
            args["outcome"] = outcome
            args["resolution"] = resolution.blankAsNil
            if let minor = Fmt.minor(from: cost) { args["costMinor"] = minor; args["currency"] = currency.trimmed.uppercased() }
            try await store.convex.call("mutation", "maintenance:close", args)
            done()
        }) {
            Picker("Outcome", selection: $outcome) {
                Text("Done").tag("done")
                Text("Cancelled").tag("cancelled")
            }
            .pickerStyle(.segmented)
            TextField("Resolution", text: $resolution, axis: .vertical)
            HStack {
                TextField("Cost", text: $cost)
                TextField("Currency", text: $currency, prompt: Text("USD")).labelsHidden().frame(width: 70)
            }
        }
    }
}

struct DisposeSheet: View {
    @Environment(SessionStore.self) private var store
    let assetId: ConvexID?
    let done: () -> Void
    @State private var asset: AssetSummary?
    @State private var method = "recycled"
    @State private var day = Date()
    @State private var vendor = ""
    @State private var wipe = "nist_purge"
    @State private var wipeRef = ""
    @State private var ewasteRef = ""
    @State private var certificate: URL?
    @State private var proceeds = ""
    @State private var currency = "USD"
    @State private var notes = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Record Disposal", action: "Dispose", disabled: (assetId == nil && asset == nil) || (wipe == "none" && notes.trimmed.isEmpty), width: 560, runner: runner, submit: {
            var args = Args()
            args["assetId"] = assetId ?? asset?.id
            args["method"] = method
            args["disposedDay"] = Fmt.dayString(day)
            args["vendor"] = vendor.blankAsNil
            args["wipeMethod"] = wipe
            args["wipeCertificateRef"] = wipeRef.blankAsNil
            args["ewasteCertificateRef"] = ewasteRef.blankAsNil
            if let certificate {
                struct U: Decodable { let uploadUrl: String }
                let upload: U = try await store.convex.mutation("maintenance:generateCertificateUploadUrl")
                let storageId = try await store.convex.uploadToStorage(upload.uploadUrl, data: try Data(contentsOf: certificate), contentType: MacFiles.contentType(of: certificate))
                args["certificateStorageId"] = storageId
                args["certificateFileName"] = certificate.lastPathComponent
            }
            if let minor = Fmt.minor(from: proceeds) { args["proceedsMinor"] = minor; args["currency"] = currency.trimmed.uppercased() }
            args["notes"] = notes.blankAsNil
            try await store.convex.call("mutation", "maintenance:dispose", args)
            done()
        }) {
            if assetId == nil { OneAssetField(asset: $asset) }
            Picker("Method", selection: $method) { ForEach(ModuleLabels.order.disposal, id: \.self) { Text(ModuleLabels.disposal[$0]!).tag($0) } }
            DatePicker("Day", selection: $day, displayedComponents: .date)
            TextField("Vendor", text: $vendor)
            Picker("Data wipe", selection: $wipe) { ForEach(ModuleLabels.order.wipe, id: \.self) { Text(ModuleLabels.wipe[$0]!).tag($0) } }
            TextField("Wipe certificate reference", text: $wipeRef)
            TextField("E-waste certificate reference", text: $ewasteRef)
            LabeledContent("Certificate file") {
                HStack {
                    Text(certificate?.lastPathComponent ?? "None")
                    Button("Choose…") { certificate = MacFiles.pick([.pdf, .image]) }
                }
            }
            HStack {
                TextField("Proceeds", text: $proceeds)
                TextField("Currency", text: $currency, prompt: Text("USD")).labelsHidden().frame(width: 70)
            }
            TextField(wipe == "none" ? "Why it was not wiped (required)" : "Notes", text: $notes, axis: .vertical)
        }
    }
}

// MARK: - Loaners

struct LoanersView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @State private var mine: [MyLoan] = []
    @State private var reserving: LoanerPool.Loaner?
    @State private var checkingOut: LoanerPool.Loaner?
    @State private var adding = false
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(load: { () async throws -> LoanerPool in try await store.convex.query("loaners:pool") }) { pool, reload in
            Table(pool.loaners) {
                TableColumn("Loaner") { row in RouteButton("\(row.assetTag) · \(row.name)", .asset(row.assetId)) }
                TableColumn("State") { row in StatusBadge(text: Fmt.title(row.state), tone: StatusBadge.tone(forStatus: row.state)) }.width(110)
                TableColumn("With / for") { row in
                    if let loan = row.current {
                        Text("\(loan.borrowerName) until \(Fmt.dateTime(loan.endAt))")
                    } else {
                        Text("—").foregroundStyle(.secondary)
                    }
                }
                TableColumn("Upcoming") { row in Text(row.upcoming.map { "\($0.borrowerName) \(Fmt.date($0.startAt))" }.joined(separator: ", ")).foregroundStyle(.secondary) }
                TableColumn("") { row in
                    HStack {
                        if row.state == "checked_out" || row.state == "overdue" {
                            if pool.canRunDesk {
                                Button("Check In") { runner.run { try await store.convex.call("mutation", "loaners:checkIn", Args(values: ["assetId": AnyEncodable(row.assetId)])); await reload() } }
                            }
                        } else {
                            Button("Reserve…") { reserving = row }
                            if pool.canRunDesk { Button("Check Out…") { checkingOut = row } }
                        }
                        if let loan = row.current ?? row.upcoming.first, loan.status == "reserved", loan.userId == pool.me.userId || pool.canRunDesk {
                            Button("Cancel") { runner.run { try await store.convex.call("mutation", "loaners:cancel", Args(values: ["loanId": AnyEncodable(loan.id)])); await reload() } }
                        }
                    }
                }
                .width(min: 220)
            }
            .contextMenu(forSelectionType: ConvexID.self) { ids in
                if pool.canManagePool, let id = ids.first {
                    Button("Remove from Pool") { runner.run { try await store.convex.call("mutation", "loaners:removeFromPool", Args(values: ["assetId": AnyEncodable(id)])); await reload() } }
                }
            }
            .overlay { if pool.loaners.isEmpty { ContentUnavailableView("No loaners", systemImage: "laptopcomputer", description: Text("Add devices to the loaner pool.")) } }
            .safeAreaInset(edge: .top, spacing: 0) {
                if !mine.isEmpty {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Your loans").font(.headline)
                        ForEach(mine) { loan in
                            HStack {
                                RouteButton("\(loan.assetTag) · \(loan.assetName)", .asset(loan.assetId))
                                Text(loan.status == "reserved" ? "reserved from \(Fmt.dateTime(loan.startAt))" : "due \(Fmt.dateTime(loan.endAt))")
                                    .foregroundStyle(loan.overdue ? .red : .secondary)
                                if loan.overdue { StatusBadge(text: "Overdue", tone: .bad) }
                            }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(12)
                    .background(.bar)
                }
            }
            .task(id: pool.loaners.count) {
                struct R: Decodable { let loans: [MyLoan] }
                mine = ((try? await store.convex.query("loaners:mine")) as R?)?.loans ?? []
            }
            .toolbar {
                if pool.canRunDesk {
                    ToolbarItem { Button("Loaner Desk", systemImage: "rectangle.and.hand.point.up.left") { navigator.open(.loanerDesk) } }
                }
                if pool.canManagePool {
                    ToolbarItem { Button("Add to Pool", systemImage: "plus") { adding = true } }
                }
            }
            .sheet(item: $reserving) { loaner in LoanSheet(loaner: loaner, checkOut: false, canChoosePerson: pool.canRunDesk) { Task { await reload() } } }
            .sheet(item: $checkingOut) { loaner in LoanSheet(loaner: loaner, checkOut: true, canChoosePerson: true) { Task { await reload() } } }
            .sheet(isPresented: $adding) {
                PickAssetsSheet(title: "Add loaners") { ids in
                    for id in ids { try await store.convex.call("mutation", "loaners:addToPool", Args(values: ["assetId": AnyEncodable(id)])) }
                    await reload()
                }
            }
        }
        .runnerAlerts(runner)
    }
}

private struct LoanSheet: View {
    @Environment(SessionStore.self) private var store
    let loaner: LoanerPool.Loaner
    let checkOut: Bool
    let canChoosePerson: Bool
    let done: () -> Void
    @State private var person: Recipient?
    @State private var start = Date()
    @State private var end = Date().addingTimeInterval(86_400 * 3)
    @State private var purpose = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "\(checkOut ? "Check Out" : "Reserve") \(loaner.assetTag)", action: checkOut ? "Check Out" : "Reserve", disabled: checkOut && person == nil, runner: runner, submit: {
            var args = Args()
            args["assetId"] = loaner.assetId
            if let person {
                if let userId = person.userId { args["userId"] = userId } else { args["personId"] = person.personId }
            }
            args["endAt"] = end.millis
            if checkOut {
                if let reserved = loaner.current, reserved.status == "reserved" { args["loanId"] = reserved.id }
                try await store.convex.call("mutation", "loaners:checkOut", args)
            } else {
                args["startAt"] = start.millis
                args["purpose"] = purpose.blankAsNil
                try await store.convex.call("mutation", "loaners:reserve", args)
            }
            done()
        }) {
            if canChoosePerson { RecipientField(title: checkOut ? "Borrower" : "For (blank = me)", selection: $person) }
            if !checkOut { DatePicker("From", selection: $start) }
            DatePicker("Until", selection: $end)
            if !checkOut { TextField("Purpose", text: $purpose) }
        }
    }
}

nonisolated struct MyLoan: Decodable, Identifiable {
    let id: ConvexID
    let assetId: ConvexID
    let assetTag: String
    let assetName: String
    let startAt: Double
    let endAt: Double
    let status: String
    let overdue: Bool
}

/// Check-out and check-in at a desk (web `/loaners/desk`): type or scan a loaner's tag, then hand it over or take it back.
struct LoanerDeskView: View {
    @Environment(SessionStore.self) private var store
    @State private var tag = ""
    @State private var lookup: Lookup?
    @State private var person: Recipient?
    @State private var due = Date().addingTimeInterval(86_400)
    @State private var notes = ""
    @State private var runner = ActionRunner()
    @FocusState private var tagFocused: Bool

    struct Loan: Decodable {
        let id: ConvexID
        let borrowerName: String
        let startAt: Double
        let endAt: Double
        let overdue: Bool
    }
    struct Lookup: Decodable {
        let found: Bool
        let assetId: ConvexID?
        let assetTag: String?
        let name: String?
        let out: Loan?
        let nextReservation: Loan?
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                PageHeader(title: "Loaner desk", subtitle: "Type or scan a loaner's tag to hand it over or take it back.")
                TextField("Asset tag", text: $tag, prompt: Text("Asset tag"))
                    .textFieldStyle(.roundedBorder)
                    .font(.title2.monospaced())
                    .focused($tagFocused)
                    .autocorrectionDisabled()
                if !tag.trimmed.isEmpty, let lookup, !lookup.found {
                    Text("No loaner with that tag.").foregroundStyle(.secondary)
                }
                if let lookup, lookup.found, let assetId = lookup.assetId {
                    Card {
                        Text(lookup.assetTag ?? "").font(.callout.monospaced()).foregroundStyle(.secondary)
                        Text(lookup.name ?? "").font(.title2.weight(.semibold))
                        if let out = lookup.out {
                            Text("Checked out to \(out.borrowerName), due \(Fmt.dateTime(out.endAt))\(out.overdue ? " (overdue)" : "").")
                                .foregroundStyle(out.overdue ? .red : .primary)
                            TextField("Condition notes", text: $notes, prompt: Text("Optional"))
                            Button {
                                act("Checked in.") {
                                    var args = Args()
                                    args["assetId"] = assetId
                                    args["notes"] = notes.blankAsNil
                                    try await store.convex.call("mutation", "loaners:checkIn", args)
                                }
                            } label: { Label("Check In", systemImage: "arrow.down.to.line").frame(maxWidth: .infinity) }
                                .controlSize(.extraLarge)
                                .buttonStyle(.borderedProminent)
                        } else if let next = lookup.nextReservation, next.startAt <= Date().timeIntervalSince1970 * 1000 + 3_600_000 {
                            Text("Reserved for \(next.borrowerName) until \(Fmt.dateTime(next.endAt)).")
                            Button {
                                act("Handed to \(next.borrowerName).") {
                                    try await store.convex.call("mutation", "loaners:checkOut", Args(values: ["loanId": AnyEncodable(next.id)]))
                                }
                            } label: { Label("Hand Over to \(next.borrowerName)", systemImage: "arrow.up.forward").frame(maxWidth: .infinity) }
                                .controlSize(.extraLarge)
                                .buttonStyle(.borderedProminent)
                        } else {
                            Form {
                                RecipientField(title: "Who is taking it", selection: $person)
                                DatePicker("Due back", selection: $due)
                            }
                            .formStyle(.columns)
                            if let next = lookup.nextReservation {
                                Text("Next reservation: \(next.borrowerName) from \(Fmt.dateTime(next.startAt)).").font(.caption).foregroundStyle(.secondary)
                            }
                            Button {
                                guard let person else { return }
                                act("Checked out to \(person.displayName).") {
                                    var args = Args()
                                    args["assetId"] = assetId
                                    if let userId = person.userId { args["userId"] = userId } else { args["personId"] = person.personId }
                                    args["endAt"] = due.millis
                                    try await store.convex.call("mutation", "loaners:checkOut", args)
                                }
                            } label: { Label("Check Out", systemImage: "arrow.up.forward").frame(maxWidth: .infinity) }
                                .controlSize(.extraLarge)
                                .buttonStyle(.borderedProminent)
                                .disabled(person == nil || runner.busy)
                        }
                    }
                }
            }
            .padding(24)
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
        }
        .navigationTitle("Loaner desk")
        .onAppear { tagFocused = true }
        .task(id: tag) {
            let term = tag.trimmed
            guard !term.isEmpty else { lookup = nil; return }
            try? await Task.sleep(for: .milliseconds(250))
            lookup = try? await store.convex.query("loaners:deskLookup", Args(values: ["assetTag": AnyEncodable(term)]))
        }
        .runnerAlerts(runner)
    }

    private func act(_ done: String, _ work: @escaping () async throws -> Void) {
        runner.run {
            try await work()
            runner.notice = done
            tag = ""
            person = nil
            notes = ""
            due = Date().addingTimeInterval(86_400)
            tagFocused = true
        }
    }
}

// MARK: - Onboarding and offboarding

struct LifecycleView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @State private var status = "open"
    @State private var templates = false
    @State private var starting = false
    @State private var selection: ConvexID?

    var body: some View {
        Group {
            if templates {
                LifecycleTemplatesView()
            } else {
                Loaded(id: status, load: { () async throws -> (rows: [ChecklistRow], canManage: Bool) in
                    struct R: Decodable { let checklists: [ChecklistRow]; let canManage: Bool }
                    let r: R = try await store.convex.query("lifecycle:list", Args(values: ["status": AnyEncodable(status)]))
                    return (r.checklists, r.canManage)
                }) { data, reload in
                    Table(data.rows, selection: $selection) {
                        TableColumn("Person") { Text($0.personName) }
                        TableColumn("Kind") { Text(Fmt.title($0.kind)) }.width(100)
                        TableColumn("Progress") { row in
                            HStack {
                                ProgressView(value: row.progress.total == 0 ? 0 : row.progress.done / row.progress.total).frame(width: 80)
                                Text("\(row.progress.done.whole)/\(row.progress.total.whole)").monospacedDigit()
                            }
                        }
                        .width(150)
                        TableColumn("Due") { Text(Fmt.day($0.dueDay)) }.width(110)
                        TableColumn("Started by") { Text(Fmt.title($0.trigger)) }.width(100)
                        TableColumn("Owner") { Text($0.ownerName ?? "—") }
                    }
                    .contextMenu(forSelectionType: ConvexID.self) { ids in
                        if let id = ids.first { OpenMenu(route: .checklist(id)) }
                    } primaryAction: { ids in
                        if let id = ids.first { navigator.open(.checklist(id)) }
                    }
                    .overlay { if data.rows.isEmpty { ContentUnavailableView("No checklists", systemImage: "checklist") } }
                    .sheet(isPresented: $starting) { StartChecklistSheet { id in Task { await reload() }; navigator.open(.checklist(id)) } }
                }
            }
        }
        .toolbar {
            ToolbarItem {
                Picker("", selection: $templates) {
                    Text("Checklists").tag(false)
                    Text("Templates").tag(true)
                }
                .pickerStyle(.segmented)
            }
            if !templates {
                ToolbarItem {
                    Picker("Status", selection: $status) {
                        Text("Open").tag("open")
                        Text("Done").tag("done")
                        Text("Cancelled").tag("cancelled")
                    }
                }
                if store.can("people.write") {
                    ToolbarItem { Button("Start Checklist", systemImage: "plus") { starting = true } }
                }
            }
        }
    }
}

private struct StartChecklistSheet: View {
    @Environment(SessionStore.self) private var store
    let started: (ConvexID) -> Void
    @State private var person: Recipient?
    @State private var kind = "onboarding"
    @State private var templates: [LifecycleTemplate] = []
    @State private var template: ConvexID?
    @State private var hasDue = false
    @State private var due = Date()
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Start Checklist", action: "Start", disabled: person?.personId == nil, runner: runner, submit: {
            var args = Args()
            args["personId"] = person?.personId
            args["kind"] = kind
            args["templateId"] = template
            args["dueDay"] = hasDue ? Fmt.dayString(due) : nil
            struct R: Decodable { let checklistId: ConvexID }
            let r: R = try await store.convex.mutation("lifecycle:start", args)
            started(r.checklistId)
        }) {
            RecipientField(title: "Person", selection: $person)
            if let person, person.personId == nil { Text("Checklists are for people in the directory.").foregroundStyle(.orange) }
            Picker("Kind", selection: $kind) {
                Text("Onboarding").tag("onboarding")
                Text("Offboarding").tag("offboarding")
            }
            .pickerStyle(.segmented)
            Picker("Template", selection: $template) {
                Text("Default").tag(ConvexID?.none)
                ForEach(templates.filter { $0.kind == kind }) { Text($0.name).tag(ConvexID?.some($0.id)) }
            }
            Toggle("Due date", isOn: $hasDue)
            if hasDue { DatePicker("Due", selection: $due, displayedComponents: .date) }
        }
        .task {
            struct R: Decodable { let templates: [LifecycleTemplate] }
            templates = ((try? await store.convex.query("lifecycle:listTemplates") as R)?.templates) ?? []
        }
    }
}

private struct LifecycleTemplatesView: View {
    @Environment(SessionStore.self) private var store
    @State private var editing: EditBox<LifecycleTemplate?>?
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(load: { () async throws -> (templates: [LifecycleTemplate], canManage: Bool) in
            struct R: Decodable { let templates: [LifecycleTemplate]; let canManage: Bool }
            let r: R = try await store.convex.query("lifecycle:listTemplates")
            return (r.templates, r.canManage)
        }) { data, reload in
            List {
                ForEach(["onboarding", "offboarding"], id: \.self) { kind in
                    Section(Fmt.title(kind)) {
                        ForEach(data.templates.filter { $0.kind == kind }) { template in
                            HStack {
                                VStack(alignment: .leading) {
                                    Text(template.name)
                                    Text("\(template.steps.count) steps\(template.autoStart ? " · starts automatically" : "")").font(.caption).foregroundStyle(.secondary)
                                }
                                Spacer()
                                if data.canManage {
                                    Button("Edit") { editing = EditBox(value: template) }
                                    Button("Archive") { runner.run { try await store.convex.call("mutation", "lifecycle:archiveTemplate", Args(values: ["templateId": AnyEncodable(template.id)])); await reload() } }
                                }
                            }
                        }
                    }
                }
                if data.canManage { Button("New Template", systemImage: "plus") { editing = EditBox(value: nil) } }
            }
            .sheet(item: $editing) { box in TemplateFormSheet(existing: box.value) { Task { await reload() } } }
        }
        .runnerAlerts(runner)
    }
}

private struct TemplateFormSheet: View {
    @Environment(SessionStore.self) private var store
    let existing: LifecycleTemplate?
    let saved: () -> Void
    @State private var name = ""
    @State private var kind = "onboarding"
    @State private var autoStart = false
    @State private var steps: [LifecycleTemplate.Step] = []
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: existing == nil ? "New Template" : "Edit Template", disabled: name.trimmed.isEmpty, width: 560, runner: runner, submit: {
            var args = Args()
            args["templateId"] = existing?.id
            args["kind"] = kind
            args["name"] = name.trimmed
            args["steps"] = steps.filter { !$0.title.trimmed.isEmpty }
            args["autoStart"] = autoStart
            try await store.convex.call("mutation", "lifecycle:saveTemplate", args)
            saved()
        }) {
            TextField("Name", text: $name)
            Picker("Kind", selection: $kind) {
                Text("Onboarding").tag("onboarding")
                Text("Offboarding").tag("offboarding")
            }
            .disabled(existing != nil)
            Toggle("Start automatically from directory sync", isOn: $autoStart)
            Section("Steps") {
                ForEach($steps, id: \.self) { $step in
                    HStack {
                        TextField("Step", text: $step.title)
                        Button { steps.removeAll { $0 == step } } label: { Image(systemName: "minus.circle") }.buttonStyle(.borderless)
                    }
                }
                Button("Add Step", systemImage: "plus") { steps.append(.init(title: "Step \(steps.count + 1)", description: nil)) }
            }
        }
        .onAppear {
            guard let e = existing else { return }
            name = e.name; kind = e.kind; autoStart = e.autoStart; steps = e.steps
        }
    }
}

struct ChecklistDetailPage: View {
    @Environment(SessionStore.self) private var store
    let id: ConvexID
    @State private var adding = false
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(id: id, load: { () async throws -> ChecklistDetail in try await store.convex.query("lifecycle:get", Args(values: ["checklistId": AnyEncodable(id)])) }) { detail, reload in
            let c = detail.checklist
            Form {
                Section {
                    LabeledContent("Person") { RouteButton(c.personName, .directoryPerson(c.personId)) }
                    Field("Email", c.personEmail)
                    Field("Title", [c.personTitle, c.personDepartment].compactMap { $0 }.joined(separator: " · "))
                    LabeledContent("Status") { StatusBadge(text: Fmt.title(c.status), tone: StatusBadge.tone(forStatus: c.status)) }
                    LabeledContent("Progress", value: "\(detail.progress.done.whole) of \(detail.progress.total.whole)")
                    LabeledContent("Due", value: Fmt.day(c.dueDay))
                    Field("Owner", c.ownerName)
                    LabeledContent("Started", value: "\(Fmt.dateTime(c.startedAt)) (\(Fmt.title(c.trigger)))")
                }
                Section("Tasks") {
                    ForEach(detail.tasks) { task in
                        Toggle(isOn: Binding(get: { task.done }, set: { done in
                            runner.run {
                                try await store.convex.call("mutation", "lifecycle:setTaskDone", Args(values: ["taskId": AnyEncodable(task.id), "done": AnyEncodable(done)]))
                                await reload()
                            }
                        })) {
                            VStack(alignment: .leading) {
                                Text(task.title)
                                if let d = task.description { Text(d).font(.caption).foregroundStyle(.secondary) }
                            }
                        }
                        .disabled(!detail.canManage || c.status != "open" || task.kind != "manual" && task.kind != "custom" && task.done)
                    }
                }
                if !detail.receipts.isEmpty {
                    Section("Return receipts") {
                        ForEach(detail.receipts) { r in
                            LabeledContent(r.number, value: "\(Fmt.date(r.issuedAt)) by \(r.issuedByName)\(r.email.map { " · emailed \($0) (\(r.emailStatus))" } ?? "")")
                        }
                    }
                }
            }
            .formStyle(.grouped)
            .navigationTitle("\(Fmt.title(c.kind)): \(c.personName)")
            .toolbar {
                if detail.canManage && c.status == "open" {
                    ToolbarItem { Button("Add Task", systemImage: "plus") { adding = true } }
                    ToolbarItem {
                        Menu {
                            if c.kind == "offboarding" && detail.licensesOn {
                                Button("Free License Seats") { runner.run { try await store.convex.call("mutation", "lifecycle:freeSeats", Args(values: ["checklistId": AnyEncodable(id)])); await reload() } }
                            }
                            if c.kind == "offboarding" && detail.returnable > 0 {
                                Button("Issue Return Receipt") { runner.run { try await store.convex.call("mutation", "lifecycle:issueReturnReceipt", Args(values: ["checklistId": AnyEncodable(id), "sendEmail": AnyEncodable(false)])); await reload() } }
                                Button("Issue and Email Return Receipt") { runner.run { try await store.convex.call("mutation", "lifecycle:issueReturnReceipt", Args(values: ["checklistId": AnyEncodable(id), "sendEmail": AnyEncodable(true)])); await reload() } }
                            }
                            Divider()
                            Button("Mark Done") { runner.run { try await store.convex.call("mutation", "lifecycle:close", Args(values: ["checklistId": AnyEncodable(id), "outcome": AnyEncodable("done")])); await reload() } }
                            Button("Cancel Checklist") { runner.run { try await store.convex.call("mutation", "lifecycle:close", Args(values: ["checklistId": AnyEncodable(id), "outcome": AnyEncodable("cancelled")])); await reload() } }
                        } label: { Label("More", systemImage: "ellipsis.circle") }
                    }
                }
            }
            .sheet(isPresented: $adding) {
                TextPromptSheet(title: "Add Task", label: "Task", action: "Add") { text in
                    try await store.convex.call("mutation", "lifecycle:addTask", Args(values: ["checklistId": AnyEncodable(id), "title": AnyEncodable(text)]))
                    await reload()
                }
            }
        }
        .runnerAlerts(runner)
    }
}

// MARK: - Module panels on an asset

/// Repairs and disposal, contracts, license seats and the loaner pool for one asset.
struct AssetModulesCards: View {
    @Environment(SessionStore.self) private var store
    @Environment(Reloader.self) private var reloader
    let assetId: ConvexID
    let reloadAsset: () async -> Void
    @State private var maintenance: AssetMaintenance?
    @State private var contracts: [ContractSummary] = []
    @State private var licenses: [Seat] = []
    @State private var opening = false
    @State private var closing: RepairRecord?
    @State private var disposing = false
    @State private var runner = ActionRunner()

    struct Seat: Decodable, Identifiable { let seatId: ConvexID; let licenseId: ConvexID; let name: String; let vendor: String?; var id: ConvexID { seatId } }

    var body: some View {
        Group {
            if let maintenance {
                Card(title: "Repairs", systemImage: "wrench.and.screwdriver") {
                    if maintenance.records.isEmpty { Text("No repairs.").foregroundStyle(.secondary) }
                    ForEach(maintenance.records) { r in
                        HStack {
                            Text(r.title)
                            StatusBadge(text: Fmt.title(r.status), tone: StatusBadge.tone(forStatus: r.status == "done" ? "done" : r.status == "open" ? "pending" : r.status))
                            Spacer()
                            Text(Fmt.date(r.openedAt)).foregroundStyle(.secondary)
                            if r.status == "open", maintenance.canRepair { Button("Close…") { closing = r } }
                        }
                    }
                    if let d = maintenance.disposal {
                        Label("Disposed \(Fmt.day(d.disposedDay)): \(ModuleLabels.disposal[d.method] ?? d.method), \(ModuleLabels.wipe[d.wipeMethod] ?? d.wipeMethod)", systemImage: "trash").foregroundStyle(.orange)
                        if maintenance.canDispose {
                            Button("Undo Disposal") { runner.run { try await store.convex.call("mutation", "maintenance:undoDisposal", Args(values: ["disposalId": AnyEncodable(d.id)])); await load(); await reloadAsset() } }
                        }
                    }
                    HStack {
                        if maintenance.canRepair { Button("Open Repair…") { opening = true } }
                        if maintenance.canDispose, maintenance.disposal == nil { Button("Record Disposal…") { disposing = true }.disabled(maintenance.assetHeld) }
                    }
                }
            }
            if !contracts.isEmpty {
                Card(title: "Contracts", systemImage: "signature") {
                    ForEach(contracts) { c in
                        HStack {
                            RouteButton(c.name, .contract(c.id))
                            Spacer()
                            Text("Ends \(Fmt.day(c.endDay))").foregroundStyle(.secondary)
                        }
                    }
                }
            }
            if !licenses.isEmpty {
                Card(title: "Licenses on this device", systemImage: "key") {
                    ForEach(licenses) { l in RouteButton(l.name, .license(l.licenseId)) }
                }
            }
        }
        .task(id: "\(assetId)|\(reloader.tick)") { await load() }
        .sheet(isPresented: $opening) { OpenRepairSheet(assetId: assetId) { Task { await load(); await reloadAsset() } } }
        .sheet(item: $closing) { r in CloseRepairSheet(record: r) { Task { await load(); await reloadAsset() } } }
        .sheet(isPresented: $disposing) { DisposeSheet(assetId: assetId) { Task { await load(); await reloadAsset() } } }
        .runnerAlerts(runner)
    }

    private func load() async {
        let args = Args(values: ["assetId": AnyEncodable(assetId)])
        if store.has("maintenance") { maintenance = try? await store.convex.query("maintenance:forAsset", args) }
        if store.has("contracts") {
            struct R: Decodable { let contracts: [ContractSummary] }
            contracts = ((try? await store.convex.query("contracts:forAsset", args)) as R?)?.contracts ?? []
        }
        if store.has("licenses") {
            struct R: Decodable { let licenses: [Seat] }
            licenses = ((try? await store.convex.query("licenses:forHolder", args)) as R?)?.licenses ?? []
        }
    }
}
