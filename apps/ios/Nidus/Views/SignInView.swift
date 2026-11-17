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

    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var openingDemo = false
    /// "Create a company" (#100) replaces the sign-in steps in the card.
    @State private var creating = false
    @State private var confirmingLink = false

    var body: some View {
        ZStack {
            SignInBackground()
            if sizeClass == .regular {
                // iPad, iPhone Duo unfolded, Mac: the brand beside the sign-in card.
                GeometryReader { proxy in
                    ScrollView {
                        ViewThatFits(in: .horizontal) {
                            HStack(alignment: .center, spacing: 56) {
                                BrandPanel(large: true)
                                    .frame(maxWidth: 380, alignment: .leading)
                                card
                                    .frame(width: 420)
                            }
                            // A narrow wide window (split view, small Mac window): stacked.
                            VStack(spacing: 28) {
                                BrandPanel(large: false)
                                card.frame(maxWidth: 460)
                            }
                        }
                        .padding(40)
                        .frame(maxWidth: .infinity, minHeight: proxy.size.height)
                    }
                    .scrollBounceBehavior(.basedOnSize)
                }
            } else {
                ScrollView {
                    VStack(spacing: 28) {
                        BrandPanel(large: false)
                            .padding(.top, 36)
                        card
                    }
                    .padding(.horizontal, 20)
                    .padding(.bottom, 32)
                    .frame(maxWidth: 480)
                    .frame(maxWidth: .infinity)
                }
                .scrollBounceBehavior(.basedOnSize)
                .scrollDismissesKeyboard(.interactively)
            }
        }
        .preferredColorScheme(.dark)
        .onChange(of: store.backend) { reset() }
        .onChange(of: store.pendingSignupToken, initial: true) { _, token in
            // Taken off the store first, so signing in does not look like a link that arrived while signed in.
            guard let token else { return }
            store.pendingSignupToken = nil
            Task { await confirmLink(token) }
        }
        .avoidsDuoKeyboard()
    }

    // MARK: Card

    @ViewBuilder private var card: some View {
        Group {
            if confirmingLink {
                VStack(spacing: 14) {
                    ProgressView()
                    Text("Setting up your company…").font(.headline)
                }
                .frame(maxWidth: .infinity, minHeight: 160)
            } else if creating {
                CreateCompanyView { creating = false; reset() }
            } else {
                signInCard
            }
        }
        .padding(24)
        .background(.ultraThinMaterial, in: .rect(cornerRadius: 28))
        .overlay {
            RoundedRectangle(cornerRadius: 28)
                .strokeBorder(.white.opacity(0.08))
        }
        .shadow(color: .black.opacity(0.35), radius: 30, y: 12)
        .animation(.snappy, value: creating)
    }

    private var signInCard: some View {
        VStack(alignment: .leading, spacing: 20) {
            VStack(alignment: .leading, spacing: 6) {
                if step != .identify {
                    Button {
                        reset()
                    } label: {
                        Label("Change company", systemImage: "chevron.backward")
                            .font(.subheadline.weight(.medium))
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(.tint)
                    .padding(.bottom, 6)
                }
                Text(brandName.map { "Sign in to \($0)" } ?? "Sign in")
                    .font(.title2.bold())
                Text(subtitle)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }

            Group {
                switch step {
                case .identify: identifySection
                case .microsoft: microsoftSection
                case .password: passwordSection
                case .code: codeSection
                }
            }
            .disabled(busy || openingDemo)

            if let error {
                Label(error, systemImage: "exclamationmark.triangle.fill")
                    .font(.footnote)
                    .foregroundStyle(.red)
                    .fixedSize(horizontal: false, vertical: true)
                    .transition(.opacity)
            }

            if step == .identify {
                demoSection
            }

            if Backend.isSelectable {
                BackendSection()
            }
        }
        .animation(.snappy, value: step)
        .animation(.snappy, value: error)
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
        VStack(alignment: .leading, spacing: 8) {
            SignInField(systemImage: "building.2") {
                HStack(spacing: 0) {
                    TextField("Company", text: $company, prompt: Text("your-company"))
                        .textContentType(.organizationName)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .focused($focus, equals: .company)
                        .submitLabel(.continue)
                        .onSubmit { Task { await continueFromIdentify() } }
                    Text(".nidus.sh")
                        .foregroundStyle(.tertiary)
                        .accessibilityHidden(true)
                }
            }
            Text("The first part of your company's Nidus address.")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        primaryButton("Continue", disabled: slug.count < 2) { await continueFromIdentify() }
    }

    /// Shown when the Microsoft sheet was closed or failed, to try again.
    @ViewBuilder private var microsoftSection: some View {
        primaryButton("Continue with Microsoft", systemImage: "person.badge.key", disabled: false) { await startMicrosoft() }
    }

    @ViewBuilder private var passwordSection: some View {
        VStack(spacing: 10) {
            SignInField(systemImage: "envelope") {
                TextField("Work email", text: $email, prompt: Text("you@company.com"))
                    .textContentType(.username)
                    .keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .focused($focus, equals: .email)
                    .submitLabel(.next)
                    .onSubmit { focus = .password }
            }
            SignInField(systemImage: "lock") {
                SecureField("Password", text: $password)
                    .textContentType(.password)
                    .focused($focus, equals: .password)
                    .submitLabel(.go)
                    .onSubmit { Task { await submitPassword() } }
            }
        }
        primaryButton("Sign in", disabled: password.isEmpty || !emailLooksValid) { await submitPassword() }
    }

    @ViewBuilder private var codeSection: some View {
        SignInField(systemImage: "number") {
            TextField("Verification code", text: $code)
                .textContentType(.oneTimeCode)
                .keyboardType(.asciiCapable)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .focused($focus, equals: .code)
                .submitLabel(.go)
                .onSubmit { Task { await submitPassword() } }
        }
        primaryButton("Verify", disabled: code.count < 6) { await submitPassword() }
    }

    private func primaryButton(
        _ title: String,
        systemImage: String? = nil,
        disabled: Bool,
        action: @escaping () async -> Void
    ) -> some View {
        Button {
            Task { await action() }
        } label: {
            HStack(spacing: 8) {
                if busy {
                    ProgressView()
                } else {
                    if let systemImage { Image(systemName: systemImage) }
                    Text(title).bold()
                }
            }
            .frame(maxWidth: .infinity, minHeight: 28)
        }
        .buttonStyle(.borderedProminent)
        .buttonBorderShape(.roundedRectangle(radius: 14))
        .controlSize(.large)
        .disabled(disabled)
    }

    /// The public demo: no account needed.
    private var demoSection: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                Rectangle().fill(.white.opacity(0.12)).frame(height: 1)
                Text("or").font(.footnote).foregroundStyle(.secondary)
                Rectangle().fill(.white.opacity(0.12)).frame(height: 1)
            }
            Button {
                Task { await openDemo() }
            } label: {
                HStack(spacing: 12) {
                    Image(systemName: "play.rectangle.on.rectangle.fill")
                        .font(.title3)
                        .foregroundStyle(.tint)
                        .frame(width: 40, height: 40)
                        .background(.tint.opacity(0.15), in: .rect(cornerRadius: 10))
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Try the demo").font(.subheadline.weight(.semibold))
                        Text("Explore a sample company. No account needed.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.leading)
                    }
                    Spacer(minLength: 0)
                    if openingDemo {
                        ProgressView()
                    } else {
                        Image(systemName: "chevron.forward")
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(.tertiary)
                    }
                }
                .padding(12)
                .background(.white.opacity(0.05), in: .rect(cornerRadius: 16))
                .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(.white.opacity(0.08)) }
                .contentShape(.rect(cornerRadius: 16))
            }
            .buttonStyle(.plain)
            .disabled(busy || openingDemo)
            .accessibilityHint("Opens a shared sample company that resets every night.")

            HStack(spacing: 4) {
                Text("New to Nidus?").foregroundStyle(.secondary)
                Button("Create a company") {
                    error = nil
                    creating = true
                }
                .fontWeight(.semibold)
                .disabled(busy || openingDemo)
            }
            .font(.subheadline)
            .frame(maxWidth: .infinity)
        }
    }

    /// A signup link opened the app (or the app opened with one): create the company and sign in.
    private func confirmLink(_ token: String) async {
        guard !confirmingLink else { return }
        confirmingLink = true
        error = nil
        defer { confirmingLink = false }
        do {
            if try await store.confirmSignup(token: token) == false {
                creating = false
                reset()
                // The subdomain was saved as the last company: sign in with the password.
                company = UserDefaults.standard.string(forKey: "nidus.lastCompany") ?? company
                error = "Your company is already set up. Sign in with your email and password."
            }
        } catch {
            creating = false
            self.error = error.localizedDescription
        }
    }

    // MARK: Actions

    private func openDemo() async {
        guard !busy, !openingDemo else { return }
        openingDemo = true
        error = nil
        defer { openingDemo = false }
        do {
            try await store.signInDemo()
        } catch {
            self.error = error.localizedDescription
        }
    }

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
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Label("Developer backend", systemImage: "hammer")
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(.secondary)
                Spacer()
                Picker("Backend", selection: Binding(get: { store.backend }, set: { store.select($0) })) {
                    ForEach(Backend.allCases) { backend in
                        Text(backend.label).tag(backend)
                    }
                }
                .pickerStyle(.menu)
            }
            Text("\(store.backend.deployment). Release builds only contain Production. Each backend keeps its own sign-in.")
                .font(.caption2)
                .foregroundStyle(.tertiary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.top, 4)
    }
}

/// A rounded input row with a leading symbol.
struct SignInField<Content: View>: View {
    let systemImage: String
    @ViewBuilder var content: Content

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: systemImage)
                .foregroundStyle(.secondary)
                .frame(width: 20)
                .accessibilityHidden(true)
            content
        }
        .padding(.horizontal, 14)
        .frame(minHeight: 50)
        .background(.white.opacity(0.06), in: .rect(cornerRadius: 14))
        .overlay { RoundedRectangle(cornerRadius: 14).strokeBorder(.white.opacity(0.1)) }
    }
}

/// The mark, name and what Nidus is for.
private struct BrandPanel: View {
    let large: Bool

    var body: some View {
        VStack(alignment: large ? .leading : .center, spacing: large ? 20 : 12) {
            Image("LaunchMark")
                .resizable()
                .scaledToFit()
                .frame(width: large ? 84 : 64, height: large ? 84 : 64)
                .accessibilityHidden(true)
            VStack(alignment: large ? .leading : .center, spacing: 6) {
                Text("Nidus")
                    .font(large ? .system(size: 44, weight: .bold, design: .rounded) : .largeTitle.bold())
                Text("Built by IT, for IT.")
                    .font(large ? .title3 : .headline)
                    .foregroundStyle(.secondary)
            }
            if large {
                VStack(alignment: .leading, spacing: 16) {
                    feature("qrcode.viewfinder", "Scan and track", "Every asset tag is a QR code. Scan to find, check out or move it.")
                    feature("shippingbox", "Count stock", "Inventory counts, low-stock alerts and receipts on the go.")
                    feature("person.2", "Synced with Entra", "People, devices and sign-in come from your directory.")
                }
                .padding(.top, 12)
            }
        }
        .multilineTextAlignment(large ? .leading : .center)
    }

    private func feature(_ symbol: String, _ title: String, _ detail: String) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: symbol)
                .font(.title3)
                .foregroundStyle(.tint)
                .frame(width: 28)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.headline)
                Text(detail).font(.subheadline).foregroundStyle(.secondary)
            }
        }
    }
}

/// The launch screen's dark background, with a soft glow of the app tint.
private struct SignInBackground: View {
    var body: some View {
        ZStack {
            Color("LaunchBackground")
            RadialGradient(colors: [Color.accentColor.opacity(0.28), .clear], center: .topLeading, startRadius: 0, endRadius: 520)
            RadialGradient(colors: [Color.accentColor.opacity(0.14), .clear], center: .bottomTrailing, startRadius: 0, endRadius: 600)
        }
        .ignoresSafeArea()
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
