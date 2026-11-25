import SwiftUI

// MARK: - Linked projects

/// Projects an asset or invoice is linked to (web `RecordProjects`). Nothing while Projects is off or there are none.
struct RecordProjectsSection: View {
    @Environment(SessionStore.self) private var store
    /// "asset", "invoice" or "ticket".
    let kind: String
    let targetId: ConvexID
    /// Changes when the page reloads.
    var refresh: Int = 0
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
                Section("Projects") {
                    ForEach(projects) { project in
                        RouteLink(Route.project(project.id)) {
                            HStack {
                                VStack(alignment: .leading) {
                                    Text(project.name + (project.code.map { " (\($0))" } ?? ""))
                                    if let role = project.role { Text(role.capitalized).font(.caption).foregroundStyle(.secondary) }
                                }
                                Spacer()
                                Text(project.status.replacingOccurrences(of: "_", with: " ").capitalized)
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
            }
        }
        .task(id: "\(targetId)|\(refresh)") {
            guard store.has("projects"), store.can("projects.read") else { projects = []; return }
            struct R: Decodable { let projects: [Linked] }
            let args = Args(values: ["kind": AnyEncodable(kind), "targetId": AnyEncodable(targetId)])
            projects = ((try? await store.convex.query("projects:forTarget", args)) as R?)?.projects ?? []
        }
    }
}

// MARK: - Lease return

nonisolated enum WipeMethod {
    static let order = ["nist_clear", "nist_purge", "none", "not_applicable"]
    static let labels = [
        "nist_clear": "Cleared (NIST 800-88 Clear)",
        "nist_purge": "Purged (NIST 800-88 Purge)",
        "physical": "Physically destroyed",
        "none": "Not wiped",
        "not_applicable": "No storage",
    ]
}

/// Sending leased or rented gear back to the lessor (web `LeaseReturn`).
struct LeaseReturnSection: View {
    @Environment(SessionStore.self) private var store
    let asset: AssetDetail
    var refresh: Int = 0
    let changed: () async -> Void
    @State private var state: LeaseState?
    @State private var returning = false
    @State private var error: String?

    struct LeaseState: Decodable {
        struct Lease: Decodable { let name: String; let vendor: String? }
        struct Returned: Decodable {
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

    var body: some View {
        Group {
            if let state, state.returned != nil || state.canReturn || state.assetHeld {
                Section {
                    if let returned = state.returned {
                        LabeledContent("Returned", value: Self.day(returned.returnedDay))
                        if let lessor = returned.lessor { LabeledContent("To", value: lessor) }
                        LabeledContent("Data wipe", value: WipeMethod.labels[returned.wipeMethod] ?? returned.wipeMethod)
                        if let ref = returned.wipeCertificateRef { LabeledContent("Wipe certificate", value: ref) }
                        if let notes = returned.notes { Text(notes).foregroundStyle(.secondary) }
                        if state.canUndo {
                            Button("Undo return", systemImage: "arrow.uturn.backward") {
                                Task {
                                    do {
                                        try await store.convex.call("mutation", "leaseReturns:undoReturn", Args(values: ["assetId": AnyEncodable(asset.id)]))
                                        await changed()
                                    } catch { self.error = error.localizedDescription }
                                }
                            }
                        }
                    } else if state.assetHeld {
                        Text("Take it back from its holder before returning it to the lessor.").foregroundStyle(.secondary)
                    } else {
                        Button("Return to lessor", systemImage: "arrow.uturn.left.square") { returning = true }
                    }
                    if let error { Text(error).foregroundStyle(.red).font(.caption) }
                } header: {
                    Text("Lease return")
                } footer: {
                    if state.returned == nil, !state.assetHeld {
                        Text(state.lease.map { "Covered by \($0.name). Recording the return retires the asset; you can undo it." }
                             ?? "Recording the return retires the asset; you can undo it.")
                    }
                }
            }
        }
        .task(id: "\(asset.id)|\(asset.ownershipOrOwned.rawValue)|\(refresh)") {
            guard asset.ownershipOrOwned != .owned else { state = nil; return }
            state = try? await store.convex.query("leaseReturns:forAsset", Args(values: ["assetId": AnyEncodable(asset.id)]))
        }
        .sheet(isPresented: $returning) {
            ReturnToLessorView(assetId: asset.id, lessor: state?.lease?.vendor ?? "") { Task { await changed() } }
        }
    }

    static func day(_ text: String) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f.date(from: text)?.formatted(date: .abbreviated, time: .omitted) ?? text
    }
}

private struct ReturnToLessorView: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let assetId: ConvexID
    let lessor: String
    let done: () -> Void
    @State private var day = Date()
    @State private var to = ""
    @State private var wipe = "nist_purge"
    @State private var wipeRef = ""
    @State private var notes = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    DatePicker("Returned on", selection: $day, displayedComponents: .date)
                    TextField("Returned to", text: $to, prompt: Text("Lessor"))
                    Picker("Data wipe", selection: $wipe) {
                        ForEach(WipeMethod.order, id: \.self) { Text(WipeMethod.labels[$0]!).tag($0) }
                    }
                    TextField("Wipe certificate number", text: $wipeRef)
                } footer: {
                    Text("Records how and when it went back, and retires the asset. You can undo it.")
                }
                Section {
                    TextField("Return authorization, courier, tracking number", text: $notes, axis: .vertical).lineLimit(3...6)
                } header: {
                    Text("Notes")
                } footer: {
                    if wipe == "none" { Text("Say why the device went back without a data wipe.") }
                }
                ErrorSection(message: error)
            }
            .disabled(busy)
            .navigationTitle("Return to lessor")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Record", role: .confirm) { Task { await save() } }
                        .disabled(busy || (wipe == "none" && notes.nilIfBlank == nil))
                }
            }
            .onAppear { if to.isEmpty { to = lessor } }
        }
    }

    private func save() async {
        busy = true
        defer { busy = false }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        var args = Args()
        args["assetId"] = assetId
        args["returnedDay"] = f.string(from: day)
        args["wipeMethod"] = wipe
        args["lessor"] = to.nilIfBlank
        args["wipeCertificateRef"] = wipeRef.nilIfBlank
        args["notes"] = notes.nilIfBlank
        do {
            try await store.convex.call("mutation", "leaseReturns:returnToLessor", args)
            done()
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}
