import AuthenticationServices
import SwiftUI

/// Two steps: the company first, then what its `signInOptions` call for.
/// A company with Microsoft sign-in goes straight to Microsoft and never sees
/// the email field; any other company (or an unknown one, so the app does not
/// reveal which companies exist) gets email and password.
struct SignInView: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.webAuthenticationSession) private var webAuth

    @AppStorage("nidus.lastCompany") private var company = ""
    @AppStorage("nidus.lastEmail") private var email = ""
    @State private var password = ""
    @State private var code = ""
    @State private var step: Step = .identify
    @State private var options: SignInOptions?
    @State private var brandName: String?
    @State private var busy = false
    @State private var error: String?
    @FocusState private var focus: Field?

    private enum Step { case identify, microsoft, password, code }
    private enum Field { case company, email, password, code }

    private var slug: String { company.trimmingCharacters(in: .whitespaces).lowercased() }
    private var emailLooksValid: Bool { email.contains("@") && email.contains(".") && !email.contains(" ") }

    var body: some View {
        NavigationStack {
            Form {
                header

                switch step {
                case .identify: identifySection
                case .microsoft: microsoftSection
                case .password: passwordSection
                case .code: codeSection
                }

                if let error {
                    Section {
                        Label(error, systemImage: "exclamationmark.triangle.fill")
                            .foregroundStyle(.red)
                    }
                }

                if Backend.isSelectable {
                    BackendSection()
                }
            }
            .disabled(busy)
            // A sign-in card, not a full-width form, on iPad and Mac.
            .readableWidth(560, alignment: .center)
            .navigationTitle(step == .identify ? "Sign in" : brandName ?? slug)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if step != .identify {
                    ToolbarItem(placement: .topBarLeading) {
                        Button("Back", systemImage: "chevron.backward") { reset() }
                    }
                }
            }
            .onChange(of: store.backend) { reset() }
            .avoidsDuoKeyboard()
        }
    }

    private var header: some View {
        Section {
            VStack(spacing: 8) {
                Image(systemName: "shippingbox.fill")
                    .font(.system(size: 44))
                    .foregroundStyle(.tint)
                Text(brandName.map { "Sign in to \($0)" } ?? "Sign in to Nidus")
                    .font(.title2.bold())
                Text(subtitle)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity)
            .listRowBackground(Color.clear)
        }
    }

    private var subtitle: String {
        switch step {
        case .identify: "Enter your company to continue."
        case .microsoft: "This company signs in with Microsoft."
        case .password: "Passwords are per company. The same email in another company has a separate password."
        case .code: "Enter the 6-digit code from your authenticator app, or a recovery code."
        }
    }

    @ViewBuilder private var identifySection: some View {
        Section {
            TextField("Company", text: $company, prompt: Text("your-company"))
                .textContentType(.organizationName)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .focused($focus, equals: .company)
                .submitLabel(.continue)
                .onSubmit { Task { await continueFromIdentify() } }
        } footer: {
            Text("Your company is the first part of its Nidus address: **company**.nidus.sh.")
        }
        Section {
            Button {
                Task { await continueFromIdentify() }
            } label: {
                ProgressLabel("Continue", busy: busy)
            }
            .disabled(slug.count < 2)
        }
    }

    /// Shown when the Microsoft sheet was closed or failed, to try again.
    @ViewBuilder private var microsoftSection: some View {
        Section {
            Button {
                Task { await startMicrosoft() }
            } label: {
                ProgressLabel("Continue with Microsoft", busy: busy)
            }
        }
    }

    @ViewBuilder private var passwordSection: some View {
        Section {
            TextField("Work email", text: $email, prompt: Text("you@company.com"))
                .textContentType(.username)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .focused($focus, equals: .email)
                .submitLabel(.next)
                .onSubmit { focus = .password }
            SecureField("Password", text: $password)
                .textContentType(.password)
                .focused($focus, equals: .password)
                .submitLabel(.go)
                .onSubmit { Task { await submitPassword() } }
        }
        Section {
            Button {
                Task { await submitPassword() }
            } label: {
                ProgressLabel("Sign in", busy: busy)
            }
            .disabled(password.isEmpty || !emailLooksValid)
        }
    }

    @ViewBuilder private var codeSection: some View {
        Section {
            TextField("Verification code", text: $code)
                .textContentType(.oneTimeCode)
                .keyboardType(.asciiCapable)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .focused($focus, equals: .code)
                .submitLabel(.go)
                .onSubmit { Task { await submitPassword() } }
        }
        Section {
            Button {
                Task { await submitPassword() }
            } label: {
                ProgressLabel("Verify", busy: busy)
            }
            .disabled(code.count < 6)
        }
    }

    // MARK: Actions

    private func continueFromIdentify() async {
        guard slug.count >= 2, !busy else { return }
        busy = true
        error = nil
        defer { busy = false }
        do {
            let options = try await store.signInOptions(slug: slug)
            self.options = options
            brandName = await store.companyPreview(slug: slug)?.brandName
            if options.usesMicrosoft {
                step = .microsoft
                try await store.signInWithMicrosoft(slug: slug, using: webAuth)
                return
            }
            if options.unconfigured {
                error = "This company has no sign-in method configured yet. Ask your company admin."
                return
            }
            // Unknown companies also get the password step, so the app does not
            // reveal which companies exist (same as the web).
            step = .password
            focus = emailLooksValid ? .password : .email
        } catch is CancellationError {
            // The user closed the Microsoft sheet; the Microsoft step offers a retry.
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func startMicrosoft() async {
        guard !busy else { return }
        busy = true
        error = nil
        defer { busy = false }
        do {
            try await store.signInWithMicrosoft(slug: slug, using: webAuth)
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func submitPassword() async {
        guard !busy, !password.isEmpty, emailLooksValid else { return }
        busy = true
        error = nil
        defer { busy = false }
        do {
            let done = try await store.signInWithPassword(
                slug: slug,
                email: email.trimmingCharacters(in: .whitespaces),
                password: password,
                code: step == .code ? code.trimmingCharacters(in: .whitespaces) : nil
            )
            if !done {
                step = .code
                focus = .code
            }
        } catch {
            self.error = step == .code
                ? error.localizedDescription
                : "Sign-in failed. Check the company, email and password."
        }
    }

    private func reset() {
        step = .identify
        password = ""
        code = ""
        error = nil
        options = nil
    }
}

/// Debug builds only: choose the Convex deployment while signed out.
private struct BackendSection: View {
    @Environment(SessionStore.self) private var store

    var body: some View {
        Section {
            Picker("Backend", selection: Binding(get: { store.backend }, set: { store.select($0) })) {
                ForEach(Backend.allCases) { backend in
                    Text(backend.label).tag(backend)
                }
            }
            LabeledContent("Deployment", value: store.backend.deployment)
                .font(.footnote)
        } header: {
            Text("Developer")
        } footer: {
            Text("Release builds only contain Production. Each backend keeps its own sign-in.")
        }
    }
}

struct ProgressLabel: View {
    let title: String
    let busy: Bool

    init(_ title: String, busy: Bool) {
        self.title = title
        self.busy = busy
    }

    var body: some View {
        HStack {
            Spacer()
            if busy { ProgressView() } else { Text(title).bold() }
            Spacer()
        }
    }
}
