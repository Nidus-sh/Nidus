import SwiftUI

/// Sign-in security for the signed-in person: password, verification app,
/// recovery codes, passkeys, and recent sign-in activity.
struct SecurityView: View {
    @Environment(SessionStore.self) private var store
    @State private var security: MySecurity?
    @State private var activity: [SecurityActivity] = []
    @State private var runner = FormRunner()
    @State private var enrolling: TotpStart?
    @State private var codePrompt: CodePrompt?
    @State private var code = ""
    @State private var recoveryCodes: [String] = []
    @State private var renaming: MySecurity.Passkey?
    @State private var nickname = ""
    @State private var confirmSignOut = false

    enum CodePrompt: String, Identifiable {
        case disable = "disableTotp", regenerate = "regenerateRecoveryCodes"
        var id: String { rawValue }
        var title: String { self == .disable ? "Turn off verification app" : "New recovery codes" }
    }

    var body: some View {
        List {
            ErrorSection(message: runner.error)
            if let security {
                Section("Password") {
                    if security.passwordUser {
                        LabeledContent("Set") { Text(security.passwordSetAt.map { $0.date.formatted(date: .abbreviated, time: .omitted) } ?? "—") }
                    } else {
                        Text("You sign in with Microsoft. Your password is managed there.").foregroundStyle(.secondary)
                    }
                    if let last = security.lastSignInAt {
                        LabeledContent("Last sign-in") { Text(last.date, format: .relative(presentation: .named)) }
                    }
                }

                if security.passwordUser {
                    Section {
                        if let verified = security.emailVerifiedAt {
                            LabeledContent(security.email ?? "Email") { Text("Confirmed \(verified.date.formatted(date: .abbreviated, time: .omitted))") }
                        } else {
                            LabeledContent(security.email ?? "Email") { Text("Not confirmed").foregroundStyle(.orange) }
                            Button("Send confirmation email", systemImage: "envelope") {
                                Task {
                                    await runner.run {
                                        struct R: Decodable { let sent: Bool; let email: String? }
                                        let r: R = try await store.convex.mutation("emails:requestEmailVerification")
                                        runner.notice = r.sent ? "We sent a link to \(r.email ?? "your email"). Open it to confirm." : "Your email is already confirmed."
                                    }
                                    await load()
                                }
                            }
                        }
                    } header: {
                        Text("Email")
                    } footer: {
                        Text("A confirmed email lets you reset your password and receive security notices.")
                    }

                    Section {
                        if let enabled = security.totpEnabledAt {
                            LabeledContent("Verification app") { Text("On since \(enabled.date.formatted(date: .abbreviated, time: .omitted))") }
                            LabeledContent("Recovery codes left", value: security.recoveryCodesLeft.whole)
                            Button("New recovery codes") { code = ""; codePrompt = .regenerate }
                            Button("Turn off", role: .destructive) { code = ""; codePrompt = .disable }
                        } else {
                            Button("Set up verification app", systemImage: "lock.shield") {
                                Task { await runner.run { enrolling = try await store.convex.beginTotp() } }
                            }
                        }
                    } header: {
                        Text("Two-step verification")
                    } footer: {
                        Text("Asks for a 6-digit code from an authenticator app when you sign in with your password.")
                    }

                    Section {
                        if security.passkeys.isEmpty { Text("No passkeys").foregroundStyle(.secondary) }
                        ForEach(security.passkeys) { key in
                            LabeledContent {
                                Text(key.lastUsedAt.map { "Used \($0.date.formatted(date: .abbreviated, time: .omitted))" } ?? "Never used")
                            } label: {
                                Text(key.nickname)
                                Text("Added \(key.createdAt.date.formatted(date: .abbreviated, time: .omitted))\(key.backedUp ? " · synced" : "")")
                            }
                            .swipeActions {
                                Button("Remove", role: .destructive) { Task { await act { try await store.convex.removePasskey(key.id) } } }
                                Button("Rename") { nickname = key.nickname; renaming = key }
                            }
                        }
                    } header: {
                        Text("Passkeys")
                    } footer: {
                        Text("Add passkeys from the web app at \(store.access?.company?.slug ?? "your-company").nidus.sh. Swipe to rename or remove.")
                    }
                }
            }

            if !recoveryCodes.isEmpty {
                Section {
                    ForEach(recoveryCodes, id: \.self) { Text($0).monospaced().textSelection(.enabled) }
                    ShareLink(item: recoveryCodes.joined(separator: "\n")) { Label("Save codes", systemImage: "square.and.arrow.up") }
                } header: {
                    Text("Recovery codes")
                } footer: {
                    Text("Each code works once. They are shown only now.")
                }
            }

            if security != nil {
                Section {
                    Button("Sign out other sessions", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) { confirmSignOut = true }
                } header: {
                    Text("Sessions")
                } footer: {
                    Text("Ends every other place you're signed in: browsers, other phones and Macs. This device stays signed in.")
                }
            }

            if !activity.isEmpty {
                Section("Recent activity") {
                    ForEach(activity) { event in
                        LabeledContent {
                            Text(event.createdAt.date, format: .dateTime.month().day().hour().minute())
                        } label: {
                            Text(readableAction(event.action))
                            if event.byAdmin { Text("By an admin") } else if let method = event.method { Text(method.capitalized) }
                        }
                    }
                }
            }
        }
        .overlay { if security == nil, runner.error == nil { ProgressView() } }
        .navigationTitle("Security")
        .task { await load() }
        .refreshable { await load() }
        .sheet(item: Binding(get: { enrolling.map { TotpBox(start: $0) } }, set: { if $0 == nil { enrolling = nil } })) { box in
            TotpEnrollSheet(start: box.start) { codes in
                recoveryCodes = codes
                enrolling = nil
                Task { await load() }
            }
        }
        .alert(codePrompt?.title ?? "", isPresented: Binding(get: { codePrompt != nil }, set: { if !$0 { codePrompt = nil } })) {
            TextField("6-digit code", text: $code).keyboardType(.numberPad)
            Button("Continue") {
                guard let prompt = codePrompt else { return }
                Task {
                    await runner.run {
                        let result = try await store.convex.totpCode(prompt.rawValue, code: code)
                        guard result.status == "ok" else {
                            throw NidusError(message: result.status == "locked" ? "Too many tries. Wait a few minutes." : "That code didn't match.")
                        }
                        recoveryCodes = result.recoveryCodes
                    }
                    await load()
                }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Enter a code from your verification app.")
        }
        .confirmationDialog("Sign out everywhere else?", isPresented: $confirmSignOut, titleVisibility: .visible) {
            Button("Sign out other sessions", role: .destructive) {
                Task {
                    await runner.run {
                        struct R: Decodable { let ended: Double }
                        let r: R = try await store.convex.mutation("account:signOutOtherSessions")
                        runner.notice = r.ended == 0 ? "You weren't signed in anywhere else." : "Signed out of \(r.ended.whole) other session\(r.ended == 1 ? "" : "s")."
                    }
                    await load()
                }
            }
        }
        .alert(runner.notice ?? "", isPresented: Binding(get: { runner.notice != nil && !confirmSignOut && codePrompt == nil }, set: { if !$0 { runner.notice = nil } })) {
            Button("OK") { runner.notice = nil }
        }
        .alert("Rename passkey", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } })) {
            TextField("Name", text: $nickname)
            Button("Save") {
                guard let key = renaming else { return }
                Task { await act { try await store.convex.renamePasskey(key.id, nickname) } }
            }
            Button("Cancel", role: .cancel) {}
        }
    }

    private struct TotpBox: Identifiable { let start: TotpStart; var id: String { start.secret } }

    private func load() async {
        await runner.run { security = try await store.convex.mySecurity() }
        activity = (try? await store.convex.myActivity()) ?? []
    }

    private func act(_ action: () async throws -> Void) async { if await runner.run(action) { await load() } }
}

/// Shows the secret (and an "open in authenticator" link) and confirms one code.
struct TotpEnrollSheet: View {
    @Environment(SessionStore.self) private var store
    let start: TotpStart
    var confirm: ((String) async throws -> CodeResult)?
    var done: ([String]) -> Void
    @State private var code = ""
    @State private var runner = FormRunner()

    init(start: TotpStart, confirm: ((String) async throws -> CodeResult)? = nil, done: @escaping ([String]) -> Void) {
        self.start = start
        self.confirm = confirm
        self.done = done
    }

    var body: some View {
        SheetForm(title: "Verification app", confirm: "Turn on", canSave: code.count >= 6, runner: runner, save: save) {
            Section {
                if let url = URL(string: start.otpauthUrl) {
                    Link(destination: url) { Label("Add to authenticator on this phone", systemImage: "key.viewfinder") }
                }
                LabeledContent("Setup key") {
                    Text(start.secret).monospaced().textSelection(.enabled)
                }
                Button("Copy key", systemImage: "doc.on.doc") { UIPasteboard.general.string = start.secret }
            } footer: {
                Text("Add Nidus to your authenticator app, then enter the 6-digit code it shows.")
            }
            Section {
                TextField("6-digit code", text: $code)
                    .keyboardType(.numberPad)
                    .textContentType(.oneTimeCode)
            }
        }
    }

    private func save() async -> Bool {
        var codes: [String] = []
        let ok = await runner.run {
            let result = try await (confirm ?? { try await store.convex.totpCode("confirmTotpEnrollment", code: $0) })(code)
            guard result.status == "ok" else {
                throw NidusError(message: result.status == "locked" ? "Too many tries. Wait a few minutes." : "That code didn't match. Try the newest code.")
            }
            codes = result.recoveryCodes
        }
        if ok { done(codes) }
        return ok
    }
}
