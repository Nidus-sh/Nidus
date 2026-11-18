import AppKit
import SwiftUI

struct MacRootView: View {
    @Environment(SessionStore.self) private var store
    @State private var linkWhileSignedIn: String?

    var body: some View {
        Group {
            switch store.phase {
            case .restoring:
                MacSplash()
            case .signedOut:
                MacSignInView()
            case .signedIn:
                if store.access?.status == .passwordChangeRequired {
                    MacChangePasswordView()
                } else {
                    MacShell()
                }
            }
        }
        .tint(store.theme.tint)
        .environment(\.brand, store.theme)
        .animation(.default, value: store.phase)
        .task { if store.phase == .restoring { await store.restore() } }
        .handlesExternalEvents(preferring: ["*"], allowing: ["*"])
        .onOpenURL { url in
            if url.scheme == "nidus", url.host() == "sso" {
                NSApp.activate()
                Task {
                    do {
                        try await store.finishMicrosoftInBrowser(url)
                        MicrosoftSignInStatus.shared.error = nil
                    } catch {
                        MicrosoftSignInStatus.shared.error = error.localizedDescription
                    }
                }
                return
            }
            guard let token = SessionStore.signupToken(in: url) else { return }
            if store.phase == .signedIn {
                linkWhileSignedIn = token
            } else {
                store.pendingSignupToken = token
            }
        }
        .alert(
            "Open your new company?",
            isPresented: Binding(get: { linkWhileSignedIn != nil }, set: { if !$0 { linkWhileSignedIn = nil } })
        ) {
            Button("Sign Out and Continue") {
                let token = linkWhileSignedIn
                linkWhileSignedIn = nil
                Task {
                    if store.isDemo { await store.exitDemo() } else { await store.signOut() }
                    store.pendingSignupToken = token
                }
            }
            Button("Cancel", role: .cancel) { linkWhileSignedIn = nil }
        } message: {
            Text("You're signed in to \(store.access?.company?.brandName ?? "another company"). Sign out to finish setting up the company you created.")
        }
        .task(id: store.phase) {
            if store.phase == .signedIn, !store.isDemo { await MacPushRegistration.start(store) }
        }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.willTerminateNotification)) { _ in
            if store.isDemo { Task { await store.exitDemo() } }
        }
    }
}

struct MacSplash: View {
    var body: some View {
        VStack(spacing: 16) {
            Image(nsImage: NSApplication.shared.applicationIconImage)
                .resizable()
                .frame(width: 96, height: 96)
            ProgressView()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

// MARK: - Sign in

struct MacSignInView: View {
    @Environment(SessionStore.self) private var store
    @AppStorage("nidus.lastCompany") private var company = ""
    @AppStorage("nidus.lastEmail") private var email = ""
    @State private var password = ""
    @State private var code = ""
    @State private var step: Step = .identify
    @State private var brandName: String?
    @State private var busy = false
    @State private var error: String?
    @State private var creating = false
    @FocusState private var focus: Focus?
    private let sso = MicrosoftSignInStatus.shared

    enum Step { case identify, password, code, microsoft }
    enum Focus { case company, email, password, code }

    private var slug: String {
        var text = company.trimmed.lowercased()
        for suffix in [".nidus.sh", ".nidus.localhost"] where text.hasSuffix(suffix) { text.removeLast(suffix.count) }
        if text.hasPrefix("https://") { text.removeFirst(8) }
        return text.filter { $0.isLetter || $0.isNumber || $0 == "-" }
    }

    private var emailLooksValid: Bool { email.contains("@") && email.contains(".") }

    var body: some View {
        HStack(spacing: 0) {
            hero
            form
                .frame(width: 420)
                .padding(40)
                .frame(maxHeight: .infinity)
                .background(.background)
        }
        .sheet(isPresented: $creating) { MacCreateCompanyView() }
        .task(id: store.pendingSignupToken) {
            guard let token = store.pendingSignupToken else { return }
            store.pendingSignupToken = nil
            await confirmLink(token)
        }
    }

    private var hero: some View {
        ZStack(alignment: .bottomLeading) {
            LinearGradient(colors: [BrandTheme.nidus.primary.color, Color(red: 0.05, green: 0.12, blue: 0.11)], startPoint: .topLeading, endPoint: .bottomTrailing)
            VStack(alignment: .leading, spacing: 18) {
                Image(nsImage: NSApplication.shared.applicationIconImage).resizable().frame(width: 72, height: 72)
                Text("Nidus").font(.system(size: 44, weight: .bold)).foregroundStyle(.white)
                Text("IT asset and inventory management.\nBuilt by IT, for IT.")
                    .font(.title3).foregroundStyle(.white.opacity(0.85))
                VStack(alignment: .leading, spacing: 10) {
                    feature("shippingbox", "Assets, stock, licenses and contracts")
                    feature("person.2", "People, custody and signed receipts")
                    feature("chart.bar", "Reports, budgets and exports")
                }
                .padding(.top, 8)
            }
            .padding(48)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func feature(_ symbol: String, _ text: String) -> some View {
        Label(text, systemImage: symbol).foregroundStyle(.white.opacity(0.9))
    }

    private var form: some View {
        VStack(alignment: .leading, spacing: 18) {
            Spacer()
            Text(brandName.map { "Sign in to \($0)" } ?? "Sign in").font(.title.weight(.semibold))

            switch step {
            case .identify:
                VStack(alignment: .leading, spacing: 6) {
                    Text("Company").font(.subheadline.weight(.medium))
                    HStack(spacing: 4) {
                        TextField("acme", text: $company)
                            .textFieldStyle(.roundedBorder)
                            .focused($focus, equals: .company)
                            .onSubmit { Task { await continueFromIdentify() } }
                        Text(".nidus.sh").foregroundStyle(.secondary)
                    }
                }
                primary("Continue", disabled: slug.count < 2) { await continueFromIdentify() }
            case .password, .code:
                VStack(alignment: .leading, spacing: 10) {
                    TextField("Email", text: $email)
                        .textContentType(.username)
                        .textFieldStyle(.roundedBorder)
                        .focused($focus, equals: .email)
                    SecureField("Password", text: $password)
                        .textContentType(.password)
                        .textFieldStyle(.roundedBorder)
                        .focused($focus, equals: .password)
                        .onSubmit { Task { await submitPassword() } }
                    if step == .code {
                        TextField("Verification code", text: $code)
                            .textContentType(.oneTimeCode)
                            .textFieldStyle(.roundedBorder)
                            .focused($focus, equals: .code)
                            .onSubmit { Task { await submitPassword() } }
                        Text("Enter the code from your verification app, or a recovery code.")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                }
                primary(step == .code ? "Verify" : "Sign In", disabled: password.isEmpty || !emailLooksValid) { await submitPassword() }
                Button("Use a different company") { reset() }.buttonStyle(.link)
            case .microsoft:
                if store.microsoftPending {
                    HStack(spacing: 8) {
                        ProgressView().controlSize(.small)
                        Text("Finish signing in with Microsoft in your browser. Nidus opens again when you're done.")
                            .foregroundStyle(.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    primary("Open the Browser Again", disabled: false) { await startMicrosoft() }
                    Button("Cancel") { store.cancelMicrosoftInBrowser() }.buttonStyle(.link)
                } else {
                    Text("Sign in with your Microsoft work account in your default browser.").foregroundStyle(.secondary)
                    primary("Sign In with Microsoft", disabled: false) { await startMicrosoft() }
                    Button("Use a different company") { reset() }.buttonStyle(.link)
                }
            }

            if let error = error ?? sso.error {
                Label(error, systemImage: "exclamationmark.triangle.fill")
                    .foregroundStyle(.red)
                    .fixedSize(horizontal: false, vertical: true)
            }

            Divider().padding(.vertical, 6)

            HStack {
                Button("Try the Demo") { Task { await openDemo() } }
                Spacer()
                Button("Create a Company…") { creating = true }
            }
            .disabled(busy)

            #if NIDUS_DEV_BACKENDS
            Picker("Backend", selection: Binding(get: { store.backend }, set: { store.select($0) })) {
                ForEach(Backend.allCases) { Text($0.label).tag($0) }
            }
            .pickerStyle(.segmented)
            #endif
            Spacer()
        }
        .disabled(busy)
        .onAppear { focus = .company }
    }

    private func primary(_ title: String, disabled: Bool, action: @escaping () async -> Void) -> some View {
        Button {
            Task { await action() }
        } label: {
            HStack {
                if busy { ProgressView().controlSize(.small) }
                Text(title)
            }
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(.borderedProminent)
        .controlSize(.large)
        .keyboardShortcut(.defaultAction)
        .disabled(disabled || busy)
    }

    private func continueFromIdentify() async {
        guard slug.count >= 2, !busy else { return }
        busy = true
        error = nil
        defer { busy = false }
        do {
            let options = try await store.signInOptions(slug: slug)
            brandName = await store.companyPreview(slug: slug)?.brandName
            company = slug
            if options.usesMicrosoft {
                step = .microsoft
                openMicrosoft()
                return
            }
            if options.unconfigured {
                error = "This company has no sign-in method configured yet. Ask your company admin."
                return
            }
            step = .password
            focus = emailLooksValid ? .password : .email
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func startMicrosoft() async { openMicrosoft() }

    /// Microsoft sign-in in the person's default browser; it comes back through nidus://sso.
    private func openMicrosoft() {
        error = nil
        sso.error = nil
        NSWorkspace.shared.open(store.startMicrosoftInBrowser(slug: slug))
    }

    private func submitPassword() async {
        guard !busy, !password.isEmpty, emailLooksValid else { return }
        busy = true
        error = nil
        defer { busy = false }
        do {
            let done = try await store.signInWithPassword(
                slug: slug, email: email.trimmed, password: password,
                code: step == .code ? code.trimmed : nil
            )
            if !done {
                step = .code
                focus = .code
            }
        } catch {
            self.error = step == .code ? error.localizedDescription : "Sign-in failed. Check the company, email and password."
        }
    }

    private func openDemo() async {
        busy = true
        error = nil
        defer { busy = false }
        do { try await store.signInDemo() } catch { self.error = error.localizedDescription }
    }

    private func confirmLink(_ token: String) async {
        busy = true
        defer { busy = false }
        do {
            if try await store.confirmSignup(token: token) == false {
                creating = false
                reset()
                company = UserDefaults.standard.string(forKey: "nidus.lastCompany") ?? company
                error = "Your company is already set up. Sign in with your email and password."
            }
        } catch {
            creating = false
            self.error = error.localizedDescription
        }
    }

    private func reset() {
        store.cancelMicrosoftInBrowser()
        sso.error = nil
        step = .identify
        password = ""
        code = ""
        error = nil
        brandName = nil
        focus = .company
    }
}

/// Self-service signup (#99): emails a confirmation link; the 14-day Business trial starts when it is opened.
struct MacCreateCompanyView: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var slug = ""
    @State private var owner = ""
    @State private var email = ""
    @State private var password = ""
    @State private var slugCheck: SlugCheck?
    @State private var sent = false
    @State private var link = ""
    @State private var runner = ActionRunner()

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Form {
                if sent {
                    Section {
                        Text("Check \(email) for a link to finish setting up \(name). Open it on this Mac, or paste it here.")
                        TextField("Confirmation link", text: $link)
                        Button("Confirm") {
                            guard let url = URL(string: link.trimmed), let token = SessionStore.signupToken(in: url) else {
                                runner.error = "That doesn't look like a Nidus confirmation link."
                                return
                            }
                            store.pendingSignupToken = token
                            dismiss()
                        }
                    }
                } else {
                    Section("Company") {
                        TextField("Company name", text: $name)
                        TextField("Address", text: $slug, prompt: Text("acme"))
                            .onChange(of: slug) { _, value in
                                Task {
                                    try? await Task.sleep(for: .milliseconds(350))
                                    guard value == slug, value.count >= 2 else { return }
                                    slugCheck = try? await store.checkSignupSlug(value.lowercased())
                                }
                            }
                        if let slugCheck {
                            Text(slugCheck.available ? "\(slug.lowercased()).nidus.sh is available." : slugCheck.message)
                                .font(.caption)
                                .foregroundStyle(slugCheck.available ? .green : .red)
                        }
                    }
                    Section("Owner") {
                        TextField("Your name", text: $owner)
                        TextField("Work email", text: $email)
                        SecureField("Password", text: $password)
                    }
                    Section {
                        Text("Starts a 14-day Business trial. No card needed.").foregroundStyle(.secondary)
                    }
                }
            }
            .formStyle(.grouped)
            HStack {
                Spacer()
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                if !sent {
                    Button("Create Company") {
                        runner.run {
                            try await store.requestSignup(name: name.trimmed, slug: slug.lowercased().trimmed, ownerName: owner.trimmed, email: email.trimmed, password: password)
                            sent = true
                        }
                    }
                    .keyboardShortcut(.defaultAction)
                    .disabled(name.trimmed.isEmpty || slug.count < 2 || owner.trimmed.isEmpty || !email.contains("@") || password.count < 8 || runner.busy)
                }
            }
            .padding()
        }
        .frame(width: 480, height: 460)
        .runnerAlerts(runner)
    }
}

struct MacChangePasswordView: View {
    @Environment(SessionStore.self) private var store
    @State private var current = ""
    @State private var new = ""
    @State private var confirm = ""
    @State private var runner = ActionRunner()

    var body: some View {
        VStack(spacing: 16) {
            Text("Choose a new password").font(.title.weight(.semibold))
            Text("Your administrator set a temporary password. Choose a new one to continue.").foregroundStyle(.secondary)
            Form {
                SecureField("Temporary password", text: $current)
                SecureField("New password", text: $new)
                SecureField("Confirm new password", text: $confirm)
            }
            .formStyle(.grouped)
            .frame(width: 420, height: 180)
            HStack {
                Button("Sign Out") { Task { await store.signOut() } }
                Button("Change Password") {
                    runner.run { try await store.changePassword(current: current, new: new) }
                }
                .keyboardShortcut(.defaultAction)
                .disabled(current.isEmpty || new.isEmpty || new != confirm || runner.busy)
            }
        }
        .padding(40)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .runnerAlerts(runner)
    }
}

/// A Microsoft sign-in that failed after the browser handed back to the app.
@Observable
final class MicrosoftSignInStatus {
    static let shared = MicrosoftSignInStatus()
    var error: String?
}
