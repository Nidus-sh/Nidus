import QuickLook
import SwiftUI

// Staff receipts on iPhone, iPad and Mac. IT hands this device to the person,
// who checks the items and signs on the screen. IT is recorded as the witness
// and the server emails the person a signed PDF. See DECISIONS.md "Signing in person".

private func canHandOut(_ store: SessionStore) -> Bool {
    store.has("receipts") && (store.can("assets.assign") || store.can("inventory.write"))
}

// MARK: - Receipts list

/// Every receipt the person can see, to find one fast on a phone: search by
/// person, email, reference (AB12-CD34) or an item's tag or serial, and filter
/// by status. IT sees the whole company; anyone can switch to their own.
struct ReceiptListView: View {
    @Environment(SessionStore.self) private var store

    enum Scope: String, CaseIterable, Identifiable {
        case company, mine
        var id: String { rawValue }
        var label: String { self == .company ? "Everyone" : "Mine" }
    }

    @State private var scope: Scope = .company
    @State private var status: ReceiptStatus?
    @State private var search = ""
    @State private var receipts: [ReceiptSummary]?
    @State private var capped = false
    @State private var error: String?

    private var canCompany: Bool { store.can("people.read") }
    private var canMine: Bool { store.can("acknowledgments.respond") }
    private var effectiveScope: Scope { canCompany ? scope : .mine }

    /// Own receipts are few, so they are filtered here; the company list searches on the server.
    private var shown: [ReceiptSummary] {
        guard let receipts else { return [] }
        guard effectiveScope == .mine else { return receipts }
        let needle = Self.key(search)
        return receipts.filter { row in
            (status == nil || row.status == status)
                && (needle.isEmpty || Self.key(row.reference).contains(needle) || Self.key(row.recipientName).contains(needle))
        }
    }

    var body: some View {
        List {
            if canCompany, canMine {
                Section {
                    Picker("Show", selection: $scope) {
                        ForEach(Scope.allCases) { Text($0.label).tag($0) }
                    }
                    .pickerStyle(.segmented)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                }
            }
            ErrorSection(message: error)
            Section {
                ForEach(shown) { row in
                    RouteLink(Route.receipt(row.id)) {
                        ReceiptListRow(row: row, showsRecipient: effectiveScope == .company)
                    }
                }
            } footer: {
                if capped, effectiveScope == .company {
                    Text(search.isEmpty
                        ? "Showing the newest 100. Search for a person, reference or asset tag to find older ones."
                        : "Showing the first 100 matches among recent receipts. Type more to narrow it down.")
                }
            }
        }
        .overlay {
            if receipts == nil, error == nil {
                ProgressView()
            } else if receipts != nil, shown.isEmpty {
                if search.isEmpty, status == nil {
                    ContentUnavailableView("No receipts", systemImage: "signature")
                } else {
                    ContentUnavailableView.search(text: search)
                }
            }
        }
        .navigationTitle("Receipts")
        .searchable(text: $search, prompt: effectiveScope == .company ? "Person, reference, tag or serial" : "Reference")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Picker("Status", selection: $status) {
                        Text("Any status").tag(ReceiptStatus?.none)
                        ForEach(ReceiptStatus.allCases) { Text($0.filterLabel).tag(ReceiptStatus?.some($0)) }
                    }
                } label: {
                    Label("Status", systemImage: status == nil ? "line.3.horizontal.decrease.circle" : "line.3.horizontal.decrease.circle.fill")
                }
            }
        }
        .task(id: LoadKey(scope: effectiveScope, status: status, search: effectiveScope == .company ? search : "")) {
            // Wait for typing to pause before asking the server.
            if receipts != nil, !search.isEmpty { try? await Task.sleep(for: .milliseconds(300)) }
            guard !Task.isCancelled else { return }
            await load()
        }
        .refreshable { await load() }
    }

    private struct LoadKey: Equatable {
        let scope: Scope
        let status: ReceiptStatus?
        let search: String
    }

    private static func key(_ value: String) -> String {
        value.lowercased().filter { !$0.isWhitespace && $0 != "-" }
    }

    private func load() async {
        do {
            let list = effectiveScope == .company
                ? try await store.convex.companyReceipts(status: status, search: search)
                : try await store.convex.myReceipts()
            receipts = list.receipts
            capped = list.capped ?? false
            error = nil
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// A receipt in the list: who it is for, its reference, items and date.
struct ReceiptListRow: View {
    let row: ReceiptSummary
    var showsRecipient = true

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .firstTextBaseline) {
                if showsRecipient {
                    Text(row.recipientName).font(.body.weight(.medium)).lineLimit(1)
                } else {
                    Text(row.reference).monospaced().font(.body.weight(.medium))
                }
                Spacer(minLength: 8)
                ReceiptStatusBadge(status: row.status, changed: row.itemsChanged == true)
            }
            HStack(spacing: 4) {
                if showsRecipient {
                    Text(row.reference).monospaced()
                    Text("·")
                }
                Text("\(row.lineCount.whole) \(row.lineCount == 1 ? "item" : "items")")
                Text("·")
                Text((row.signedAt ?? row.requestedAt).date.formatted(date: .abbreviated, time: .omitted))
            }
            .font(.caption)
            .foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Person page section

/// Receipts on a person's page, with "Sign on this device" for IT.
struct PersonReceiptsSection: View {
    @Environment(SessionStore.self) private var store
    let target: ReceiptTarget
    let name: String

    @State private var receipts: [ReceiptSummary]?
    @State private var requesting = false
    @State private var signing: ConvexID?

    var body: some View {
        if store.has("receipts"), store.can("people.read") || canHandOut(store) {
            Section {
                if canHandOut(store) {
                    Button("Sign a receipt on this device", systemImage: "ipad.and.iphone") { requesting = true }
                }
                ForEach(receipts ?? []) { row in
                    RouteLink(Route.receipt(row.id)) {
                        ReceiptRow(row: row)
                    }
                }
                if receipts?.isEmpty == true {
                    Text("No receipts yet").foregroundStyle(.secondary)
                }
            } header: {
                Text("Receipts")
            } footer: {
                if canHandOut(store) {
                    Text("Pick what \(name) is getting and hand them this device to sign. They are emailed a signed copy.")
                }
            }
            .task { await load() }
            .sheet(isPresented: $requesting, onDismiss: { Task { await load() } }) {
                RequestReceiptSheet(target: target) { created in
                    if created.inPerson { signing = created.receiptId }
                }
            }
            .fullScreenCover(item: Binding(get: { signing.map(SigningID.init) }, set: { signing = $0?.id })) { item in
                InPersonSignView(receiptId: item.id, mode: .inPerson) {
                    signing = nil
                    Task { await load() }
                }
            }
        }
    }

    private func load() async {
        receipts = (try? await store.convex.receipts(for: target))?.receipts ?? receipts
    }
}

private struct SigningID: Identifiable {
    let id: ConvexID
}

struct ReceiptRow: View {
    let row: ReceiptSummary

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack {
                Text(row.reference).monospaced().font(.body.weight(.medium))
                Spacer()
                ReceiptStatusBadge(status: row.status, changed: row.itemsChanged == true)
            }
            Text("\(row.lineCount.whole) \(row.lineCount == 1 ? "item" : "items") · \(row.requestedAt.date.formatted(date: .abbreviated, time: .omitted))")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
    }
}

struct ReceiptStatusBadge: View {
    let status: ReceiptStatus
    var changed = false

    var body: some View {
        Text(changed ? "Items changed" : status.label)
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .foregroundStyle(color)
            .background(color.opacity(0.15), in: .capsule)
    }

    private var color: Color {
        if changed { return .red }
        switch status {
        case .pending: return .orange
        case .signed: return .green
        case .declined: return .red
        case .revoked, .superseded: return .gray
        }
    }
}

// MARK: - Pick items

/// What goes on the receipt: assets the person holds and stock issued to them.
struct RequestReceiptSheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let target: ReceiptTarget
    var created: (CreatedReceipt) -> Void

    @State private var candidates: ReceiptCandidates?
    @State private var picked: Set<String> = []
    @State private var note = ""
    @State private var runner = FormRunner()

    var body: some View {
        NavigationStack {
            Form {
                if let candidates {
                    if !candidates.reachable {
                        Section { Text(candidates.reason ?? "This person can't get a receipt.").foregroundStyle(.red) }
                    }
                    if !candidates.assets.isEmpty {
                        Section("Assets they hold") {
                            ForEach(candidates.assets) { row in
                                PickToggle(key: "a:\(row.assignmentId)", picked: $picked, title: row.name, detail: row.assetTag, onReceipt: row.onReceipt)
                            }
                        }
                    }
                    if !candidates.stock.isEmpty {
                        Section("Stock issued to them") {
                            ForEach(candidates.stock) { row in
                                PickToggle(key: "s:\(row.movementId)", picked: $picked, title: "\(row.quantity.whole) \(row.unit) · \(row.name)", detail: row.sku, onReceipt: row.onReceipt)
                            }
                        }
                    }
                    if candidates.assets.isEmpty, candidates.stock.isEmpty {
                        Section { Text("They hold no assets and have no stock issued that you can list.").foregroundStyle(.secondary) }
                    }
                    Section {
                        TextField("Note for them (optional)", text: $note, axis: .vertical)
                    } footer: {
                        if let email = candidates.emailTo {
                            Text("After they sign, a signed copy (PDF) is emailed to \(email).")
                        } else {
                            Text("They have no email address, so no signed copy is emailed.")
                        }
                    }
                    ErrorSection(message: runner.error)
                    Section {
                        Button {
                            Task { await submit(inPerson: true) }
                        } label: {
                            Label("Hand over and sign here (\(picked.count))", systemImage: "signature")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(picked.isEmpty || !candidates.reachable || runner.busy)
                        if candidates.emailTo != nil {
                            Button("Email them a link instead") { Task { await submit(inPerson: false) } }
                                .frame(maxWidth: .infinity)
                                .disabled(picked.isEmpty || !candidates.reachable || runner.busy)
                        }
                    }
                    .listRowBackground(Color.clear)
                } else {
                    ProgressView().frame(maxWidth: .infinity)
                }
            }
            .navigationTitle("Receipt for \(candidates?.recipientName ?? "them")")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
            }
            .task { await load() }
            .avoidsDuoKeyboard()
        }
    }

    private func load() async {
        do {
            let result = try await store.convex.receiptCandidates(target)
            candidates = result
            // Default: everything not already on a pending or signed receipt.
            picked = Set(result.assets.filter { $0.onReceipt == nil }.map { "a:\($0.assignmentId)" }
                + result.stock.filter { $0.onReceipt == nil }.map { "s:\($0.movementId)" })
        } catch {
            runner.error = error.localizedDescription
        }
    }

    private func submit(inPerson: Bool) async {
        var result: CreatedReceipt?
        let ok = await runner.run {
            result = try await store.convex.requestReceipt(
                target,
                assignmentIds: picked.filter { $0.hasPrefix("a:") }.map { String($0.dropFirst(2)) },
                stockMovementIds: picked.filter { $0.hasPrefix("s:") }.map { String($0.dropFirst(2)) },
                note: note.nilIfBlank,
                signInPerson: inPerson
            )
        }
        if ok, let result {
            dismiss()
            created(result)
        }
    }
}

private struct PickToggle: View {
    let key: String
    @Binding var picked: Set<String>
    let title: String
    let detail: String
    let onReceipt: ReceiptCandidates.Asset.OnReceipt?

    var body: some View {
        Toggle(isOn: Binding(get: { picked.contains(key) }, set: { on in
            if on { picked.insert(key) } else { picked.remove(key) }
        })) {
            Text(title)
            Text(detail).monospaced()
            if let onReceipt {
                Text("\(onReceipt.status == "pending" ? "Waiting on" : "Already signed on") \(onReceipt.reference)")
            }
        }
    }
}

// MARK: - One receipt

struct ReceiptDetailView: View {
    @Environment(SessionStore.self) private var store
    let receiptId: ConvexID

    @State private var state: Loadable<ReceiptDetail> = .loading
    @State private var signing: InPersonSignView.Mode?
    @State private var runner = FormRunner()
    @State private var pdfURL: URL?
    @State private var sendingCopy = false

    var body: some View {
        LoadableView(state: state, retry: load) { receipt in
            List {
                Section {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Receipt \(receipt.reference)").font(.title2.bold()).monospaced()
                        HStack {
                            ReceiptStatusBadge(status: receipt.status, changed: !receipt.changes.isEmpty)
                            Text("For \(receipt.recipientName)").foregroundStyle(.secondary)
                        }
                    }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 8, leading: 4, bottom: 8, trailing: 4))
                }
                if !receipt.verification.intact {
                    Section {
                        Label("This receipt no longer matches its fingerprint. Reissue it on the web.", systemImage: "exclamationmark.shield.fill")
                            .foregroundStyle(.red)
                    }
                }
                ErrorSection(message: runner.error)
                if let notice = runner.notice {
                    Section { Label(notice, systemImage: "checkmark.circle").foregroundStyle(.green) }
                }
                if receipt.canSignInPerson {
                    Section {
                        Button {
                            signing = .inPerson
                        } label: {
                            Label("Sign on this device", systemImage: "signature").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.borderedProminent)
                    } footer: {
                        Text("Hand this device to \(receipt.recipientName). You are recorded as the witness\(receipt.email.to.map { ", and a signed copy goes to \($0)" } ?? "").")
                    }
                    .listRowBackground(Color.clear)
                } else if receipt.canSign {
                    Section {
                        Button {
                            signing = .own
                        } label: {
                            Label("Sign this receipt", systemImage: "signature").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.borderedProminent)
                    }
                    .listRowBackground(Color.clear)
                }

                if receipt.canDownload || receipt.canSendCopy {
                    Section {
                        if receipt.canDownload {
                            Button("Download PDF", systemImage: "arrow.down.doc") {
                                Task { await runner.run { pdfURL = try await store.convex.downloadSignedPdf(receipt.id) } }
                            }
                            .disabled(runner.busy)
                        }
                        if receipt.canSendCopy {
                            Button("Send a copy", systemImage: "paperplane") { sendingCopy = true }
                        }
                    } footer: {
                        Text("The signed PDF opens in Quick Look, where you can share it, print it, or save it to Files.")
                    }
                }

                ReceiptItemsSection(lines: receipt.lines, changes: receipt.changes, note: receipt.note)

                if !receipt.extraCopies.isEmpty {
                    Section("Copies sent") {
                        ForEach(receipt.extraCopies, id: \.requestedAt) { copy in
                            LabeledContent {
                                Text(deliveryLabel(copy.delivery))
                            } label: {
                                Text(copy.name.map { "\($0) · \(copy.to)" } ?? copy.to)
                                Text("\(copy.requestedAt.date.formatted(date: .abbreviated, time: .shortened))\(copy.byName.map { " by \($0)" } ?? "")")
                            }
                        }
                    }
                }

                if let signedAt = receipt.signedAt {
                    Section("Signature") {
                        LabeledContent("Signed as", value: receipt.signerName ?? receipt.recipientName)
                        LabeledContent("When", value: signedAt.date.formatted(date: .abbreviated, time: .shortened))
                        if let how = receipt.howSigned { LabeledContent("How", value: how) }
                        if let to = receipt.signedCopy.to {
                            LabeledContent("Signed copy", value: "\(to) · \(deliveryLabel(receipt.signedCopy.delivery))")
                        }
                        if receipt.canResendSignedCopy {
                            Button("Resend their copy", systemImage: "envelope") {
                                Task {
                                    if await runner.run({ try await store.convex.resendSignedCopy(receipt.id) }) {
                                        runner.notice = "The signed copy is on its way."
                                        await load()
                                    }
                                }
                            }
                        }
                    }
                }
                if let reason = receipt.declineReason {
                    Section("Declined") { Text(reason) }
                }
                Section {
                    LabeledContent("Requested", value: "\(receipt.requestedAt.date.formatted(date: .abbreviated, time: .shortened))\(receipt.requestedByName.map { " by \($0)" } ?? "")")
                }
            }
        }
        .navigationTitle("Receipt")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
        .fullScreenCover(item: $signing) { mode in
            InPersonSignView(receiptId: receiptId, mode: mode) {
                signing = nil
                Task { await load() }
            }
        }
        .quickLookPreview($pdfURL)
        .sheet(isPresented: $sendingCopy, onDismiss: { Task { await load() } }) {
            SendReceiptCopySheet(receiptId: receiptId, reference: state.value?.reference ?? "") { to in
                runner.notice = "The signed copy is on its way to \(to)."
            }
        }
    }

    private func deliveryLabel(_ delivery: String?) -> String {
        switch delivery {
        case "queued": "Sending"
        case "sent": "Sent"
        case "failed": "Failed to send"
        case "not_configured": "Email is not set up"
        default: "Not sent"
        }
    }

    private func load() async {
        do {
            if let receipt = try await store.convex.receipt(receiptId) {
                state = .loaded(receipt)
            } else {
                state = .failed("This receipt was not found, or it belongs to someone else.")
            }
        } catch {
            if state.value == nil { state = .failed(error.localizedDescription) }
        }
    }
}

struct ReceiptItemsSection: View {
    let lines: [ReceiptLineView]
    let changes: [ReceiptDetail.Change]
    let note: String?

    var body: some View {
        Section("Items (\(lines.count))") {
            if let note { Text(note) }
            ForEach(Array(lines.enumerated()), id: \.offset) { index, line in
                LabeledContent {
                    Text(line.quantityText)
                } label: {
                    Text(line.name)
                    Text(line.serial.map { "\(line.code) · SN \($0)" } ?? line.code).monospaced()
                    if let change = changes.first(where: { Int($0.index) == index }) {
                        Text("Changed: \(change.reason)").foregroundStyle(.red)
                    }
                }
            }
        }
    }
}

// MARK: - Send a copy

/// Email the signed PDF to someone found in people and the directory, or to a typed address.
struct SendReceiptCopySheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let receiptId: ConvexID
    let reference: String
    var sent: (String) -> Void

    @State private var person: Recipient?
    @State private var email = ""
    @State private var runner = FormRunner()

    private var ready: Bool {
        person != nil || email.trimmingCharacters(in: .whitespaces).wholeMatch(of: /[^\s@]+@[^\s@]+/) != nil
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    NavigationLink {
                        RecipientPicker(selection: $person)
                    } label: {
                        LabeledContent("Person", value: person?.displayName ?? "Search…")
                    }
                    if let person {
                        Text(person.email ?? "Their address on file is used.").font(.caption).foregroundStyle(.secondary)
                    }
                } header: {
                    Text("From people and the directory")
                }
                Section {
                    TextField("name@example.com", text: $email)
                        .textContentType(.emailAddress)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                } header: {
                    Text("Or an email address")
                } footer: {
                    Text("The signed PDF of receipt \(reference) is attached to the email.")
                }
                ErrorSection(message: runner.error)
            }
            .onChange(of: person) { _, picked in if picked != nil { email = "" } }
            .onChange(of: email) { _, typed in if !typed.isEmpty { person = nil } }
            .disabled(runner.busy)
            .navigationTitle("Send a copy")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Send", role: .confirm) { Task { await send() } }
                        .disabled(!ready || runner.busy)
                }
            }
            .avoidsDuoKeyboard()
        }
    }

    private func send() async {
        var to = ""
        let ok = await runner.run {
            to = try await store.convex.sendSignedCopy(receiptId, to: person, email: email.trimmingCharacters(in: .whitespaces))
        }
        if ok {
            sent(to)
            dismiss()
        }
    }
}

// MARK: - Sign

/// Full screen, so the person holding the device sees only the receipt.
struct InPersonSignView: View {
    enum Mode: String, Identifiable {
        /// IT's device, handed to the recipient. IT is the witness.
        case inPerson
        /// The signed-in recipient signs for themselves.
        case own
        var id: String { rawValue }
    }

    @Environment(SessionStore.self) private var store
    let receiptId: ConvexID
    let mode: Mode
    var finish: () -> Void

    @State private var receipt: ReceiptDetail?
    @State private var loadError: String?
    @State private var signerName = ""
    @State private var strokes: [[CGPoint]] = []
    @State private var confirmed = false
    @State private var declining = false
    @State private var declineReason = ""
    @State private var runner = FormRunner()
    @State private var outcome: Outcome?

    private enum Outcome {
        case signed(copyTo: String?)
        case declined
    }

    private var witnessName: String { store.access?.user?.displayName ?? "IT" }

    var body: some View {
        NavigationStack {
            Group {
                if let outcome {
                    done(outcome)
                } else if let receipt {
                    form(receipt)
                } else if let loadError {
                    ContentUnavailableView("Couldn't load", systemImage: "exclamationmark.triangle", description: Text(loadError))
                } else {
                    ProgressView()
                }
            }
            .navigationTitle(outcome == nil ? "Sign receipt" : "")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if outcome == nil {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { finish() } }
                }
            }
            .alert("Something is wrong", isPresented: $declining) {
                TextField("What doesn't match? (optional)", text: $declineReason)
                Button("Decline receipt", role: .destructive) { Task { await decline() } }
                Button("Back", role: .cancel) {}
            } message: {
                Text("Nothing is signed. IT can correct the receipt and ask again.")
            }
        }
        .task { await load() }
    }

    @ViewBuilder
    private func form(_ receipt: ReceiptDetail) -> some View {
        Form {
            Section {
                VStack(alignment: .leading, spacing: 6) {
                    Text("\(receipt.recipientName), please check and sign").font(.title2.bold())
                    if mode == .inPerson {
                        Label("Signing in person on \(witnessName)'s device. \(witnessName) is the witness.", systemImage: "ipad.and.iphone")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 8, leading: 4, bottom: 8, trailing: 4))
            }
            ReceiptItemsSection(lines: receipt.lines, changes: receipt.changes, note: receipt.note)
            Section {
                TextField("Your full name", text: $signerName)
                    .textContentType(.name)
                SignaturePad(strokes: $strokes)
                    .listRowInsets(EdgeInsets(top: 8, leading: 8, bottom: 8, trailing: 8))
                if !strokes.isEmpty {
                    Button("Clear drawing", role: .destructive) { strokes = [] }
                }
                Toggle("I received every item listed above, and I am signing for myself.", isOn: $confirmed)
            } header: {
                Text("Signature")
            } footer: {
                Text(mode == .inPerson ? Self.inPersonText : Self.ownText)
            }
            ErrorSection(message: runner.error)
            Section {
                Button {
                    Task { await sign() }
                } label: {
                    Label("Sign receipt", systemImage: "signature").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .disabled(!confirmed || signerName.nilIfBlank.map { $0.count < 2 } ?? true || runner.busy)
                Button("Something is wrong") { declining = true }
                    .frame(maxWidth: .infinity)
                    .disabled(runner.busy)
            } footer: {
                Text("This is an internal record of receipt kept by your company. It is not a certified electronic signature service.")
            }
            .listRowBackground(Color.clear)
        }
        .scrollDismissesKeyboard(.interactively)
    }

    // Mirrors RECEIPT_IN_PERSON_TEXT and RECEIPT_TEXT in packages/shared/src/receipt.ts.
    static let inPersonText = "I confirm that I personally received the items listed on this receipt, in the quantities shown. I am signing for myself, in person, on a device handed to me by IT. Nidus records the IT person who handed it to me as the witness, the time, and my signature, and emails me a signed copy."
    static let ownText = "I confirm that I personally received the items listed on this receipt, in the quantities shown. I am signing for myself, not for anyone else. Nidus records how I opened this receipt (my sign-in or the link emailed to me), the time, and my signature as a record of this receipt."

    @ViewBuilder
    private func done(_ outcome: Outcome) -> some View {
        VStack(spacing: 16) {
            switch outcome {
            case let .signed(copyTo):
                Image(systemName: "checkmark.circle.fill").font(.system(size: 56)).foregroundStyle(.green)
                Text("Thanks, \(firstName). You're all set.").font(.title2.bold()).multilineTextAlignment(.center)
                if let copyTo {
                    Label("A signed copy (PDF) is on its way to \(copyTo).", systemImage: "envelope")
                        .multilineTextAlignment(.center)
                        .foregroundStyle(.secondary)
                } else if mode == .inPerson {
                    Text("There is no email address on file, so IT can share the receipt with you.")
                        .multilineTextAlignment(.center)
                        .foregroundStyle(.secondary)
                }
            case .declined:
                Image(systemName: "xmark.circle.fill").font(.system(size: 56)).foregroundStyle(.secondary)
                Text("Thanks. IT has been told.").font(.title2.bold())
            }
            if mode == .inPerson {
                Text("Please hand the device back to \(witnessName).").font(.headline).multilineTextAlignment(.center)
            }
            Button("Done") { finish() }
                .buttonStyle(.borderedProminent)
        }
        .padding(32)
        .frame(maxWidth: 520)
    }

    private var firstName: String {
        receipt?.recipientName.split(separator: " ").first.map(String.init) ?? receipt?.recipientName ?? ""
    }

    private func load() async {
        do {
            guard let found = try await store.convex.receipt(receiptId) else {
                loadError = "This receipt was not found."
                return
            }
            receipt = found
            if signerName.isEmpty { signerName = found.recipientName }
            if mode == .inPerson, !found.canSignInPerson {
                loadError = found.viewerIsRecipient
                    ? "This is your own receipt. Someone else in IT has to hand you their device."
                    : found.status != .pending ? "This receipt is no longer waiting for a signature." : "Some items changed. Reissue the receipt on the web first."
            }
        } catch {
            loadError = error.localizedDescription
        }
    }

    private func sign() async {
        let json = SignaturePad.json(strokes)
        var copyTo: String?
        let ok = await runner.run {
            switch mode {
            case .inPerson:
                copyTo = try await store.convex.signReceiptInPerson(receiptId, signerName: signerName, strokesJson: json).copyEmailedTo
            case .own:
                try await store.convex.signOwnReceipt(receiptId, signerName: signerName, strokesJson: json)
                copyTo = receipt?.email.to
            }
        }
        if ok { outcome = .signed(copyTo: copyTo) }
    }

    private func decline() async {
        let reason = declineReason.nilIfBlank
        let ok = await runner.run {
            switch mode {
            case .inPerson: try await store.convex.declineReceiptInPerson(receiptId, reason: reason)
            case .own: try await store.convex.declineOwnReceipt(receiptId, reason: reason)
            }
        }
        if ok { outcome = .declined }
    }
}

// MARK: - Signature pad

/// Draw with a finger, Apple Pencil, or the pointer. Points are stored 0–1 in a
/// 400 × 128 box, like the web pad, so every client and the PDF draw it the same.
struct SignaturePad: View {
    @Binding var strokes: [[CGPoint]]
    @State private var current: [CGPoint] = []

    static let ratio: CGFloat = 400 / 128
    /// The server's limits (`parseStrokes`).
    static let maxStrokes = 30
    static let maxPoints = 80

    var body: some View {
        GeometryReader { geometry in
            let size = geometry.size
            ZStack {
                RoundedRectangle(cornerRadius: 10)
                    .fill(Color(uiColor: .secondarySystemBackground))
                RoundedRectangle(cornerRadius: 10)
                    .strokeBorder(Color.secondary.opacity(0.4), style: StrokeStyle(lineWidth: 1, dash: [5, 4]))
                if strokes.isEmpty, current.isEmpty {
                    Text("Sign here (optional)").foregroundStyle(.secondary)
                }
                Path { path in
                    for stroke in strokes + [current] where !stroke.isEmpty {
                        path.move(to: CGPoint(x: stroke[0].x * size.width, y: stroke[0].y * size.height))
                        for point in stroke.dropFirst() {
                            path.addLine(to: CGPoint(x: point.x * size.width, y: point.y * size.height))
                        }
                    }
                }
                .stroke(Color.primary, style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
            }
            .contentShape(Rectangle())
            .highPriorityGesture(
                DragGesture(minimumDistance: 0, coordinateSpace: .local)
                    .onChanged { value in
                        guard strokes.count < Self.maxStrokes, size.width > 0, size.height > 0 else { return }
                        current.append(CGPoint(
                            x: min(max(value.location.x / size.width, 0), 1),
                            y: min(max(value.location.y / size.height, 0), 1)
                        ))
                    }
                    .onEnded { _ in
                        guard !current.isEmpty else { return }
                        strokes.append(Self.resample(current.count == 1 ? [current[0], current[0]] : current))
                        current = []
                    }
            )
        }
        .aspectRatio(Self.ratio, contentMode: .fit)
        .accessibilityLabel("Signature drawing area")
        .accessibilityHint("Optional. Your typed name is your signature if you skip this.")
    }

    /// At most `maxPoints` points, evenly spaced along the stroke, keeping both ends.
    static func resample(_ points: [CGPoint]) -> [CGPoint] {
        guard points.count > maxPoints else { return points }
        let step = Double(points.count - 1) / Double(maxPoints - 1)
        return (0..<maxPoints).map { points[Int((Double($0) * step).rounded())] }
    }

    /// `[{"points":[{"x":0.1,"y":0.5},…]},…]`, or nil for a typed-name signature.
    static func json(_ strokes: [[CGPoint]]) -> String? {
        guard !strokes.isEmpty else { return nil }
        struct Point: Encodable { let x: Double; let y: Double }
        struct Stroke: Encodable { let points: [Point] }
        let round = { (value: CGFloat) in (Double(value) * 10_000).rounded() / 10_000 }
        let payload = strokes.prefix(maxStrokes).map { stroke in
            Stroke(points: stroke.map { Point(x: round($0.x), y: round($0.y)) })
        }
        return (try? JSONEncoder().encode(payload)).flatMap { String(data: $0, encoding: .utf8) }
    }
}
