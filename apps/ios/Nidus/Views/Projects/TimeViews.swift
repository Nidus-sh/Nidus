import SwiftUI

// Time log (#92, #96) on iOS: this week's entries with totals, quick entry,
// and submitting the week when approvals are on.

struct TimeListView: View {
    @Environment(SessionStore.self) private var store
    @State private var list: TimeList?
    @State private var config: TimeConfig?
    @State private var runner = FormRunner()
    @State private var weeksBack = 0
    @State private var logging = false
    @State private var editing: TimeEntry?

    private var range: (from: String, to: String) {
        var calendar = Calendar(identifier: .iso8601)
        calendar.timeZone = .current
        let start = calendar.dateInterval(of: .weekOfYear, for: Date())?.start ?? Date()
        let from = calendar.date(byAdding: .day, value: -7 * weeksBack, to: start) ?? start
        let to = calendar.date(byAdding: .day, value: 6, to: from) ?? from
        return (Day.string(from), Day.string(to))
    }

    var body: some View {
        List {
            ErrorSection(message: runner.error)
            Section {
                Stepper(weekLabel, value: $weeksBack, in: 0...52)
                if let totals = list?.totals {
                    LabeledContent("Hours", value: formatMinutes(totals.minutes))
                    LabeledContent("Billable", value: formatMinutes(totals.billableMinutes))
                }
            }
            DraftsSection(kind: .time) { await load() }
            Section("Entries") {
                ForEach(list?.entries ?? []) { entry in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(formatMinutes(entry.minutes)).font(.body.monospacedDigit().weight(.medium))
                            Text(entry.projectName ?? "No project").lineLimit(1)
                            Spacer()
                            EntryStatusBadge(status: entry.status)
                        }
                        Text([Day.label(entry.day), entry.taskTitle, entry.billable ? "Billable" : nil, entry.notes].compactMap { $0 }.joined(separator: " · "))
                            .font(.caption).foregroundStyle(.secondary).lineLimit(2)
                    }
                    .contentShape(.rect)
                    .onTapGesture { if entry.editable { editing = entry } }
                    .swipeActions {
                        if entry.editable {
                            Button("Delete", role: .destructive) {
                                Task { if await runner.run({ try await store.convex.deleteTime(entry.id) }) { await load() } }
                            }
                            Button("Edit") { editing = entry }.tint(.blue)
                        }
                    }
                }
            }
            if config?.approvals == true, !drafts.isEmpty {
                Section {
                    Button { Task { if await runner.run({ try await store.convex.submitTime(drafts.map(\.id)) }) { await load() } } } label: {
                        Label("Submit \(drafts.count) entr\(drafts.count == 1 ? "y" : "ies") for approval", systemImage: "paperplane")
                    }
                }
            }
        }
        .overlay {
            if list?.entries.isEmpty == true { ContentUnavailableView("No time this week", systemImage: "clock", description: Text("Tap + to log time.")) }
            else if list == nil, runner.error == nil { ProgressView() }
        }
        .navigationTitle("Time")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) { Button("Log time", systemImage: "plus") { logging = true } }
        }
        .task { config = try? await store.convex.timeConfig() }
        .task(id: weeksBack) { await load() }
        .refreshable { await load() }
        .sheet(isPresented: $logging) { TimeFormView(projectId: nil) { Task { await load() } } }
        .sheet(item: $editing) { entry in TimeFormView(projectId: entry.projectId, existing: entry) { Task { await load() } } }
    }

    private var drafts: [TimeEntry] {
        (list?.entries ?? []).filter { $0.status == .draft || $0.status == .rejected }
    }

    private var weekLabel: String {
        weeksBack == 0 ? "This week" : weeksBack == 1 ? "Last week" : "\(weeksBack) weeks ago"
    }

    private func load() async {
        let range = range
        await store.syncDrafts()
        await runner.run { list = try await store.convex.myTime(from: range.from, to: range.to) }
    }
}

struct TimeFormView: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    var projectId: ConvexID?
    /// Set to edit this entry instead of logging a new one.
    var existing: TimeEntry?
    var onSaved: () -> Void

    @State private var config: TimeConfig?
    @State private var day = Date()
    @State private var duration = ""
    @State private var project: ConvexID?
    @State private var taskId: ConvexID?
    @State private var tasks: [ProjectTask] = []
    @State private var billable = false
    @State private var notes = ""
    @State private var runner = FormRunner()

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    DatePicker("Date", selection: $day, displayedComponents: .date)
                    TextField("Time, e.g. 1:30", text: $duration)
                        .keyboardType(.numbersAndPunctuation)
                    if config?.projects == true {
                        ProjectPicker(projectId: $project, required: config?.entriesNeedProject == true)
                    }
                    if config?.tasks == true, project != nil, !tasks.isEmpty {
                        Picker("Task", selection: $taskId) {
                            Text("No task").tag(ConvexID?.none)
                            ForEach(tasks) { Text($0.title).tag(Optional($0.id)) }
                        }
                    }
                    Toggle("Billable", isOn: $billable)
                    TextField("Notes", text: $notes, axis: .vertical)
                } footer: {
                    if let minutes = parseDuration(duration) { Text("\(formatMinutes(Double(minutes))) hours") }
                }
                ErrorSection(message: runner.error)
            }
            .disabled(runner.busy)
            .navigationTitle(existing == nil ? "Log time" : "Edit time")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                if config?.approvals == true {
                    ToolbarItem(placement: .primaryAction) {
                        Menu {
                            Button("Save draft") { Task { await save(submit: false) } }
                            Button("Save and submit") { Task { await save(submit: true) } }
                        } label: { Text("Save") }
                        .disabled(parseDuration(duration) == nil)
                    }
                } else {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Save", role: .confirm) { Task { await save(submit: false) } }
                            .disabled(parseDuration(duration) == nil)
                    }
                }
            }
            .task {
                project = projectId
                if let existing, duration.isEmpty {
                    day = Day.date(existing.day) ?? Date()
                    duration = formatMinutes(existing.minutes)
                    billable = existing.billable
                    notes = existing.notes ?? ""
                }
                config = try? await store.convex.timeConfig()
            }
            .task(id: project) {
                // Keep the entry's own task the first time its project loads.
                if let existing, project == existing.projectId, taskId == nil { taskId = existing.taskId } else { taskId = nil }
                guard config?.tasks == true, let project else { tasks = []; return }
                tasks = ((try? await store.convex.projectTasks(project))?.tasks ?? []).filter { !$0.done }
            }
            .avoidsDuoKeyboard()
        }
    }

    private func save(submit: Bool) async {
        guard let minutes = parseDuration(duration) else { return }
        var input = TimeInput(
            day: Day.string(day),
            projectId: project,
            taskId: project == nil ? nil : taskId,
            minutes: minutes,
            billable: billable,
            notes: notes.nilIfBlank,
            submit: submit ? true : nil
        )
        if let existing {
            input.entryId = existing.id
            input.userId = existing.userId
            input.personId = existing.userId == nil ? existing.personId : nil
            if await runner.run({ try await store.convex.updateTime(input) }) {
                onSaved()
                dismiss()
            }
            return
        }
        let saved = await runner.run {
            do {
                try await store.convex.createTime(input)
            } catch let error as NidusError where error == .network {
                // Offline (#96): keep it on the device and send it when Nidus is reachable.
                guard let account = store.draftAccount else { throw error }
                try store.drafts.addTime(input, account: account)
            }
        }
        if saved {
            onSaved()
            dismiss()
        }
    }
}

/// Trips or time saved on this device while offline (#96), with Send now and Discard.
struct DraftsSection: View {
    @Environment(SessionStore.self) private var store
    let kind: OfflineDrafts.Draft.Kind
    var reload: () async -> Void
    @State private var discarding: OfflineDrafts.Draft?

    var body: some View {
        let pending = store.drafts.pending(kind, account: store.draftAccount)
        if !pending.isEmpty {
            Section {
                ForEach(pending) { draft in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(draft.title).font(.body.weight(.medium)).lineLimit(1)
                            Spacer()
                            Label("On this device", systemImage: "icloud.slash").labelStyle(.iconOnly).foregroundStyle(.secondary)
                        }
                        Text([Day.label(draft.day), draft.photoCount > 0 ? "\(draft.photoCount) photo\(draft.photoCount == 1 ? "" : "s")" : nil].compactMap { $0 }.joined(separator: " · "))
                            .font(.caption).foregroundStyle(.secondary)
                        if let error = draft.lastError {
                            Text(error).font(.caption).foregroundStyle(.red)
                        }
                    }
                    .swipeActions {
                        Button("Discard", role: .destructive) { discarding = draft }
                    }
                }
                Button {
                    Task {
                        await store.syncDrafts()
                        await reload()
                    }
                } label: {
                    if store.drafts.syncing { ProgressView() } else { Label("Send now", systemImage: "arrow.up.circle") }
                }
                .disabled(store.drafts.syncing)
            } header: {
                Text("Waiting to send")
            } footer: {
                Text("Saved on this device while Nidus could not be reached. They are sent when you are back online.")
            }
            .confirmationDialog("Discard this draft?", isPresented: Binding(get: { discarding != nil }, set: { if !$0 { discarding = nil } }), titleVisibility: .visible) {
                Button("Discard", role: .destructive) {
                    if let discarding { store.drafts.discard(discarding.id) }
                }
            } message: {
                Text("It was never sent, so it will be gone.")
            }
        }
    }
}
