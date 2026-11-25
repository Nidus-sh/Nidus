import AppKit
import SwiftUI
import UniformTypeIdentifiers

// Projects, mileage, time, vehicles and approvals (#86–#96).

// MARK: - Models the iOS app does not use

nonisolated struct ProjectCosts: Decodable {
    struct Line: Decodable, Identifiable { let source: String; let currency: String; let amountMinor: Double; let count: Double; let missing: Double; var id: String { source + currency } }
    struct Total: Decodable, Identifiable { let currency: String; let amountMinor: Double; var id: String { currency } }
    struct Budget: Decodable { let amountMinor: Double; let currency: String }
    let lines: [Line]
    let totals: [Total]
    let budget: Budget?
    let remainingMinor: Double?
}

nonisolated struct VehicleSummary: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let name: String
    let plate: String?
    let make: String?
    let model: String?
    let year: Double?
    let ownership: String
    let driverUserId: ConvexID?
    let driverName: String?
    let assetId: ConvexID?
    let odometer: Double?
    let unit: String
    let isArchived: Bool
    var assetTag: String?
    var serviceIntervalDistance: Double?
    var serviceIntervalMonths: Double?
    var lastServiceOdometer: Double?
    var lastServiceDay: String?
    var notes: String?
}

nonisolated struct VehicleDetail: Decodable {
    let vehicle: VehicleSummary
    let serviceDue: Bool
    let serviceReason: String?
    let tripCount: Double
    let totalDistance: Double
    let canManage: Bool
}

nonisolated struct MileageStatement: Decodable {
    let company: String
    let person: String
    let from: String
    let to: String
    let unit: String
    let unitLabel: String
    let trips: [Trip]
    let totals: TripTotals
    let excluded: Double
    let generatedAt: Double
}

private func tone(_ status: EntryStatus) -> StatusBadge.Tone {
    switch status {
    case .draft: .neutral
    case .submitted: .warn
    case .approved, .paid: .good
    case .rejected: .bad
    }
}

/// The first and last day of the month containing `date`.
private func monthRange(_ date: Date) -> (from: String, to: String) {
    let calendar = Calendar.current
    let start = calendar.date(from: calendar.dateComponents([.year, .month], from: date))!
    let end = calendar.date(byAdding: DateComponents(month: 1, day: -1), to: start)!
    return (Fmt.dayString(start), Fmt.dayString(end))
}

// MARK: - Projects

struct ProjectsView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @State private var search = ""
    @State private var openOnly = true
    @State private var mine = false
    @State private var creating = false
    @State private var selection: ConvexID?

    var body: some View {
        Loaded(id: "\(search)|\(openOnly)|\(mine)", load: { try await store.convex.projects(search: search.blankAsNil, openOnly: openOnly, mine: mine) }) { list, reload in
            Table(list.projects, selection: $selection) {
                TableColumn("Project") { row in
                    HStack {
                        Text(row.name)
                        if let code = row.code { Text(code).monospaced().foregroundStyle(.secondary) }
                    }
                }
                TableColumn("Status") { StatusBadge(text: $0.status.label, tone: StatusBadge.tone(forStatus: $0.status.rawValue)) }.width(90)
                TableColumn("Owner") { Text($0.ownerName ?? "—") }
                TableColumn("Due") { Text(Fmt.day($0.dueDay)) }.width(110)
                TableColumn("Open tasks") { Text(Fmt.number($0.openTasks)) }.width(80)
            }
            .contextMenu(forSelectionType: ConvexID.self) { ids in
                if let id = ids.first { OpenMenu(route: .project(id)) }
            } primaryAction: { ids in
                if let id = ids.first { navigator.open(.project(id)) }
            }
            .overlay { if list.projects.isEmpty { ContentUnavailableView("No projects", systemImage: "folder") } }
            .toolbar {
                if list.canCreate {
                    ToolbarItem { Button("New Project", systemImage: "plus") { creating = true }.keyboardShortcut("n", modifiers: .command) }
                }
            }
            .sheet(isPresented: $creating) { ProjectFormSheet(existing: nil) { id in Task { await reload() }; if let id { navigator.open(.project(id)) } } }
        }
        .searchable(text: $search, prompt: "Name or code")
        .toolbar {
            ToolbarItem { FilterToggle(title: "Open only", systemImage: "line.3.horizontal.decrease.circle", isOn: $openOnly) }
            ToolbarItem { FilterToggle(title: "Mine only", systemImage: "person", isOn: $mine) }
        }
    }
}

struct ProjectFormSheet: View {
    @Environment(SessionStore.self) private var store
    let existing: ProjectDetail?
    let saved: (ConvexID?) -> Void
    @State private var name = ""
    @State private var code = ""
    @State private var description = ""
    @State private var status: ProjectStatus = .planned
    @State private var hasStart = false
    @State private var start = Date()
    @State private var hasDue = false
    @State private var due = Date()
    @State private var costCenter = ""
    @State private var budget = ""
    @State private var currency = "USD"
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: existing == nil ? "New Project" : "Edit Project", disabled: name.trimmed.isEmpty, runner: runner, submit: {
            var args = Args()
            args["name"] = name.trimmed
            args["code"] = code.blankAsNil
            args["description"] = description.blankAsNil
            args["status"] = status.rawValue
            args["members"] = [String]()
            args["startDay"] = hasStart ? Fmt.dayString(start) : nil
            args["dueDay"] = hasDue ? Fmt.dayString(due) : nil
            args["costCenter"] = costCenter.blankAsNil
            args["locationIds"] = existing?.locations.map(\.id) ?? []
            if let minor = Fmt.minor(from: budget) { args["budgetMinor"] = minor; args["budgetCurrency"] = currency.trimmed.uppercased() }
            if let existing {
                args["projectId"] = existing.project.id
                try await store.convex.call("mutation", "projects:update", args)
                saved(existing.project.id)
            } else {
                struct R: Decodable { let projectId: ConvexID }
                let r: R = try await store.convex.mutation("projects:create", args)
                saved(r.projectId)
            }
        }) {
            TextField("Name", text: $name)
            TextField("Code", text: $code)
            TextField("Description", text: $description, axis: .vertical)
            Picker("Status", selection: $status) { ForEach(ProjectStatus.allCases) { Text($0.label).tag($0) } }
            Toggle("Start date", isOn: $hasStart)
            if hasStart { DatePicker("Starts", selection: $start, displayedComponents: .date) }
            Toggle("Due date", isOn: $hasDue)
            if hasDue { DatePicker("Due", selection: $due, displayedComponents: .date) }
            TextField("Cost center", text: $costCenter)
            HStack {
                TextField("Budget", text: $budget)
                TextField("Currency", text: $currency, prompt: Text("USD")).labelsHidden().frame(width: 70)
            }
        }
        .onAppear {
            guard let p = existing?.project else { return }
            name = p.name; code = p.code ?? ""; description = p.description ?? ""; status = p.status
            if let d = p.startDay.flatMap(Fmt.dayFormatter.date(from:)) { hasStart = true; start = d }
            if let d = p.dueDay.flatMap(Fmt.dayFormatter.date(from:)) { hasDue = true; due = d }
            costCenter = p.costCenter ?? ""
            budget = Fmt.major(p.budgetMinor); currency = p.budgetCurrency ?? "USD"
        }
    }
}

struct ProjectDetailPage: View {
    @Environment(SessionStore.self) private var store
    let id: ConvexID
    @State private var editing = false
    @State private var addingTask = false
    @State private var linking = false
    /// "invoice" or "ticket" while that link sheet is open.
    @State private var linkingKind: String?
    @State private var runner = ActionRunner()

    private struct Data {
        var detail: ProjectDetail
        var tasks: ProjectTasks?
        var links: ProjectLinks
        var costs: ProjectCosts?
    }

    var body: some View {
        Loaded(id: id, load: {
            let detail = try await store.convex.project(id)
            async let tasks = detail.features.contains("projectTasks") ? (try? await store.convex.projectTasks(id)) : nil
            async let links = store.convex.projectLinks(id)
            async let costs: ProjectCosts? = detail.features.contains("projectCosts") ? (try? await store.convex.query("projects:costs", Args(values: ["projectId": AnyEncodable(id)]))) : nil
            return try await Data(detail: detail, tasks: tasks, links: links, costs: costs)
        }) { data, reload in
            let p = data.detail.project
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(p.name).font(.largeTitle.weight(.semibold))
                        HStack {
                            if let code = p.code { Text(code).monospaced().foregroundStyle(.secondary) }
                            StatusBadge(text: p.status.label, tone: StatusBadge.tone(forStatus: p.status.rawValue))
                            if p.isArchived { StatusBadge(text: "Archived") }
                        }
                        if let d = p.description { Text(d).padding(.top, 4) }
                    }
                    HStack(alignment: .top, spacing: 16) {
                        VStack(spacing: 16) {
                            if let tasks = data.tasks {
                                Card(title: "Tasks", systemImage: "checklist") {
                                    if tasks.tasks.isEmpty { Text("No tasks yet.").foregroundStyle(.secondary) }
                                    ForEach(tasks.tasks) { task in
                                        HStack {
                                            Toggle(isOn: Binding(get: { task.done }, set: { done in
                                                runner.run { try await store.convex.setTaskDone(task.id, done: done); await reload() }
                                            })) {
                                                Text(task.title).strikethrough(task.done)
                                            }
                                            .disabled(!tasks.canEdit && !task.mine)
                                            Spacer()
                                            if let who = task.assigneeName { Text(who).foregroundStyle(.secondary) }
                                            if let due = task.dueDay { Text(Fmt.day(due)).foregroundStyle(.secondary) }
                                            if tasks.canEdit {
                                                Menu {
                                                    Button("Move Up") { runner.run { try await store.convex.call("mutation", "projects:moveTask", Args(values: ["taskId": AnyEncodable(task.id), "direction": AnyEncodable("up")])); await reload() } }
                                                    Button("Move Down") { runner.run { try await store.convex.call("mutation", "projects:moveTask", Args(values: ["taskId": AnyEncodable(task.id), "direction": AnyEncodable("down")])); await reload() } }
                                                    Button("Delete", role: .destructive) { runner.run { try await store.convex.call("mutation", "projects:removeTask", Args(values: ["taskId": AnyEncodable(task.id)])); await reload() } }
                                                } label: { Image(systemName: "ellipsis") }
                                                .menuStyle(.borderlessButton).fixedSize()
                                            }
                                        }
                                    }
                                    if tasks.canEdit { Button("Add Task", systemImage: "plus") { addingTask = true } }
                                }
                            }
                            Card(title: "Linked assets", systemImage: "shippingbox") {
                                if data.links.assets.isEmpty { Text("None").foregroundStyle(.secondary) }
                                ForEach(data.links.assets) { link in
                                    HStack {
                                        RouteButton("\(link.assetTag) · \(link.name)", .asset(link.assetId))
                                        Text(Fmt.title(link.role)).foregroundStyle(.secondary)
                                        Spacer()
                                        if data.detail.canEdit {
                                            Button("Unlink") { runner.run { try await store.convex.call("mutation", "projects:unlink", Args(values: ["linkId": AnyEncodable(link.linkId)])); await reload() } }
                                        }
                                    }
                                }
                            }
                            if data.links.can?.invoices == true, !data.links.invoices.isEmpty || data.detail.canEdit {
                                Card(title: "Linked invoices", systemImage: "doc.text") {
                                    if data.links.invoices.isEmpty { Text("None").foregroundStyle(.secondary) }
                                    ForEach(data.links.invoices) { link in
                                        HStack {
                                            RouteButton(link.invoiceNumber ?? link.fileName, .invoice(link.invoiceId))
                                            if let vendor = link.vendor { Text(vendor).foregroundStyle(.secondary) }
                                            Spacer()
                                            if link.amountMinor != nil { Text(Fmt.money(link.amountMinor, link.currency)).monospacedDigit().foregroundStyle(.secondary) }
                                            if data.detail.canEdit {
                                                Button("Unlink") { runner.run { try await store.convex.call("mutation", "projects:unlink", Args(values: ["linkId": AnyEncodable(link.linkId)])); await reload() } }
                                            }
                                        }
                                    }
                                }
                            }
                            if data.links.can?.tickets == true, !data.links.tickets.isEmpty || data.detail.canEdit {
                                Card(title: "Support tickets", systemImage: "lifepreserver") {
                                    if data.links.tickets.isEmpty { Text("None").foregroundStyle(.secondary) }
                                    ForEach(data.links.tickets) { link in
                                        HStack {
                                            if let url = link.url.flatMap(URL.init(string:)) {
                                                Link("#\(link.freshdeskTicketId) \(link.subject)", destination: url)
                                            } else {
                                                Text("#\(link.freshdeskTicketId) \(link.subject)")
                                            }
                                            Spacer()
                                            StatusBadge(text: Fmt.title(link.status))
                                            if data.detail.canEdit {
                                                Button("Unlink") { runner.run { try await store.convex.call("mutation", "projects:unlink", Args(values: ["linkId": AnyEncodable(link.linkId)])); await reload() } }
                                            }
                                        }
                                    }
                                }
                            }
                            if !data.links.stock.isEmpty {
                                Card(title: "Stock used", systemImage: "archivebox") {
                                    ForEach(data.links.stock) { s in
                                        LabeledContent("\(s.sku) · \(s.name)", value: "\(Fmt.number(s.quantity)) \(s.unit)")
                                    }
                                }
                            }
                        }
                        VStack(spacing: 16) {
                            Card(title: "Details", systemImage: "info.circle") {
                                Form {
                                    Field("Owner", p.ownerName)
                                    LabeledContent("Dates", value: "\(Fmt.day(p.startDay)) – \(Fmt.day(p.dueDay))")
                                    Field("Cost center", p.costCenter)
                                    if let budget = p.budgetMinor { LabeledContent("Budget", value: Fmt.money(budget, p.budgetCurrency)) }
                                    Field("Members", data.detail.members.map(\.name).joined(separator: ", "))
                                    Field("Locations", data.detail.locations.map(\.name).joined(separator: ", "))
                                }
                                .formStyle(.columns)
                            }
                            if let costs = data.costs {
                                Card(title: "Costs", systemImage: "banknote") {
                                    ForEach(costs.lines) { line in
                                        LabeledContent("\(Fmt.title(line.source)) (\(line.count.whole))", value: Fmt.money(line.amountMinor, line.currency))
                                    }
                                    Divider()
                                    ForEach(costs.totals) { LabeledContent("Total", value: Fmt.money($0.amountMinor, $0.currency)) }
                                    if let remaining = costs.remainingMinor, let budget = costs.budget {
                                        LabeledContent("Remaining", value: Fmt.money(remaining, budget.currency)).foregroundStyle(remaining < 0 ? .red : .primary)
                                    }
                                }
                            }
                        }
                        .frame(width: 320)
                    }
                }
                .padding(24)
            }
            .navigationTitle(p.name)
            .toolbar {
                if data.detail.canEdit {
                    ToolbarItem {
                        Menu("Status") {
                            ForEach(ProjectStatus.allCases) { status in
                                Button(status.label) { runner.run { try await store.convex.setProjectStatus(id, status); await reload() } }.disabled(status == p.status)
                            }
                        }
                    }
                    ToolbarItem {
                        Menu {
                            Button("Assets…") { linking = true }
                            if data.links.can?.invoices == true { Button("Invoice…") { linkingKind = "invoice" } }
                            if data.links.can?.tickets == true { Button("Support Ticket…") { linkingKind = "ticket" } }
                        } label: { Label("Link", systemImage: "link") }
                    }
                    ToolbarItem { Button("Edit", systemImage: "pencil") { editing = true } }
                    ToolbarItem {
                        Button(p.isArchived ? "Restore" : "Archive", systemImage: "archivebox") {
                            runner.run { try await store.convex.call("mutation", "projects:setArchived", Args(values: ["projectId": AnyEncodable(id), "archived": AnyEncodable(!p.isArchived)])); await reload() }
                        }
                    }
                }
            }
            .sheet(isPresented: $editing) { ProjectFormSheet(existing: data.detail) { _ in Task { await reload() } } }
            .sheet(isPresented: $addingTask) { TaskFormSheet(projectId: id) { Task { await reload() } } }
            .sheet(isPresented: $linking) {
                PickAssetsSheet(title: "Link assets to \(p.name)") { ids in
                    for asset in ids { try await store.convex.linkAssetToProject(id, assetId: asset) }
                    await reload()
                }
            }
            .sheet(item: Binding(get: { linkingKind.map { EditBox(value: $0) } }, set: { linkingKind = $0?.value })) { box in
                LinkRecordToProjectSheet(projectId: id, kind: box.value) { Task { await reload() } }
            }
        }
        .runnerAlerts(runner)
    }
}

/// Link an invoice or a support ticket to a project (`projects:link`).
private struct LinkRecordToProjectSheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let projectId: ConvexID
    let kind: String
    let done: () -> Void
    @State private var search = ""
    @State private var options: [Option] = []
    @State private var runner = ActionRunner()

    struct Option: Identifiable { let id: ConvexID; let title: String; let detail: String }

    var body: some View {
        FormSheet(title: kind == "invoice" ? "Link an Invoice" : "Link a Support Ticket", action: "Close", runner: runner, submit: {}) {
            TextField("Search", text: $search, prompt: Text(kind == "invoice" ? "Invoice number or vendor" : "Subject or ticket number"))
            if options.isEmpty {
                Text(search.trimmed.isEmpty && kind == "invoice" ? "Type to search invoices." : "Nothing found.").foregroundStyle(.secondary)
            }
            ForEach(options) { option in
                HStack {
                    VStack(alignment: .leading) {
                        Text(option.title)
                        Text(option.detail).font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button("Link") {
                        runner.run {
                            var args = Args()
                            args["projectId"] = projectId
                            args["kind"] = kind
                            args["targetId"] = option.id
                            try await store.convex.call("mutation", "projects:link", args)
                            done()
                            dismiss()
                        }
                    }
                }
            }
        }
        .task(id: search) {
            try? await Task.sleep(for: .milliseconds(search.isEmpty ? 0 : 250))
            if kind == "invoice" {
                guard !search.trimmed.isEmpty else { options = []; return }
                options = ((try? await store.convex.invoices(search.trimmed)) ?? []).prefix(20).map {
                    Option(id: $0.id, title: $0.invoiceNumber ?? $0.fileName, detail: $0.vendor ?? $0.fileName)
                }
            } else {
                struct Ticket: Decodable { let id: ConvexID; let number: String; let subject: String; let status: String }
                struct R: Decodable { let tickets: [Ticket] }
                let r: R? = try? await store.convex.query("projects:ticketOptions", Args(values: ["search": AnyEncodable(search.trimmed)]))
                options = (r?.tickets ?? []).map { Option(id: $0.id, title: "#\($0.number)", detail: "\($0.subject) · \(Fmt.title($0.status))") }
            }
        }
    }
}

private struct TaskFormSheet: View {
    @Environment(SessionStore.self) private var store
    let projectId: ConvexID
    let done: () -> Void
    @State private var title = ""
    @State private var notes = ""
    @State private var assignee: Recipient?
    @State private var hasDue = false
    @State private var due = Date()
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Add Task", action: "Add", disabled: title.trimmed.isEmpty, runner: runner, submit: {
            var args = Args()
            args["projectId"] = projectId
            args["title"] = title.trimmed
            args["notes"] = notes.blankAsNil
            if let assignee { if let u = assignee.userId { args["assigneeUserId"] = u } else { args["assigneePersonId"] = assignee.personId } }
            args["dueDay"] = hasDue ? Fmt.dayString(due) : nil
            try await store.convex.call("mutation", "projects:addTask", args)
            done()
        }) {
            TextField("Task", text: $title)
            TextField("Notes", text: $notes, axis: .vertical)
            RecipientField(title: "Assigned to", selection: $assignee)
            Toggle("Due date", isOn: $hasDue)
            if hasDue { DatePicker("Due", selection: $due, displayedComponents: .date) }
        }
    }
}

// MARK: - Mileage

struct MileageView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @State private var month = Date()
    @State private var everyone = false
    @State private var creating = false
    @State private var selection = Set<ConvexID>()
    @State private var runner = ActionRunner()

    var body: some View {
        let range = monthRange(month)
        Loaded(id: "\(range.from)|\(everyone)", load: { () async throws -> (TripList, MileageConfig) in
            async let config = store.convex.mileageConfig()
            let list: TripList = try await store.convex.query("mileage:list", Args(values: ["from": AnyEncodable(range.from), "to": AnyEncodable(range.to), "who": AnyEncodable(everyone ? "all" : "mine")]))
            return try await (list, config)
        }) { data, reload in
            let (list, config) = data
            VStack(spacing: 0) {
                HStack(spacing: 20) {
                    LabeledContent("Trips", value: list.totals.trips.whole)
                    LabeledContent("Distance", value: "\(Fmt.number(list.totals.distance)) \(list.totals.unit)")
                    ForEach(list.totals.money, id: \.self) { m in LabeledContent("Reimbursement", value: Fmt.money(m.countedMinor, m.currency)) }
                    Spacer()
                }
                .padding(12)
                .background(.bar)
                Table(list.trips, selection: $selection) {
                    TableColumn("Day") { Text(Fmt.day($0.day)) }.width(100)
                    if everyone { TableColumn("Driver") { Text($0.driverName) } }
                    TableColumn("Route") { Text($0.route) }
                    TableColumn("Purpose") { Text($0.purpose) }
                    TableColumn("Distance") { Text("\(Fmt.number($0.distance)) \($0.unit)").monospacedDigit() }.width(90)
                    TableColumn("Amount") { Text(Fmt.money($0.reimbursementMinor, $0.currency)).monospacedDigit() }.width(90)
                    TableColumn("Status") { StatusBadge(text: $0.status.label, tone: tone($0.status)) }.width(90)
                }
                .contextMenu(forSelectionType: ConvexID.self) { ids in
                    if ids.count == 1, let id = ids.first { OpenMenu(route: .trip(id)) }
                    Button("Submit") { decide(ids, "submit", reload) }
                    if config.canManage {
                        Button("Approve") { decide(ids, "approve", reload) }
                        Button("Mark Paid") { decide(ids, "pay", reload) }
                        Button("Reopen") { decide(ids, "reopen", reload) }
                    }
                } primaryAction: { ids in
                    if let id = ids.first { navigator.open(.trip(id)) }
                }
            }
            .toolbar {
                if config.canManage {
                    ToolbarItem {
                        Picker("", selection: $everyone) { Text("Mine").tag(false); Text("Everyone").tag(true) }.pickerStyle(.segmented)
                    }
                }
                ToolbarItem { Button("Statement", systemImage: "doc.richtext") { navigator.open(.mileageStatement) } }
                ToolbarItem { Button("Submit Drafts", systemImage: "paperplane") { decide(Set(list.trips.filter { $0.status == .draft }.map(\.id)), "submit", reload) } }
                ToolbarItem { Button("New Trip", systemImage: "plus") { creating = true }.keyboardShortcut("n", modifiers: .command) }
            }
            .sheet(isPresented: $creating) { TripFormSheet(existing: nil, config: config) { Task { await reload() } } }
        }
        .safeAreaInset(edge: .top, spacing: 0) { MonthBar(month: $month) }
        .runnerAlerts(runner)
    }

    private func decide(_ ids: Set<ConvexID>, _ decision: String, _ reload: @escaping () async -> Void) {
        guard !ids.isEmpty else { return }
        runner.run {
            try await store.convex.call("mutation", "mileage:decide", Args(values: ["tripIds": AnyEncodable(Array(ids)), "decision": AnyEncodable(decision)]))
            await reload()
        }
    }
}

struct MonthBar: View {
    @Binding var month: Date

    var body: some View {
        HStack {
            Button { month = Calendar.current.date(byAdding: .month, value: -1, to: month)! } label: { Image(systemName: "chevron.left") }
            Text(month.formatted(.dateTime.month(.wide).year())).font(.headline).frame(minWidth: 140)
            Button { month = Calendar.current.date(byAdding: .month, value: 1, to: month)! } label: { Image(systemName: "chevron.right") }
            Button("This Month") { month = .now }
            Spacer()
        }
        .buttonStyle(.borderless)
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(.bar)
    }
}

struct TripFormSheet: View {
    @Environment(SessionStore.self) private var store
    let existing: Trip?
    let config: MileageConfig
    let done: () -> Void
    @State private var day = Date()
    @State private var projects: [ProjectOption] = []
    @State private var project: ConvexID?
    @State private var vehicles: [VehicleRow] = []
    @State private var vehicle: ConvexID?
    @State private var places: [TripPlace] = []
    @State private var fromPlace: ConvexID?
    @State private var fromText = ""
    @State private var toPlace: ConvexID?
    @State private var toText = ""
    @State private var useOdometer = false
    @State private var distance = ""
    @State private var odoStart = ""
    @State private var odoEnd = ""
    @State private var roundTrip = false
    @State private var purpose = ""
    @State private var notes = ""
    @State private var expense = ""
    @State private var currency = "USD"
    @State private var submit = false
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: existing == nil ? "New Trip" : "Edit Trip", disabled: purpose.trimmed.isEmpty || (config.entriesNeedProject && project == nil), width: 560, runner: runner, submit: save) {
            DatePicker("Day", selection: $day, displayedComponents: .date)
            if config.projects {
                Picker("Project", selection: $project) {
                    Text(config.entriesNeedProject ? "Choose…" : "None").tag(ConvexID?.none)
                    ForEach(projects) { Text($0.label).tag(ConvexID?.some($0.id)) }
                }
            }
            if config.vehicles {
                Picker("Vehicle", selection: $vehicle) {
                    Text("None").tag(ConvexID?.none)
                    ForEach(vehicles.filter { !$0.isArchived }) { Text($0.name).tag(ConvexID?.some($0.id)) }
                }
            }
            Section("Route") {
                placeRow("From", $fromPlace, $fromText)
                placeRow("To", $toPlace, $toText)
                Toggle("Round trip", isOn: $roundTrip)
            }
            Section("Distance") {
                Picker("", selection: $useOdometer) { Text("Distance").tag(false); Text("Odometer").tag(true) }.pickerStyle(.segmented).labelsHidden()
                if useOdometer {
                    TextField("Start reading", text: $odoStart)
                    TextField("End reading", text: $odoEnd)
                } else {
                    TextField("Distance (\(config.unit == "km" ? "km" : "mi"))", text: $distance, prompt: Text("Calculated from the route if empty"))
                }
            }
            TextField("Purpose", text: $purpose)
            TextField("Notes", text: $notes, axis: .vertical)
            HStack {
                TextField("Expenses (tolls, parking)", text: $expense)
                TextField("Currency", text: $currency, prompt: Text("USD")).labelsHidden().frame(width: 70)
            }
            if existing == nil && config.approvals { Toggle("Submit for approval", isOn: $submit) }
        }
        .task {
            if config.projects { projects = (try? await store.convex.projectOptions()) ?? [] }
            if config.vehicles { vehicles = (try? await store.convex.vehicles()) ?? [] }
            places = (try? await store.convex.tripPlaces()) ?? []
            fill()
        }
    }

    @ViewBuilder private func placeRow(_ label: String, _ place: Binding<ConvexID?>, _ text: Binding<String>) -> some View {
        Picker(label, selection: place) {
            Text("Address…").tag(ConvexID?.none)
            ForEach(places) { Text($0.name).tag(ConvexID?.some($0.id)) }
        }
        if place.wrappedValue == nil { TextField("\(label) address", text: text) }
    }

    private func fill() {
        guard let t = existing else { return }
        day = Fmt.dayFormatter.date(from: t.day) ?? .now
        project = t.projectId; vehicle = t.vehicleId
        fromText = t.from ?? ""; toText = t.to ?? ""
        roundTrip = t.roundTrip
        if let s = t.odometerStart, let e = t.odometerEnd { useOdometer = true; odoStart = Fmt.number(s); odoEnd = Fmt.number(e) } else { distance = Fmt.number(t.distance) }
        purpose = t.purpose; notes = t.notes ?? ""
        expense = Fmt.major(t.expenseMinor); currency = t.expenseCurrency ?? "USD"
    }

    private func save() async throws {
        var input = TripInput(day: Fmt.dayString(day), roundTrip: roundTrip, purpose: purpose.trimmed)
        input.projectId = project
        input.vehicleId = vehicle
        if let fromPlace { input.fromLocationId = fromPlace } else { input.fromText = fromText.blankAsNil }
        if let toPlace { input.toLocationId = toPlace } else { input.toText = toText.blankAsNil }
        if useOdometer {
            input.odometerStart = Double(odoStart.replacingOccurrences(of: ",", with: ""))
            input.odometerEnd = Double(odoEnd.replacingOccurrences(of: ",", with: ""))
        } else {
            input.distance = Double(distance.trimmed)
        }
        input.notes = notes.blankAsNil
        if let minor = Fmt.minor(from: expense) { input.expenseMinor = Int(minor); input.expenseCurrency = currency.trimmed.uppercased() }
        if let existing {
            struct Update: Encodable { let tripId: ConvexID; let input: TripInput
                func encode(to encoder: Encoder) throws {
                    try input.encode(to: encoder)
                    enum K: String, CodingKey { case tripId }
                    var c = encoder.container(keyedBy: K.self)
                    try c.encode(tripId, forKey: .tripId)
                }
            }
            let _: Ignored = try await store.convex.mutation("mileage:update", Update(tripId: existing.id, input: input))
        } else {
            input.submit = submit ? true : nil
            let saved = try await store.convex.createTrip(input)
            if let warning = saved.warning { runner.notice = warning }
        }
        done()
    }
}

struct TripDetailPage: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    let id: ConvexID
    @State private var editing: MileageConfig?
    @State private var rejecting = false
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(id: id, load: { try await store.convex.trip(id) }) { detail, reload in
            let t = detail.trip
            Form {
                Section {
                    LabeledContent("Day", value: Fmt.day(t.day))
                    LabeledContent("Driver", value: t.driverName)
                    LabeledContent("Status") { StatusBadge(text: t.status.label, tone: tone(t.status)) }
                    Field("Rejected because", t.rejectReason)
                    LabeledContent("Route", value: t.route + (t.roundTrip ? " (round trip)" : ""))
                    LabeledContent("Distance", value: "\(Fmt.number(t.distance)) \(t.unit)")
                    if let s = t.odometerStart, let e = t.odometerEnd { LabeledContent("Odometer", value: "\(Fmt.number(s)) → \(Fmt.number(e))") }
                    if let projectId = t.projectId { LabeledContent("Project") { RouteButton(t.projectName ?? "Project", .project(projectId)) } }
                    Field("Vehicle", t.vehicleName)
                    LabeledContent("Purpose", value: t.purpose)
                    Field("Notes", t.notes)
                    LabeledContent("Reimbursement", value: Fmt.money(t.reimbursementMinor, t.currency))
                    if t.expenseMinor != nil { LabeledContent("Expenses", value: Fmt.money(t.expenseMinor, t.expenseCurrency)) }
                }
                Section("Receipts and photos") {
                    if detail.attachments.isEmpty { Text("None").foregroundStyle(.secondary) }
                    ForEach(detail.attachments) { file in
                        HStack {
                            if let url = file.url.flatMap(URL.init(string:)) { Link(file.fileName, destination: url) } else { Text(file.fileName) }
                            Text(Fmt.title(file.kind)).foregroundStyle(.secondary)
                            Spacer()
                            if detail.can.edit {
                                Button("Remove") { runner.run { try await store.convex.call("mutation", "mileage:removeFile", Args(values: ["attachmentId": AnyEncodable(file.id)])); await reload() } }
                            }
                        }
                    }
                    if detail.can.edit {
                        Button("Attach Receipt…", systemImage: "paperclip") {
                            guard let url = MacFiles.pick([.pdf, .image]) else { return }
                            runner.run {
                                try await store.convex.uploadTripFile(try Data(contentsOf: url), contentType: MacFiles.contentType(of: url), fileName: url.lastPathComponent, kind: "receipt", to: id)
                                await reload()
                            }
                        }
                    }
                }
            }
            .formStyle(.grouped)
            .navigationTitle("Trip \(Fmt.day(t.day))")
            .toolbar {
                if detail.can.submit { ToolbarItem { Button("Submit") { decide("submit", reload) } } }
                if detail.can.decide {
                    ToolbarItem { Button("Approve") { decide("approve", reload) } }
                    ToolbarItem { Button("Reject…") { rejecting = true } }
                }
                if detail.can.pay { ToolbarItem { Button("Mark Paid") { decide("pay", reload) } } }
                if detail.can.edit {
                    ToolbarItem { Button("Edit", systemImage: "pencil") { Task { editing = try? await store.convex.mileageConfig() } } }
                    ToolbarItem {
                        Button("Delete", systemImage: "trash") {
                            runner.run { try await store.convex.deleteTrip(id); navigator.path.removeLast() }
                        }
                    }
                }
            }
            .sheet(item: Binding(get: { editing.map { EditBox(value: $0) } }, set: { editing = $0?.value })) { box in
                TripFormSheet(existing: t, config: box.value) { Task { await reload() } }
            }
            .sheet(isPresented: $rejecting) {
                TextPromptSheet(title: "Reject Trip", label: "Reason", action: "Reject") { reason in
                    try await store.convex.call("mutation", "mileage:decide", Args(values: ["tripIds": AnyEncodable([id]), "decision": AnyEncodable("reject"), "reason": AnyEncodable(reason)]))
                    await reload()
                }
            }
        }
        .runnerAlerts(runner)
    }

    private func decide(_ decision: String, _ reload: @escaping () async -> Void) {
        runner.run {
            try await store.convex.call("mutation", "mileage:decide", Args(values: ["tripIds": AnyEncodable([id]), "decision": AnyEncodable(decision)]))
            await reload()
        }
    }
}

/// A printable mileage statement for a person and period (`mileage:statement`).
struct MileageStatementView: View {
    @Environment(SessionStore.self) private var store
    @State private var month = Date()
    @State private var person: Recipient?

    var body: some View {
        let range = monthRange(month)
        VStack(spacing: 0) {
            MonthBar(month: $month)
            if store.can("timesheets.approve") || store.can("admin.access") {
                HStack {
                    RecipientField(title: "Person (blank = me)", selection: $person).frame(maxWidth: 420)
                    Spacer()
                }
                .padding(8)
            }
            Loaded(id: "\(range.from)|\(person?.id ?? "")", load: { () async throws -> MileageStatement in
                var args = Args()
                args["from"] = range.from
                args["to"] = range.to
                if let person { if let u = person.userId { args["userId"] = u } else { args["personId"] = person.personId } }
                return try await store.convex.query("mileage:statement", args)
            }) { statement, _ in
                ScrollView {
                    StatementBody(statement: statement).padding(32)
                }
                .toolbar {
                    ToolbarItem {
                        Button("Print…", systemImage: "printer") { print(statement) }.keyboardShortcut("p", modifiers: .command)
                    }
                    ToolbarItem {
                        Button("Export CSV", systemImage: "square.and.arrow.down") {
                            var csv = "Day,Route,Purpose,Distance,Unit,Amount,Currency,Status\n"
                            for t in statement.trips {
                                let fields = [t.day, t.route, t.purpose, Fmt.number(t.distance), t.unit, Fmt.major(t.reimbursementMinor), t.currency ?? "", t.status.rawValue]
                                csv += fields.map { "\"\($0.replacingOccurrences(of: "\"", with: "\"\""))\"" }.joined(separator: ",") + "\n"
                            }
                            MacFiles.save(Data(csv.utf8), suggestedName: "mileage-\(statement.from).csv")
                        }
                    }
                }
            }
        }
        .navigationTitle("Mileage statement")
    }

    @MainActor private func print(_ statement: MileageStatement) {
        let host = NSHostingView(rootView: StatementBody(statement: statement).padding(24).frame(width: 560).environment(\.colorScheme, .light))
        host.frame = NSRect(x: 0, y: 0, width: 612, height: host.fittingSize.height)
        let info = NSPrintInfo.shared.copy() as! NSPrintInfo
        info.horizontalPagination = .fit
        let op = NSPrintOperation(view: host, printInfo: info)
        op.jobTitle = "Mileage \(statement.person) \(statement.from)"
        op.run()
    }
}

private struct StatementBody: View {
    let statement: MileageStatement

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Mileage statement").font(.title.weight(.semibold))
            Text("\(statement.company) · \(statement.person)").font(.headline)
            Text("\(Fmt.day(statement.from)) – \(Fmt.day(statement.to))").foregroundStyle(.secondary)
            Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 6) {
                GridRow {
                    Text("Day").bold(); Text("Route").bold(); Text("Purpose").bold(); Text("Distance").bold(); Text("Amount").bold()
                }
                Divider()
                ForEach(statement.trips) { t in
                    GridRow {
                        Text(Fmt.day(t.day))
                        Text(t.route)
                        Text(t.purpose)
                        Text("\(Fmt.number(t.distance)) \(t.unit)")
                        Text(Fmt.money(t.reimbursementMinor, t.currency))
                    }
                }
            }
            Divider()
            Text("\(statement.totals.trips.whole) trips · \(Fmt.number(statement.totals.countedDistance)) \(statement.unitLabel)").font(.headline)
            ForEach(statement.totals.money, id: \.self) { m in
                Text("Reimbursement \(Fmt.money(m.reimbursementMinor, m.currency)), expenses \(Fmt.money(m.expenseMinor, m.currency))")
            }
            if statement.excluded > 0 { Text("\(statement.excluded.whole) rejected or draft trips are not counted.").foregroundStyle(.secondary) }
            Text("Generated \(Fmt.dateTime(statement.generatedAt))").font(.caption).foregroundStyle(.secondary)
        }
    }
}

// MARK: - Time

struct TimeView: View {
    @Environment(SessionStore.self) private var store
    @State private var month = Date()
    @State private var everyone = false
    @State private var creating = false
    @State private var editing: TimeEntry?
    @State private var selection = Set<ConvexID>()
    @State private var runner = ActionRunner()

    var body: some View {
        let range = monthRange(month)
        Loaded(id: "\(range.from)|\(everyone)", load: { () async throws -> (TimeList, TimeConfig) in
            async let config = store.convex.timeConfig()
            let list: TimeList = try await store.convex.query("timeEntries:list", Args(values: ["from": AnyEncodable(range.from), "to": AnyEncodable(range.to), "who": AnyEncodable(everyone ? "all" : "mine")]))
            return try await (list, config)
        }) { data, reload in
            let (list, config) = data
            VStack(spacing: 0) {
                HStack(spacing: 20) {
                    LabeledContent("Total", value: formatMinutes(list.totals.minutes))
                    LabeledContent("Billable", value: formatMinutes(list.totals.billableMinutes))
                    LabeledContent("Counted", value: formatMinutes(list.totals.countedMinutes))
                    Spacer()
                }
                .padding(12)
                .background(.bar)
                Table(list.entries, selection: $selection) {
                    TableColumn("Day") { Text(Fmt.day($0.day)) }.width(100)
                    if everyone { TableColumn("Person") { Text($0.personName) } }
                    TableColumn("Project") { Text($0.projectName ?? "—") }
                    TableColumn("Task") { Text($0.taskTitle ?? "") }
                    TableColumn("Time") { Text(formatMinutes($0.minutes)).monospacedDigit() }.width(70)
                    TableColumn("Billable") { Image(systemName: $0.billable ? "checkmark" : "") }.width(60)
                    TableColumn("Notes") { Text($0.notes ?? "").foregroundStyle(.secondary) }
                    TableColumn("Status") { StatusBadge(text: $0.status.label, tone: tone($0.status)) }.width(90)
                }
                .contextMenu(forSelectionType: ConvexID.self) { ids in
                    if ids.count == 1, let entry = list.entries.first(where: { $0.id == ids.first }), entry.editable {
                        Button("Edit…") { editing = entry }
                        Divider()
                    }
                    Button("Submit") { decide(ids, "submit", reload) }
                    if config.canManage {
                        Button("Approve") { decide(ids, "approve", reload) }
                        Button("Mark Paid") { decide(ids, "pay", reload) }
                        Button("Reopen") { decide(ids, "reopen", reload) }
                    }
                    Divider()
                    Button("Delete", role: .destructive) {
                        runner.run {
                            for id in ids where list.entries.first(where: { $0.id == id })?.editable == true { try await store.convex.deleteTime(id) }
                            await reload()
                        }
                    }
                } primaryAction: { ids in
                    if ids.count == 1, let entry = list.entries.first(where: { $0.id == ids.first }), entry.editable { editing = entry }
                }
            }
            .toolbar {
                if config.canManage {
                    ToolbarItem { Picker("", selection: $everyone) { Text("Mine").tag(false); Text("Everyone").tag(true) }.pickerStyle(.segmented) }
                }
                ToolbarItem { Button("Submit Drafts", systemImage: "paperplane") { decide(Set(list.entries.filter { $0.status == .draft }.map(\.id)), "submit", reload) } }
                ToolbarItem { Button("Log Time", systemImage: "plus") { creating = true }.keyboardShortcut("n", modifiers: .command) }
            }
            .sheet(isPresented: $creating) { TimeFormSheet(config: config) { Task { await reload() } } }
            .sheet(item: $editing) { entry in TimeFormSheet(config: config, existing: entry) { Task { await reload() } } }
        }
        .safeAreaInset(edge: .top, spacing: 0) { MonthBar(month: $month) }
        .runnerAlerts(runner)
    }

    private func decide(_ ids: Set<ConvexID>, _ decision: String, _ reload: @escaping () async -> Void) {
        guard !ids.isEmpty else { return }
        runner.run {
            try await store.convex.call("mutation", "timeEntries:decide", Args(values: ["entryIds": AnyEncodable(Array(ids)), "decision": AnyEncodable(decision)]))
            await reload()
        }
    }
}

private struct TimeFormSheet: View {
    @Environment(SessionStore.self) private var store
    let config: TimeConfig
    var existing: TimeEntry?
    let done: () -> Void
    @State private var day = Date()
    @State private var projects: [ProjectOption] = []
    @State private var project: ConvexID?
    @State private var tasks: [ProjectTask] = []
    @State private var task: ConvexID?
    @State private var duration = "1h"
    @State private var billable = false
    @State private var notes = ""
    @State private var submit = false
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: existing == nil ? "Log Time" : "Edit Time", action: "Save", disabled: parseDuration(duration) == nil || (config.entriesNeedProject && project == nil), runner: runner, submit: {
            var input = TimeInput(day: Fmt.dayString(day), minutes: parseDuration(duration) ?? 0, billable: billable)
            input.projectId = project
            input.taskId = task
            input.notes = notes.blankAsNil
            input.submit = submit ? true : nil
            if let existing {
                input.entryId = existing.id
                input.userId = existing.userId
                input.personId = existing.userId == nil ? existing.personId : nil
                try await store.convex.updateTime(input)
            } else {
                try await store.convex.createTime(input)
            }
            done()
        }) {
            DatePicker("Day", selection: $day, displayedComponents: .date)
            if config.projects {
                Picker("Project", selection: $project) {
                    Text(config.entriesNeedProject ? "Choose…" : "None").tag(ConvexID?.none)
                    ForEach(projects) { Text($0.label).tag(ConvexID?.some($0.id)) }
                }
                if config.tasks, !tasks.isEmpty {
                    Picker("Task", selection: $task) {
                        Text("None").tag(ConvexID?.none)
                        ForEach(tasks.filter { !$0.done }) { Text($0.title).tag(ConvexID?.some($0.id)) }
                    }
                }
            }
            TextField("Time", text: $duration, prompt: Text("1h 30m, 1.5 or 90m"))
            Toggle("Billable", isOn: $billable)
            TextField("Notes", text: $notes, axis: .vertical)
            if config.approvals { Toggle("Submit for approval", isOn: $submit) }
        }
        .onAppear {
            guard let existing else { return }
            day = Fmt.dayFormatter.date(from: existing.day) ?? Date()
            project = existing.projectId
            duration = formatMinutes(existing.minutes)
            billable = existing.billable
            notes = existing.notes ?? ""
            submit = existing.status == .submitted
        }
        .task { if config.projects { projects = (try? await store.convex.projectOptions()) ?? [] } }
        .task(id: project) {
            // Keep the entry's own task the first time its project loads.
            if let existing, project == existing.projectId, task == nil { task = existing.taskId } else { task = nil }
            guard config.tasks, let project else { tasks = []; return }
            tasks = (try? await store.convex.projectTasks(project).tasks) ?? []
        }
    }
}

// MARK: - Vehicles

struct VehiclesView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @State private var archived = false
    @State private var creating = false
    @State private var selection: ConvexID?

    var body: some View {
        Loaded(id: archived, load: { () async throws -> (vehicles: [VehicleSummary], canManage: Bool) in
            struct R: Decodable { let vehicles: [VehicleSummary]; let canManage: Bool }
            let r: R = try await store.convex.query("vehicles:list", Args(values: ["includeArchived": AnyEncodable(archived)]))
            return (r.vehicles, r.canManage)
        }) { data, reload in
            Table(data.vehicles, selection: $selection) {
                TableColumn("Vehicle") { row in HStack { Text(row.name); if row.isArchived { StatusBadge(text: "Archived") } } }
                TableColumn("Plate") { Text($0.plate ?? "—").monospaced() }.width(100)
                TableColumn("Make / model") { Text([$0.year.map { String(Int($0)) }, $0.make, $0.model].compactMap { $0 }.joined(separator: " ")) }
                TableColumn("Ownership") { Text(Fmt.title($0.ownership)) }.width(90)
                TableColumn("Driver") { Text($0.driverName ?? "—") }
                TableColumn("Odometer") { Text($0.odometer.map { "\(Fmt.number($0)) \($0 > 0 ? "" : "")" } ?? "—").monospacedDigit() }.width(90)
            }
            .contextMenu(forSelectionType: ConvexID.self) { ids in
                if let id = ids.first { OpenMenu(route: .vehicle(id)) }
            } primaryAction: { ids in
                if let id = ids.first { navigator.open(.vehicle(id)) }
            }
            .overlay { if data.vehicles.isEmpty { ContentUnavailableView("No vehicles", systemImage: "car") } }
            .toolbar {
                ToolbarItem { FilterToggle(title: "Show archived", systemImage: "archivebox", isOn: $archived) }
                if data.canManage { ToolbarItem { Button("New Vehicle", systemImage: "plus") { creating = true } } }
            }
            .sheet(isPresented: $creating) { VehicleFormSheet(existing: nil) { Task { await reload() } } }
        }
    }
}

struct VehicleFormSheet: View {
    @Environment(SessionStore.self) private var store
    let existing: VehicleSummary?
    let done: () -> Void
    @State private var name = ""
    @State private var plate = ""
    @State private var make = ""
    @State private var model = ""
    @State private var year = ""
    @State private var ownership = "company"
    @State private var odometer = ""
    @State private var unit = "mi"
    @State private var intervalDistance = ""
    @State private var intervalMonths = ""
    @State private var notes = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: existing == nil ? "New Vehicle" : "Edit Vehicle", disabled: name.trimmed.isEmpty, runner: runner, submit: {
            var args = Args()
            args["vehicleId"] = existing?.id
            args["name"] = name.trimmed
            args["plate"] = plate.blankAsNil
            args["make"] = make.blankAsNil
            args["model"] = model.blankAsNil
            args["year"] = Double(year.trimmed)
            args["ownership"] = ownership
            args["driverUserId"] = existing?.driverUserId
            args["assetId"] = existing?.assetId
            args["odometer"] = Double(odometer.replacingOccurrences(of: ",", with: ""))
            args["unit"] = unit
            args["serviceIntervalDistance"] = Double(intervalDistance.trimmed)
            args["serviceIntervalMonths"] = Double(intervalMonths.trimmed)
            args["lastServiceOdometer"] = existing?.lastServiceOdometer
            args["lastServiceDay"] = existing?.lastServiceDay
            args["notes"] = notes.blankAsNil
            try await store.convex.call("mutation", "vehicles:save", args)
            done()
        }) {
            TextField("Name", text: $name)
            TextField("Plate", text: $plate)
            TextField("Make", text: $make)
            TextField("Model", text: $model)
            TextField("Year", text: $year)
            Picker("Ownership", selection: $ownership) { Text("Company").tag("company"); Text("Personal").tag("personal") }.pickerStyle(.segmented)
            HStack {
                TextField("Odometer", text: $odometer)
                Picker("", selection: $unit) { Text("mi").tag("mi"); Text("km").tag("km") }.labelsHidden().frame(width: 70)
            }
            TextField("Service every (distance)", text: $intervalDistance)
            TextField("Service every (months)", text: $intervalMonths)
            TextField("Notes", text: $notes, axis: .vertical)
        }
        .onAppear {
            guard let v = existing else { return }
            name = v.name; plate = v.plate ?? ""; make = v.make ?? ""; model = v.model ?? ""
            year = v.year.map { String(Int($0)) } ?? ""; ownership = v.ownership
            odometer = v.odometer.map { String(Int($0)) } ?? ""; unit = v.unit
            intervalDistance = v.serviceIntervalDistance.map { String(Int($0)) } ?? ""
            intervalMonths = v.serviceIntervalMonths.map { String(Int($0)) } ?? ""
            notes = v.notes ?? ""
        }
    }
}

struct VehicleDetailPage: View {
    @Environment(SessionStore.self) private var store
    let id: ConvexID
    @State private var editing = false
    @State private var servicing = false
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(id: id, load: { () async throws -> VehicleDetail in try await store.convex.query("vehicles:get", Args(values: ["vehicleId": AnyEncodable(id)])) }) { detail, reload in
            let v = detail.vehicle
            Form {
                Section {
                    Field("Plate", v.plate)
                    Field("Vehicle", [v.year.map { String(Int($0)) }, v.make, v.model].compactMap { $0 }.joined(separator: " "))
                    LabeledContent("Ownership", value: Fmt.title(v.ownership))
                    Field("Driver", v.driverName)
                    if let assetId = v.assetId { LabeledContent("Asset") { RouteButton(v.assetTag ?? "Asset", .asset(assetId)) } }
                    LabeledContent("Odometer", value: v.odometer.map { "\(Fmt.number($0)) \(v.unit)" } ?? "—")
                    LabeledContent("Trips", value: "\(detail.tripCount.whole), \(Fmt.number(detail.totalDistance)) \(v.unit)")
                    Field("Notes", v.notes)
                }
                Section("Service") {
                    if detail.serviceDue { Label(detail.serviceReason ?? "Service is due.", systemImage: "wrench.adjustable").foregroundStyle(.orange) }
                    LabeledContent("Last service", value: "\(Fmt.day(v.lastServiceDay))\(v.lastServiceOdometer.map { " at \(Fmt.number($0))" } ?? "")")
                    LabeledContent("Interval", value: [v.serviceIntervalDistance.map { "\(Fmt.number($0)) \(v.unit)" }, v.serviceIntervalMonths.map { "\(Fmt.number($0)) months" }].compactMap { $0 }.joined(separator: " or ").nilIfBlank ?? "Not set")
                }
            }
            .formStyle(.grouped)
            .navigationTitle(v.name)
            .toolbar {
                if detail.canManage {
                    ToolbarItem { Button("Record Service", systemImage: "wrench.adjustable") { servicing = true } }
                    ToolbarItem { Button("Edit", systemImage: "pencil") { editing = true } }
                    ToolbarItem {
                        Button(v.isArchived ? "Restore" : "Archive", systemImage: "archivebox") {
                            runner.run { try await store.convex.call("mutation", "vehicles:setArchived", Args(values: ["vehicleId": AnyEncodable(id), "archived": AnyEncodable(!v.isArchived)])); await reload() }
                        }
                    }
                }
            }
            .sheet(isPresented: $editing) { VehicleFormSheet(existing: v) { Task { await reload() } } }
            .sheet(isPresented: $servicing) {
                TextPromptSheet(title: "Record Service", label: "Odometer at service", action: "Record", initial: v.odometer.map { String(Int($0)) } ?? "") { text in
                    var args = Args()
                    args["vehicleId"] = id
                    args["odometer"] = Double(text.replacingOccurrences(of: ",", with: ""))
                    args["day"] = Fmt.dayString(.now)
                    try await store.convex.call("mutation", "vehicles:recordService", args)
                    await reload()
                }
            }
        }
        .runnerAlerts(runner)
    }
}

// MARK: - Approvals

struct ApprovalsView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @State private var status = "submitted"
    @State private var tab = 0
    @State private var tripSelection = Set<ConvexID>()
    @State private var timeSelection = Set<ConvexID>()
    @State private var rejecting: (kind: String, ids: [ConvexID])?
    @State private var runner = ActionRunner()

    private struct Queue: Decodable { let trips: [Trip]?; let entries: [TimeEntry]?; let unit: String }

    var body: some View {
        Loaded(id: status, load: { () async throws -> Queue in try await store.convex.query("approvals:queue", Args(values: ["status": AnyEncodable(status)])) }) { queue, reload in
            VStack(spacing: 0) {
                Picker("", selection: $tab) {
                    if let trips = queue.trips { Text("Trips (\(trips.count))").tag(0) }
                    if let entries = queue.entries { Text("Time (\(entries.count))").tag(1) }
                }
                .pickerStyle(.segmented).labelsHidden().padding()
                if tab == 0, let trips = queue.trips {
                    Table(trips, selection: $tripSelection) {
                        TableColumn("Day") { Text(Fmt.day($0.day)) }.width(100)
                        TableColumn("Driver") { Text($0.driverName) }
                        TableColumn("Route") { Text($0.route) }
                        TableColumn("Purpose") { Text($0.purpose) }
                        TableColumn("Distance") { Text("\(Fmt.number($0.distance)) \($0.unit)") }.width(90)
                        TableColumn("Amount") { Text(Fmt.money($0.reimbursementMinor, $0.currency)) }.width(90)
                    }
                    .contextMenu(forSelectionType: ConvexID.self) { ids in
                        if let id = ids.first { OpenMenu(route: .trip(id)) }
                    } primaryAction: { ids in if let id = ids.first { navigator.open(.trip(id)) } }
                    actionBar(kind: "mileage", ids: Array(tripSelection), reload: reload)
                } else if let entries = queue.entries {
                    Table(entries, selection: $timeSelection) {
                        TableColumn("Day") { Text(Fmt.day($0.day)) }.width(100)
                        TableColumn("Person") { Text($0.personName) }
                        TableColumn("Project") { Text($0.projectName ?? "—") }
                        TableColumn("Time") { Text(formatMinutes($0.minutes)) }.width(70)
                        TableColumn("Notes") { Text($0.notes ?? "") }
                    }
                    actionBar(kind: "time", ids: Array(timeSelection), reload: reload)
                }
            }
            .sheet(item: Binding(get: { rejecting.map { EditBox(value: $0) } }, set: { rejecting = $0?.value })) { box in
                TextPromptSheet(title: "Reject", label: "Reason", action: "Reject") { reason in
                    try await decide(box.value.kind, box.value.ids, "reject", reason: reason)
                    await reload()
                }
            }
        }
        .toolbar {
            ToolbarItem {
                Picker("", selection: $status) { Text("Waiting").tag("submitted"); Text("Approved (to pay)").tag("approved") }.pickerStyle(.segmented)
            }
        }
        .runnerAlerts(runner)
    }

    private func actionBar(kind: String, ids: [ConvexID], reload: @escaping () async -> Void) -> some View {
        HStack {
            Text("\(ids.count) selected").foregroundStyle(.secondary)
            Spacer()
            if status == "submitted" {
                Button("Reject…") { rejecting = (kind, ids) }.disabled(ids.isEmpty)
                Button("Approve") { runner.run { try await decide(kind, ids, "approve"); await reload() } }.disabled(ids.isEmpty).buttonStyle(.borderedProminent)
            } else {
                Button("Reopen") { runner.run { try await decide(kind, ids, "reopen"); await reload() } }.disabled(ids.isEmpty)
                Button("Mark Paid") { runner.run { try await decide(kind, ids, "pay"); await reload() } }.disabled(ids.isEmpty).buttonStyle(.borderedProminent)
            }
        }
        .padding(10)
        .background(.bar)
    }

    private func decide(_ kind: String, _ ids: [ConvexID], _ decision: String, reason: String? = nil) async throws {
        var args = Args()
        args[kind == "mileage" ? "tripIds" : "entryIds"] = ids
        args["decision"] = decision
        args["reason"] = reason?.blankAsNil
        try await store.convex.call("mutation", kind == "mileage" ? "mileage:decide" : "timeEntries:decide", args)
    }
}
