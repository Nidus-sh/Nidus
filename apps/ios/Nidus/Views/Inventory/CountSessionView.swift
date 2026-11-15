import SwiftUI

/// A stock count kept on the device until it syncs (`counts:sync`), like the
/// old field app. Scanning a code again adds one to its line. Lines go up in
/// batches of 40 under one session key, and accepted batches are locked, so a
/// dropped connection resumes where it stopped.
struct CountDraft: Codable, Equatable {
    var sessionKey = "ios-\(UUID().uuidString)"
    var locationCode = ""
    var lines: [CountLineInput] = []
    var syncedKeys: Set<String> = []

    private static let key = "nidus.countDraft"

    static func load() -> CountDraft {
        guard let data = UserDefaults.standard.data(forKey: key),
              let draft = try? JSONDecoder().decode(CountDraft.self, from: data)
        else { return CountDraft() }
        return draft
    }

    func save() {
        if let data = try? JSONEncoder().encode(self) {
            UserDefaults.standard.set(data, forKey: Self.key)
        }
    }

    mutating func add(_ code: String) {
        // Synced lines are locked, so a repeat scan after a sync starts a new line.
        guard let index = lines.firstIndex(where: { $0.scannedCode == code && !syncedKeys.contains($0.clientLineKey) }) else {
            lines.insert(CountLineInput(clientLineKey: "l-\(UUID().uuidString.prefix(12))", scannedCode: code, countedQuantity: 1), at: 0)
            return
        }
        lines[index].countedQuantity += 1
    }
}

struct CountSessionView: View {
    @Environment(SessionStore.self) private var store
    @State private var draft = CountDraft.load()
    @State private var scanning = false
    @State private var scanningLocation = false
    @State private var typed = ""
    @State private var syncing = false
    @State private var message: String?
    @State private var confirmDiscard = false

    var body: some View {
        List {
            Section {
                HStack {
                    TextField("Location code (optional)", text: $draft.locationCode)
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                    Button("Scan location", systemImage: "barcode.viewfinder") { scanningLocation = true }
                        .labelStyle(.iconOnly)
                }
                HStack {
                    TextField("Add a code", text: $typed)
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                        .onSubmit(addTyped)
                    Button("Add", action: addTyped).disabled(ScanCode.normalize(typed).isEmpty)
                }
            } footer: {
                Text("Scan each item. Scanning the same code again adds one. Asset tags count as 1; SKUs count stock on hand at the location.")
            }

            if let message {
                Section { Text(message).font(.subheadline) }
            }

            Section("Lines (\(draft.lines.count))") {
                if draft.lines.isEmpty {
                    Text("Nothing counted yet").foregroundStyle(.secondary)
                }
                ForEach($draft.lines) { $line in
                    let locked = draft.syncedKeys.contains(line.clientLineKey)
                    HStack {
                        Text(line.scannedCode).monospaced()
                        if locked { Image(systemName: "checkmark.icloud").foregroundStyle(.green) }
                        Spacer()
                        Stepper("\(line.countedQuantity)", value: $line.countedQuantity, in: 0...1_000_000)
                            .fixedSize()
                            .disabled(locked)
                    }
                    .deleteDisabled(locked)
                }
                .onDelete { draft.lines.remove(atOffsets: $0) }
            }
        }
        .navigationTitle("Count stock")
        .safeAreaInset(edge: .bottom) {
            HStack(spacing: 12) {
                Button { scanning = true } label: {
                    Label("Scan", systemImage: "barcode.viewfinder").frame(maxWidth: .infinity)
                }
                .buttonStyle(.glass)
                Button { Task { await sync() } } label: {
                    Group {
                        if syncing { ProgressView() } else { Label("Sync", systemImage: "arrow.triangle.2.circlepath") }
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(.glassProminent)
                .disabled(syncing || pending.isEmpty)
            }
            .controlSize(.large)
            // The same column as the form above it in wide windows.
            .frame(maxWidth: 900)
            .padding(.horizontal, 20)
            .padding(.vertical)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Discard", systemImage: "trash", role: .destructive) { confirmDiscard = true }
                    .disabled(draft.lines.isEmpty)
            }
        }
        .confirmationDialog("Discard this count?", isPresented: $confirmDiscard, titleVisibility: .visible) {
            Button("Discard", role: .destructive) {
                draft = CountDraft()
                message = nil
            }
        } message: {
            Text("Lines not synced yet are removed from this device.")
        }
        .onChange(of: draft) { _, value in value.save() }
        .fullScreenCover(isPresented: $scanning) {
            CodeCaptureView(title: "Count") { code in
                draft.add(code)
                message = "Counted \(code)"
            }
        }
        .fullScreenCover(isPresented: $scanningLocation) {
            CodeCaptureView(title: "Scan location") { code in
                draft.locationCode = code.hasPrefix("LOC:") ? String(code.dropFirst(4)) : code
                scanningLocation = false
            }
        }
    }

    private var pending: [CountLineInput] {
        draft.lines.filter { !draft.syncedKeys.contains($0.clientLineKey) }.reversed()
    }

    private func addTyped() {
        let code = ScanCode.normalize(typed)
        guard !code.isEmpty else { return }
        draft.add(code)
        typed = ""
    }

    private func sync() async {
        syncing = true
        defer { syncing = false }
        var applied = 0.0
        var unresolved = 0.0
        let lines = pending
        let location = draft.locationCode.nilIfBlank
        for start in stride(from: 0, to: lines.count, by: 40) {
            let batch = Array(lines[start..<min(start + 40, lines.count)])
            message = "Syncing \(min(start + 40, lines.count)) of \(lines.count)…"
            do {
                let result = try await store.convex.syncCount(sessionKey: draft.sessionKey, locationCode: location, lines: batch)
                applied += result.applied ?? 0
                unresolved += result.unresolved ?? 0
                draft.syncedKeys.formUnion(batch.map(\.clientLineKey))
            } catch {
                message = "\(error.localizedDescription) \(draft.syncedKeys.count) of \(draft.lines.count) lines are synced. Tap Sync to send the rest."
                return
            }
        }
        draft = CountDraft()
        message = "Synced. \(applied.whole) lines applied" + (unresolved > 0 ? ", \(unresolved.whole) codes not recognized (flagged for review)." : ".")
    }
}
