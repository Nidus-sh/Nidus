import SwiftUI

/// Account holders and directory people in one list (`people:searchRecipients`).
struct PeopleListView: View {
    @Environment(SessionStore.self) private var store
    @State private var showHidden = false
    @State private var result: RecipientSearch?
    @State private var error: String?
    @State private var stats: PeopleStats?

    var body: some View {
        List {
            if let stats {
                Section {
                    HStack {
                        StatTile(title: "Accounts", value: stats.total)
                        StatTile(title: "Offboarding", value: stats.offboarding)
                        StatTile(title: "Holding gear", value: stats.holding)
                    }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                }
            }
            ErrorSection(message: error)
            ForEach(result?.recipients ?? []) { person in
                RouteLink(route(for: person)) {
                    PersonRow(name: person.displayName, detail: person.detail ?? person.email, directoryOnly: person.isDirectoryOnly)
                }
            }
            if result?.more == true {
                Text("Showing the first 100. Use Search to find someone else.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
        .overlay {
            if result == nil, error == nil {
                ProgressView()
            } else if result?.recipients.isEmpty == true {
                ContentUnavailableView("No people", systemImage: "person.2")
            }
        }
        .navigationTitle("People")
        .toolbar {
            if store.has("receipts") {
                ToolbarItem(placement: .topBarTrailing) {
                    RouteLink(Route.screen(.receipts)) { Label("Receipts", systemImage: "signature") }
                }
            }
            if result?.hidingUnlicensed == true || showHidden {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu("Filter", systemImage: "line.3.horizontal.decrease") {
                        Toggle("Show unlicensed", isOn: $showHidden)
                    }
                }
            }
        }
        .task(id: showHidden) {
            await load()
        }
        .refreshable { await load() }
        .task { stats = try? await store.convex.peopleStats() }
    }

    private func route(for person: Recipient) -> Route {
        if let userId = person.userId {
            .account(userId: userId, name: person.displayName, personId: person.personId)
        } else {
            .directoryPerson(personId: person.personId ?? "", name: person.displayName)
        }
    }

    private func load() async {
        do {
            result = try await store.convex.recipients("", limit: 100, showHidden: showHidden)
            error = nil
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct PersonDetailView: View {
    enum Subject: Hashable {
        case account(ConvexID)
        case directory(ConvexID)
    }

    @Environment(Router.self) private var router

    @Environment(SessionStore.self) private var store
    let subject: Subject
    let name: String
    var personId: ConvexID?
    @State private var directory: DirectoryPersonDetail?
    @State private var editingField: (key: String, label: String)?
    @State private var fieldText = ""
    @State private var choosingManager = false
    @State private var runner = FormRunner()

    private struct Holdings {
        var person: AccountPerson?
        var current: [HeldAsset]
        var history: [HeldAsset]
        var stock: [IssuedStock]
        var hasAccount: Bool
    }

    @State private var state: Loadable<Holdings> = .loading

    var body: some View {
        LoadableView(state: state, retry: load) { data in
            List {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(data.person?.displayName ?? name).font(.title2.bold())
                        if let title = data.person?.jobTitle { Text(title).foregroundStyle(.secondary) }
                        if let department = data.person?.department { Text(department).foregroundStyle(.secondary) }
                    }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 8, leading: 4, bottom: 8, trailing: 4))
                }
                ErrorSection(message: runner.error)
                Section {
                    if let email = data.person?.email ?? data.person?.userPrincipalName ?? directory?.person.mail ?? directory?.person.userPrincipalName {
                        LabeledContent("Email") {
                            Link(email, destination: URL(string: "mailto:\(email)")!)
                        }
                    }
                    if let lifecycle = data.person?.lifecycle, case let .account(userId) = subject {
                        if store.can("assets.assign") {
                            Picker("Status", selection: Binding(get: { lifecycle }, set: { next in
                                Task { if await runner.run({ try await store.convex.setLifecycle(userId, next) }) { await load() } }
                            })) {
                                Text("Active").tag("active")
                                Text("Offboarding").tag("offboarding")
                                Text("Offboarded").tag("offboarded")
                            }
                        } else {
                            LabeledContent("Status", value: lifecycle.capitalized)
                        }
                    }
                    LabeledContent("Nidus sign-in", value: data.hasAccount ? "Yes" : "No (directory only)")
                }

                if let directory {
                    directorySection(directory)
                }

                Section("Holding (\(data.current.count))") {
                    if data.current.isEmpty {
                        Text("No equipment").foregroundStyle(.secondary)
                    }
                    ForEach(data.current) { row in
                        RouteLink(Route.asset(row.assetId)) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(row.assetName)
                                HStack(spacing: 6) {
                                    Text(row.assetTag).monospaced()
                                    Text("· since \(row.assignedAt.date.formatted(date: .abbreviated, time: .omitted))")
                                    if !row.handoffComplete, data.hasAccount { Text("· unsigned").foregroundStyle(.orange) }
                                }
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            }
                        }
                    }
                }

                if !data.stock.isEmpty {
                    Section("Stock issued") {
                        ForEach(data.stock) { row in
                            RouteLink(Route.stock(row.stockItemId)) {
                                LabeledContent {
                                    Text("\(row.quantity.whole) \(row.unit)")
                                } label: {
                                    Text(row.name)
                                    Text(row.createdAt.date.formatted(date: .abbreviated, time: .omitted))
                                }
                            }
                        }
                    }
                }

                PersonReceiptsSection(target: receiptTarget, name: data.person?.displayName ?? name)

                let past = data.history.filter { $0.status != "active" }
                if !past.isEmpty {
                    Section("Returned") {
                        ForEach(past) { row in
                            RouteLink(Route.asset(row.assetId)) {
                                LabeledContent {
                                    if let returned = row.returnedAt {
                                        Text(returned.date.formatted(date: .abbreviated, time: .omitted))
                                    }
                                } label: {
                                    Text(row.assetName)
                                    Text(row.assetTag).monospaced()
                                }
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle(state.value?.person?.displayName ?? name)
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
        .alert(editingField?.label ?? "", isPresented: Binding(get: { editingField != nil }, set: { if !$0 { editingField = nil } })) {
            TextField(editingField?.label ?? "", text: $fieldText)
            Button("Save") {
                guard let field = editingField, let personId else { return }
                Task { await saveField(personId, field.key, fieldText) }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Saved in Nidus. Directory sync won't overwrite it until you reset it.")
        }
        .sheet(isPresented: $choosingManager) {
            NavigationStack {
                ManagerPicker { manager in
                    choosingManager = false
                    if let personId { Task { await saveField(personId, "managerEntraId", manager?.id ?? "") } }
                }
                .avoidsDuoKeyboard()
            }
        }
    }

    private var receiptTarget: ReceiptTarget {
        switch subject {
        case let .account(userId): ReceiptTarget(userId: userId, personId: personId)
        case let .directory(id): ReceiptTarget(personId: id)
        }
    }

    @ViewBuilder
    private func directorySection(_ detail: DirectoryPersonDetail) -> some View {
        let person = detail.person
        Section {
            fieldRow("Name", "displayName", person.displayName, detail)
            fieldRow("Job title", "jobTitle", person.jobTitle, detail)
            fieldRow("Department", "department", person.department, detail)
            fieldRow("Office", "officeLocation", person.officeLocation, detail)
            if detail.syncCostCenter { fieldRow("Cost center", "costCenter", person.costCenter, detail) }
            HStack {
                if let manager = person.manager {
                    RouteLink(Route.directoryPerson(personId: manager.id, name: manager.displayName)) {
                        LabeledContent("Manager", value: manager.displayName)
                    }
                } else {
                    LabeledContent("Manager", value: "—")
                }
                if detail.canEdit {
                    Button("Change manager", systemImage: "pencil") { choosingManager = true }
                        .labelStyle(.iconOnly).buttonStyle(.borderless)
                }
            }
            if let id = person.employeeId { LabeledContent("Employee ID", value: id) }
            if let place = [person.city, person.country].compactMap({ $0 }).joined(separator: ", ").nilIfBlank {
                LabeledContent("Location", value: place)
            }
            LabeledContent("Directory status", value: person.status.capitalized + (person.unlicensed ? " · unlicensed" : ""))
        } header: {
            Text("Directory")
        } footer: {
            if detail.canEdit { Text("Tap a field to change it in Nidus. Edited fields can be reset to the directory value.") }
        }
        if !detail.directReports.isEmpty {
            Section("Direct reports") {
                ForEach(detail.directReports) { report in
                    RouteLink(Route.directoryPerson(personId: report.id, name: report.displayName)) { Text(report.displayName) }
                }
            }
        }
    }

    @ViewBuilder
    private func fieldRow(_ label: String, _ key: String, _ value: String?, _ detail: DirectoryPersonDetail) -> some View {
        let override = detail.overrides[key]
        Button {
            guard detail.canEdit else { return }
            fieldText = value ?? ""
            editingField = (key, label)
        } label: {
            LabeledContent {
                Text(value ?? "—")
            } label: {
                Text(label)
                if let override {
                    Text("Edited\(override.editedBy.map { " by \($0)" } ?? "") · directory: \(override.directoryValue ?? "empty")")
                }
            }
        }
        .tint(.primary)
        .swipeActions {
            if override != nil, detail.canEdit, let personId {
                Button("Reset") { Task { await resetField(personId, key) } }.tint(.orange)
            }
        }
    }

    private func saveField(_ personId: ConvexID, _ key: String, _ value: String) async {
        if await runner.run({ try await store.convex.editDirectoryField(personId, field: key, value: value) }) { await load() }
    }

    private func resetField(_ personId: ConvexID, _ key: String) async {
        if await runner.run({ try await store.convex.editDirectoryField(personId, field: key, value: nil) }) { await load() }
    }

    private func load() async {
        if let personId { directory = try? await store.convex.directoryPerson(personId) }
        do {
            switch subject {
            case let .account(userId):
                let result = try await store.convex.accountHoldings(userId)
                state = .loaded(Holdings(person: result.person, current: result.currentAssets, history: result.history, stock: result.stockIssued, hasAccount: true))
                router.recents.remember(RecentItem(kind: .account, recordId: userId, title: result.person.displayName, subtitle: result.person.email ?? result.person.jobTitle, personId: personId))
            case let .directory(personId):
                let result = try await store.convex.directoryHoldings(personId)
                state = .loaded(Holdings(person: nil, current: result.currentAssets, history: result.history, stock: result.stockIssued, hasAccount: result.hasAccount))
                router.recents.remember(RecentItem(kind: .directoryPerson, recordId: personId, title: directory?.person.displayName ?? name, subtitle: directory?.person.jobTitle))
            }
        } catch {
            if state.value == nil { state = .failed(error.localizedDescription) }
        }
    }
}

struct StatTile: View {
    let title: String
    let value: Double
    @Environment(\.brand) private var brand

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value.whole).font(.title3.bold()).foregroundStyle(brand.highlight)
            Text(title).font(.caption).foregroundStyle(.secondary).lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
        .glassEffect(.regular, in: .rect(cornerRadius: 14))
    }
}

struct ManagerPicker: View {
    @Environment(SessionStore.self) private var store
    var pick: (DirectoryPersonDetail.Report?) -> Void
    @State private var search = ""
    @State private var results: [DirectoryPersonDetail.Report] = []

    var body: some View {
        List {
            Button("No manager") { pick(nil) }
            ForEach(results) { person in
                Button(person.displayName) { pick(person) }.tint(.primary)
            }
        }
        .navigationTitle("Manager")
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Name")
        .task(id: search) {
            try? await Task.sleep(for: .milliseconds(250))
            results = (try? await store.convex.searchDirectory(search)) ?? []
        }
    }
}
