import SwiftUI

// Projects (#87–#89) on iOS: list, detail with tasks you can tick off, and
// quick links to log a trip or time against the project (#96).

struct ProjectStatusBadge: View {
    let status: ProjectStatus

    var body: some View {
        Text(status.label)
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .foregroundStyle(color)
            .background(color.opacity(0.15), in: .capsule)
    }

    private var color: Color {
        switch status {
        case .planned: .gray
        case .active: .blue
        case .onHold: .orange
        case .done: .green
        case .cancelled: .secondary
        }
    }
}

struct EntryStatusBadge: View {
    let status: EntryStatus

    var body: some View {
        Text(status.label)
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .foregroundStyle(color)
            .background(color.opacity(0.15), in: .capsule)
    }

    private var color: Color {
        switch status {
        case .draft: .gray
        case .submitted: .blue
        case .approved: .green
        case .rejected: .red
        case .paid: .secondary
        }
    }
}

struct ProjectListView: View {
    @Environment(SessionStore.self) private var store
    @State private var list: ProjectList?
    @State private var runner = FormRunner()
    @State private var search = ""
    @State private var openOnly = true
    @State private var mine = false

    var body: some View {
        List {
            ErrorSection(message: runner.error)
            Section {
                Toggle("Open only", isOn: $openOnly)
                Toggle("Mine", isOn: $mine)
            }
            ForEach(list?.projects ?? []) { project in
                RouteLink(Route.project(project.id)) {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(project.name).font(.body.weight(.medium))
                            Spacer()
                            ProjectStatusBadge(status: project.status)
                        }
                        Text([project.code, project.ownerName, project.openTasks.map { "\($0.whole) open tasks" }].compactMap { $0 }.joined(separator: " · "))
                            .font(.caption).foregroundStyle(.secondary).lineLimit(1)
                    }
                }
            }
        }
        .overlay {
            if list?.projects.isEmpty == true { ContentUnavailableView("No projects", systemImage: "folder") }
            else if list == nil, runner.error == nil { ProgressView() }
        }
        .searchable(text: $search, prompt: "Name, code, or cost center")
        .navigationTitle("Projects")
        .task(id: "\(search)|\(openOnly)|\(mine)") { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        await runner.run { list = try await store.convex.projects(search: search, openOnly: openOnly, mine: mine) }
    }
}

struct ProjectDetailView: View {
    @Environment(SessionStore.self) private var store
    let projectId: ConvexID
    @State private var detail: ProjectDetail?
    @State private var tasks: ProjectTasks?
    @State private var links: ProjectLinks?
    @State private var runner = FormRunner()
    @State private var newTask = ""
    @State private var loggingTrip = false
    @State private var loggingTime = false
    /// "invoice" or "ticket" while that link sheet is open.
    @State private var linkingKind: LinkKind?

    enum LinkKind: String, Identifiable { case invoice, ticket; var id: String { rawValue } }

    var body: some View {
        List {
            ErrorSection(message: runner.error)
            if let detail {
                let project = detail.project
                Section {
                    HStack {
                        ProjectStatusBadge(status: project.status)
                        if let code = project.code { Text(code).foregroundStyle(.secondary) }
                    }
                    if let description = project.description { Text(description) }
                    if let owner = project.ownerName { LabeledContent("Owner", value: owner) }
                    if project.startDay != nil || project.dueDay != nil {
                        LabeledContent("Dates", value: "\(Day.label(project.startDay) ?? "…") → \(Day.label(project.dueDay) ?? "…")")
                    }
                    if let costCenter = project.costCenter { LabeledContent("Cost center", value: costCenter) }
                    if let budget = project.budgetMinor, let currency = project.budgetCurrency, detail.features.contains("projectCosts") {
                        LabeledContent("Budget", value: formatMinor(budget, currency))
                    }
                    if !detail.members.isEmpty {
                        LabeledContent("Members", value: detail.members.map(\.name).joined(separator: ", "))
                    }
                    ForEach(detail.locations) { place in
                        RouteLink(Route.location(place.id)) { Label(place.path, systemImage: "mappin.and.ellipse") }
                    }
                }

                if detail.canEdit {
                    Section {
                        Picker("Status", selection: Binding(
                            get: { project.status },
                            set: { status in Task { await act { try await store.convex.setProjectStatus(projectId, status) } } }
                        )) {
                            ForEach(ProjectStatus.allCases) { Text($0.label).tag($0) }
                        }
                    }
                }

                if !project.isArchived && (store.has("mileage") || store.has("timeLog")) {
                    Section {
                        if store.has("mileage") {
                            Button { loggingTrip = true } label: { Label("Log a trip", systemImage: "car") }
                            if TripTracker.shared.phase == .idle || TripTracker.shared.phase == .denied {
                                Button {
                                    TripTracker.shared.start(unit: TripTracker.shared.defaultUnit, projectId: projectId)
                                } label: { Label("Start a GPS trip", systemImage: "location.circle") }
                            }
                        }
                        if store.has("timeLog") {
                            Button { loggingTime = true } label: { Label("Log time", systemImage: "clock") }
                        }
                    }
                }

                if detail.features.contains("projectTasks"), let tasks {
                    Section("Tasks") {
                        ForEach(tasks.tasks) { task in
                            Button {
                                Task { await act { try await store.convex.setTaskDone(task.id, done: !task.done) } }
                            } label: {
                                HStack(alignment: .top) {
                                    Image(systemName: task.done ? "checkmark.circle.fill" : "circle")
                                        .foregroundStyle(task.done ? Color.green : Color.secondary)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(task.title).strikethrough(task.done).foregroundStyle(task.done ? .secondary : .primary)
                                        let meta = [task.assigneeName, Day.label(task.dueDay)].compactMap { $0 }
                                        if !meta.isEmpty { Text(meta.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary) }
                                    }
                                }
                            }
                            .disabled(!(tasks.canEdit || task.mine))
                            .tint(.primary)
                        }
                        if tasks.canEdit {
                            HStack {
                                TextField("Add a task", text: $newTask)
                                    .submitLabel(.done)
                                    .onSubmit { addTask() }
                                Button("Add", action: addTask).disabled(newTask.nilIfBlank == nil)
                            }
                        }
                    }
                }

                if let links, !links.assets.isEmpty {
                    Section("Assets") {
                        ForEach(links.assets) { asset in
                            RouteLink(Route.asset(asset.assetId)) {
                                LabeledContent {
                                    Text(asset.role.capitalized)
                                } label: {
                                    Text(asset.assetTag).monospaced()
                                    Text(asset.name)
                                }
                            }
                        }
                    }
                }
                if let links { invoiceSection(links); ticketSection(links) }
                if let links, !links.stock.isEmpty {
                    Section("Stock issued") {
                        ForEach(links.stock) { row in
                            LabeledContent(row.name, value: "\(row.quantity.whole) \(row.unit)")
                        }
                    }
                }
            }
        }
        .overlay { if detail == nil, runner.error == nil { ProgressView() } }
        .navigationTitle(detail?.project.name ?? "Project")
        .task { await load() }
        .refreshable { await load() }
        .sheet(isPresented: $loggingTrip) { TripFormView(projectId: projectId) { Task { await load() } } }
        .sheet(isPresented: $loggingTime) { TimeFormView(projectId: projectId) { Task { await load() } } }
        .sheet(item: $linkingKind) { kind in
            LinkToProjectView(projectId: projectId, kind: kind.rawValue) { Task { await load() } }
        }
    }


    @ViewBuilder
    private func invoiceSection(_ links: ProjectLinks) -> some View {
                if links.can?.invoices == true, !links.invoices.isEmpty || detail?.canEdit == true {
                    Section("Invoices") {
                        ForEach(links.invoices) { link in
                            RouteLink(Route.invoice(link.invoiceId)) {
                                LabeledContent {
                                    if let amount = link.amountMinor { Text(amount / 100, format: .currency(code: link.currency ?? "USD")) }
                                } label: {
                                    Text(link.invoiceNumber ?? link.fileName)
                                    if let vendor = link.vendor { Text(vendor) }
                                }
                            }
                            .swipeActions {
                                if detail?.canEdit == true {
                                    Button("Unlink", role: .destructive) { Task { await unlink(link.linkId) } }
                                }
                            }
                        }
                        if detail?.canEdit == true { Button("Link an invoice", systemImage: "link") { linkingKind = .invoice } }
                    }
                }
    }

    @ViewBuilder
    private func ticketSection(_ links: ProjectLinks) -> some View {
                if links.can?.tickets == true, !links.tickets.isEmpty || detail?.canEdit == true {
                    Section("Support tickets") {
                        ForEach(links.tickets) { link in
                            Group {
                                if let url = link.url.flatMap(URL.init(string:)) {
                                    Link(destination: url) { LabeledContent("#\(link.freshdeskTicketId) \(link.subject)", value: link.status.capitalized) }
                                } else {
                                    LabeledContent("#\(link.freshdeskTicketId) \(link.subject)", value: link.status.capitalized)
                                }
                            }
                            .swipeActions {
                                if detail?.canEdit == true {
                                    Button("Unlink", role: .destructive) { Task { await unlink(link.linkId) } }
                                }
                            }
                        }
                        if detail?.canEdit == true { Button("Link a ticket", systemImage: "link") { linkingKind = .ticket } }
                    }
                }
    }

    private func unlink(_ linkId: ConvexID) async {
        await act { try await store.convex.call("mutation", "projects:unlink", Args(values: ["linkId": AnyEncodable(linkId)])) }
    }

    private func addTask() {
        guard let title = newTask.nilIfBlank else { return }
        newTask = ""
        Task { await act { try await store.convex.addTask(projectId: projectId, title: title) } }
    }

    private func act(_ action: () async throws -> Void) async {
        if await runner.run(action) { await load() }
    }

    private func load() async {
        await runner.run {
            let convex = store.convex
            let loaded = try await convex.project(projectId)
            detail = loaded
            if loaded.features.contains("projectTasks") { tasks = try? await convex.projectTasks(projectId) }
            if store.can("assets.read") || store.can("inventory.read") || store.can("support.read") { links = try? await convex.projectLinks(projectId) }
        }
    }
}

/// Link an invoice or a support ticket to a project (`projects:link`).
private struct LinkToProjectView: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let projectId: ConvexID
    let kind: String
    let done: () -> Void
    @State private var search = ""
    @State private var options: [Option] = []
    @State private var runner = FormRunner()

    struct Option: Identifiable { let id: ConvexID; let title: String; let detail: String }

    var body: some View {
        NavigationStack {
            List {
                ErrorSection(message: runner.error)
                if options.isEmpty {
                    Text(search.nilIfBlank == nil && kind == "invoice" ? "Search for an invoice by number or vendor." : "Nothing found.")
                        .foregroundStyle(.secondary)
                }
                ForEach(options) { option in
                    Button {
                        Task {
                            let ok = await runner.run {
                                var args = Args()
                                args["projectId"] = projectId
                                args["kind"] = kind
                                args["targetId"] = option.id
                                try await store.convex.call("mutation", "projects:link", args)
                            }
                            if ok { done(); dismiss() }
                        }
                    } label: {
                        VStack(alignment: .leading) {
                            Text(option.title).foregroundStyle(.primary)
                            Text(option.detail).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            }
            .searchable(text: $search, prompt: kind == "invoice" ? "Invoice number or vendor" : "Subject or ticket number")
            .navigationTitle(kind == "invoice" ? "Link an invoice" : "Link a ticket")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } } }
            .task(id: search) {
                try? await Task.sleep(for: .milliseconds(search.isEmpty ? 0 : 300))
                if kind == "invoice" {
                    guard let term = search.nilIfBlank else { options = []; return }
                    options = ((try? await store.convex.invoices(term)) ?? []).prefix(20).map {
                        Option(id: $0.id, title: $0.invoiceNumber ?? $0.fileName, detail: $0.vendor ?? $0.fileName)
                    }
                } else {
                    struct Ticket: Decodable { let id: ConvexID; let number: String; let subject: String; let status: String }
                    struct R: Decodable { let tickets: [Ticket] }
                    let r: R? = try? await store.convex.query("projects:ticketOptions", Args(values: ["search": AnyEncodable(search)]))
                    options = (r?.tickets ?? []).map { Option(id: $0.id, title: "#\($0.number)", detail: "\($0.subject) · \($0.status.capitalized)") }
                }
            }
        }
    }
}

/// Home screen section: your open project tasks (#89).
struct MyTasksSection: View {
    @Environment(SessionStore.self) private var store
    @State private var tasks: [MyTask] = []

    var body: some View {
        Group {
            if !tasks.isEmpty {
                Section("My tasks") {
                    ForEach(tasks.prefix(8)) { task in
                        RouteLink(Route.project(task.projectId)) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(task.title)
                                Text([task.projectName, Day.label(task.dueDay)].compactMap { $0 }.joined(separator: " · "))
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
            }
        }
        .task(id: store.modules) {
            guard store.has("projects"), store.has("projectTasks") else { tasks = []; return }
            tasks = (try? await store.convex.myTasks()) ?? []
        }
    }
}

/// Picker of open projects, used by trip and time forms.
struct ProjectPicker: View {
    @Environment(SessionStore.self) private var store
    @Binding var projectId: ConvexID?
    var required = false
    @State private var options: [ProjectOption] = []

    var body: some View {
        Picker("Project", selection: $projectId) {
            if !required { Text("No project").tag(ConvexID?.none) }
            ForEach(options) { option in
                Text(option.label).tag(Optional(option.id))
            }
        }
        .task { options = (try? await store.convex.projectOptions()) ?? [] }
    }
}
