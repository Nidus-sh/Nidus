import SwiftUI

/// Hand an asset to an account holder or a directory person, or assign it to a location.
struct AssignAssetSheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let asset: AssetDetail
    var done: () -> Void

    enum Holder: String, CaseIterable, Identifiable {
        case person, location
        var id: String { rawValue }
        var label: String { self == .person ? "Person" : "Location" }
    }

    @State private var holder: Holder = .person
    @State private var locationId: ConvexID?
    @State private var locations: [Location] = []
    @State private var scanningLocation = false
    @State private var recipient: Recipient?
    @State private var projectId: ConvexID?
    @State private var notes = ""
    @State private var busy = false
    @State private var error: String?
    /// They are here: make a receipt and hand them this device to sign it.
    @State private var signHere = false
    @State private var signing: ConvexID?

    /// Projects are on and the person may link assets to them (#96).
    private var offersProject: Bool {
        store.has("projects") && store.can("projects.write")
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    LabeledContent("Asset", value: asset.name)
                    LabeledContent("Tag", value: asset.assetTag)
                }
                Section {
                    Picker("Assign to", selection: $holder) {
                        ForEach(Holder.allCases) { Text($0.label).tag($0) }
                    }
                    .pickerStyle(.segmented)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                }
                if holder == .person {
                    Section("Give to") {
                        NavigationLink {
                            RecipientPicker(selection: $recipient)
                        } label: {
                            LabeledContent("Person", value: recipient?.displayName ?? "Choose…")
                        }
                    }
                } else {
                    Section {
                        LocationPicker(title: "Location", locations: locations, selection: $locationId, noneLabel: "Choose…")
                        Button("Scan location label", systemImage: "barcode.viewfinder") { scanningLocation = true }
                    } footer: {
                        Text("For things that live in a place, such as a room display or a shared printer. The asset moves there and nobody signs for it.")
                    }
                }
                if offersProject {
                    Section {
                        ProjectPicker(projectId: $projectId)
                    } footer: {
                        Text("Optional. The asset is added to the project as deployed.")
                    }
                }
                if store.has("receipts"), holder == .person, recipient != nil {
                    Section {
                        Toggle("Sign a receipt on this device now", isOn: $signHere)
                    } footer: {
                        Text("After you assign, hand them this device to sign. You are the witness, and they are emailed a signed copy.")
                    }
                }
                Section {
                    TextField("Notes", text: $notes, axis: .vertical)
                } footer: {
                    if holder == .location {
                        EmptyView()
                    } else if recipient?.isDirectoryOnly == true {
                        Text("This person has no Nidus sign-in, so no acknowledgment is collected.")
                    } else {
                        Text("Account holders are asked to sign for the equipment.")
                    }
                }
                ErrorSection(message: error)
            }
            .disabled(busy)
            .navigationTitle("Assign")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Assign", role: .confirm) { Task { await submit() } }
                        .disabled((holder == .person ? recipient == nil : locationId == nil) || busy)
                }
            }
            .task(id: holder) {
                guard holder == .location, locations.isEmpty else { return }
                locations = (try? await store.convex.locations()) ?? []
            }
            .fullScreenCover(isPresented: $scanningLocation) {
                CodeCaptureView(title: "Scan location") { code in
                    scanningLocation = false
                    Task { await resolveLocation(code) }
                }
            }
            .avoidsDuoKeyboard()
        }
        .fullScreenCover(item: Binding(get: { signing.map(AssignSigning.init) }, set: { signing = $0?.id })) { item in
            InPersonSignView(receiptId: item.id, mode: .inPerson) {
                signing = nil
                done()
                dismiss()
            }
        }
    }

    private struct AssignSigning: Identifiable { let id: ConvexID }

    private func resolveLocation(_ code: String) async {
        let hits = (try? await store.convex.identify(code)) ?? []
        if case let .location(id, _, _) = hits.first(where: { if case .location = $0 { true } else { false } }) {
            if locations.isEmpty { locations = (try? await store.convex.locations()) ?? [] }
            locationId = id
            error = nil
        } else {
            error = "\(code) is not a location label."
        }
    }

    private func submit() async {
        busy = true
        defer { busy = false }
        do {
            var receiptId: ConvexID?
            if holder == .location {
                guard let locationId else { return }
                try await store.convex.assignToLocation(asset.id, locationId: locationId, notes: notes.nilIfBlank)
            } else if let recipient, signHere, store.has("receipts") {
                receiptId = try await store.convex.assignForInPersonReceipt(asset.id, to: recipient, notes: notes.nilIfBlank)
            } else if let recipient {
                try await store.convex.assign(asset.id, to: recipient, notes: notes.nilIfBlank)
            } else {
                return
            }
            if let projectId {
                do {
                    try await store.convex.linkAssetToProject(projectId, assetId: asset.id)
                } catch {
                    // The handout is saved; say what did not happen instead of failing the sheet.
                    done()
                    self.error = "Assigned, but not added to the project: \(error.localizedDescription)"
                    return
                }
            }
            if let receiptId {
                signing = receiptId
                return
            }
            done()
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// Take an asset back into stock.
struct ReturnAssetSheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let asset: AssetDetail
    var done: () -> Void

    @State private var condition: AssetCondition = .good
    @State private var locationId: ConvexID?
    @State private var locations: [Location] = []
    @State private var notes = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    LabeledContent("Asset", value: asset.name)
                    if let holder = asset.assigneeName { LabeledContent("From", value: holder) }
                }
                Section {
                    Picker("Condition", selection: $condition) {
                        ForEach(AssetCondition.allCases) { Text($0.label).tag($0) }
                    }
                    LocationPicker(title: "Return to", locations: locations, selection: $locationId, noneLabel: "Keep current")
                    TextField("Notes", text: $notes, axis: .vertical)
                }
                ErrorSection(message: error)
            }
            .disabled(busy)
            .navigationTitle("Return")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Return", role: .confirm) { Task { await submit() } }.disabled(busy)
                }
            }
            .task {
                condition = asset.condition == .unknown ? .good : asset.condition
                locations = (try? await store.convex.locations()) ?? []
            }
            .avoidsDuoKeyboard()
        }
    }

    private func submit() async {
        busy = true
        defer { busy = false }
        do {
            try await store.convex.returnToStock(asset.id, condition: condition, locationId: locationId, notes: notes.nilIfBlank)
            done()
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// Move an asset to another location (records a transfer).
struct MoveAssetSheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let asset: AssetDetail
    var done: () -> Void

    @State private var locationId: ConvexID?
    @State private var locations: [Location] = []
    @State private var note = ""
    @State private var busy = false
    @State private var error: String?
    @State private var scanning = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    LabeledContent("Asset", value: asset.name)
                    LabeledContent("Now at", value: asset.locationName ?? "No location")
                }
                Section {
                    LocationPicker(title: "Move to", locations: locations.filter { $0.id != asset.locationId }, selection: $locationId, noneLabel: "Choose…")
                    Button("Scan location label", systemImage: "barcode.viewfinder") { scanning = true }
                    TextField("Note", text: $note, axis: .vertical)
                }
                ErrorSection(message: error)
            }
            .disabled(busy)
            .navigationTitle("Move")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Move", role: .confirm) { Task { await submit() } }
                        .disabled(locationId == nil || busy)
                }
            }
            .task { locations = (try? await store.convex.locations()) ?? [] }
            .fullScreenCover(isPresented: $scanning) {
                CodeCaptureView(title: "Scan location") { code in
                    scanning = false
                    Task { await resolveLocation(code) }
                }
            }
            .avoidsDuoKeyboard()
        }
    }

    private func resolveLocation(_ code: String) async {
        let hits = (try? await store.convex.identify(code)) ?? []
        if case let .location(id, _, _) = hits.first(where: { if case .location = $0 { true } else { false } }) {
            locationId = id
            error = nil
        } else {
            error = "\(code) is not a location label."
        }
    }

    private func submit() async {
        guard let locationId else { return }
        busy = true
        defer { busy = false }
        do {
            try await store.convex.moveAsset(asset.id, to: locationId, from: asset.locationId, note: note.nilIfBlank)
            done()
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// Searchable picker over account holders and directory people.
struct RecipientPicker: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Binding var selection: Recipient?
    @State private var search = ""
    @State private var results: [Recipient] = []
    @State private var more = false
    @State private var error: String?

    var body: some View {
        List {
            ErrorSection(message: error)
            ForEach(results) { person in
                Button {
                    selection = person
                    dismiss()
                } label: {
                    PersonRow(name: person.displayName, detail: person.email ?? person.detail, directoryOnly: person.isDirectoryOnly)
                }
                .tint(.primary)
            }
            if more {
                Text("More people match. Type more of the name.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
        .navigationTitle("Choose person")
        .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Name or email")
        .task(id: search) {
            try? await Task.sleep(for: .milliseconds(250))
            guard !Task.isCancelled else { return }
            do {
                let result = try await store.convex.recipients(search, limit: 30)
                results = result.recipients
                more = result.more
                error = nil
            } catch is CancellationError {
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}

struct PersonRow: View {
    let name: String
    let detail: String?
    var directoryOnly = false

    var body: some View {
        HStack(spacing: 12) {
            Text(initials)
                .font(.subheadline.weight(.semibold))
                .frame(width: 36, height: 36)
                .background(.tint.opacity(0.15), in: .circle)
                .foregroundStyle(.tint)
            VStack(alignment: .leading, spacing: 2) {
                Text(name)
                if let detail {
                    Text(detail).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                }
            }
            Spacer()
            if directoryOnly {
                Text("Directory").font(.caption2).foregroundStyle(.secondary)
            }
        }
    }

    private var initials: String {
        let parts = name.split(separator: " ").prefix(2)
        return parts.compactMap(\.first).map(String.init).joined().uppercased()
    }
}

/// Add an asset to a project (#96), from its page or after a scan.
struct AddAssetToProjectSheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let asset: AssetDetail
    var done: () -> Void

    @State private var projectId: ConvexID?
    @State private var role = "deployed"
    @State private var runner = FormRunner()

    private static let roles: [(String, String)] = [("deployed", "Deployed"), ("replaced", "Replaced"), ("loaned", "Loaned"), ("other", "Other")]

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    LabeledContent("Asset", value: asset.name)
                    LabeledContent("Tag", value: asset.assetTag)
                }
                Section {
                    ProjectPicker(projectId: $projectId)
                    Picker("Role", selection: $role) {
                        ForEach(Self.roles, id: \.0) { Text($0.1).tag($0.0) }
                    }
                } footer: {
                    Text("Replaced assets are left out of the project's cost.")
                }
                ErrorSection(message: runner.error)
            }
            .disabled(runner.busy)
            .navigationTitle("Add to project")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add", role: .confirm) {
                        Task {
                            guard let projectId else { return }
                            if await runner.run({ try await store.convex.linkAssetToProject(projectId, assetId: asset.id, role: role) }) {
                                done()
                                dismiss()
                            }
                        }
                    }
                    .disabled(projectId == nil || runner.busy)
                }
            }
        }
    }
}
