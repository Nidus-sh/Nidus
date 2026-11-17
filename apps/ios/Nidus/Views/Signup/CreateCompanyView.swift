import SwiftUI

/// "Create a company" (#100): the same signup as the web's `/start`, inside the
/// sign-in card. The app always starts the 14-day Business trial with no card;
/// plans are bought afterwards in Account → Plan & billing.
///
/// Nothing is created until the owner opens the emailed link. On this device
/// the link opens the app (Universal Link `/start/confirm?app=1`) and signs
/// them in; from another device, they paste it here.
struct CreateCompanyView: View {
    @Environment(SessionStore.self) private var store
    let close: () -> Void

    @State private var name = ""
    @State private var slug = ""
    @State private var slugEdited = false
    @State private var ownerName = ""
    @State private var email = ""
    @State private var password = ""
    @State private var check: SlugCheck?
    @State private var checking = false
    @State private var busy = false
    @State private var error: String?
    @State private var sentTo: String?
    @State private var pastedLink = ""
    @FocusState private var focus: Field?

    private enum Field { case name, slug, ownerName, email, password, link }

    private var cleanSlug: String { slug.trimmingCharacters(in: .whitespaces).lowercased() }
    private var cleanEmail: String { email.trimmingCharacters(in: .whitespaces).lowercased() }
    private var emailLooksValid: Bool { cleanEmail.contains("@") && cleanEmail.contains(".") && !cleanEmail.contains(" ") }

    /// `companyPasswordProblem` on the server: 12 to 128 characters, not the email.
    private var passwordProblem: String? {
        if password.isEmpty { return nil }
        if password.count < 12 { return "Use at least 12 characters." }
        if password.count > 128 { return "Use at most 128 characters." }
        if !cleanEmail.isEmpty, password.lowercased().contains(cleanEmail) { return "Don't use your email in the password." }
        return nil
    }

    private var canSubmit: Bool {
        name.trimmingCharacters(in: .whitespaces).count >= 2
            && check?.available == true && check?.signupEnabled == true
            && ownerName.trimmingCharacters(in: .whitespaces).count >= 2
            && emailLooksValid && password.count >= 12 && passwordProblem == nil
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            VStack(alignment: .leading, spacing: 6) {
                Button(action: close) {
                    Label("Back to sign in", systemImage: "chevron.backward")
                        .font(.subheadline.weight(.medium))
                }
                .buttonStyle(.plain)
                .foregroundStyle(.tint)
                .padding(.bottom, 6)
                Text(sentTo == nil ? "Create a company" : "Check your email")
                    .font(.title2.bold())
                Text(sentTo.map { "We sent a link to \($0). Open it on this device to finish; it works for 24 hours." }
                    ?? "Start with 14 days of Business, free. No card needed.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }

            Group {
                if sentTo == nil { form } else { sent }
            }
            .disabled(busy)

            if let error {
                Label(error, systemImage: "exclamationmark.triangle.fill")
                    .font(.footnote)
                    .foregroundStyle(.red)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .animation(.snappy, value: sentTo)
        .animation(.snappy, value: error)
        .task(id: cleanSlug) { await checkSlug() }
        .onAppear { focus = .name }
    }

    // MARK: Form

    @ViewBuilder private var form: some View {
        VStack(alignment: .leading, spacing: 10) {
            SignInField(systemImage: "building.2") {
                TextField("Company name", text: $name, prompt: Text("Company name"))
                    .textContentType(.organizationName)
                    .focused($focus, equals: .name)
                    .submitLabel(.next)
                    .onSubmit { focus = .slug }
                    .onChange(of: name) { _, value in
                        if !slugEdited { slug = Self.suggestSlug(value) }
                    }
            }
            SignInField(systemImage: "globe") {
                HStack(spacing: 0) {
                    TextField("Subdomain", text: Binding(get: { slug }, set: { slug = $0; slugEdited = true }), prompt: Text("your-company"))
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.asciiCapable)
                        .focused($focus, equals: .slug)
                        .submitLabel(.next)
                        .onSubmit { focus = .ownerName }
                    Text(".nidus.sh").foregroundStyle(.tertiary).accessibilityHidden(true)
                }
            }
            slugStatus
            SignInField(systemImage: "person") {
                TextField("Your name", text: $ownerName, prompt: Text("Your name"))
                    .textContentType(.name)
                    .focused($focus, equals: .ownerName)
                    .submitLabel(.next)
                    .onSubmit { focus = .email }
            }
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
                SecureField("Password", text: $password, prompt: Text("Password (12 or more characters)"))
                    .textContentType(.newPassword)
                    .focused($focus, equals: .password)
                    .submitLabel(.go)
                    .onSubmit { Task { await submit() } }
            }
            if let passwordProblem {
                Text(passwordProblem).font(.caption).foregroundStyle(.orange)
            }
        }
        primaryButton("Create company", disabled: !canSubmit) { await submit() }
        Text("You become the company's owner. By continuing you agree to the [terms](https://nidus.sh/terms) and [privacy policy](https://nidus.sh/privacy).")
            .font(.caption)
            .foregroundStyle(.secondary)
    }

    @ViewBuilder private var slugStatus: some View {
        HStack(spacing: 6) {
            if checking {
                ProgressView().controlSize(.mini)
                Text("Checking…")
            } else if let check, !cleanSlug.isEmpty {
                if !check.signupEnabled {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(.red)
                    Text("Signup is closed right now. Contact Nidus and we will set up your company.")
                } else if check.available {
                    Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
                    Text("\(cleanSlug).nidus.sh is available.")
                } else {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(.red)
                    Text(check.message)
                }
            } else {
                Text("Your company's Nidus address. You can't change it later.")
            }
        }
        .font(.caption)
        .foregroundStyle(.secondary)
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityElement(children: .combine)
    }

    // MARK: Sent

    @ViewBuilder private var sent: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Email on another device? Paste the link here.")
                .font(.caption)
                .foregroundStyle(.secondary)
            SignInField(systemImage: "link") {
                TextField("Confirmation link", text: $pastedLink, prompt: Text("https://nidus.sh/start/confirm?…"))
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                    .focused($focus, equals: .link)
                    .submitLabel(.go)
                    .onSubmit { Task { await confirmPasted() } }
            }
        }
        primaryButton("Continue", disabled: pastedToken == nil) { await confirmPasted() }
        Button("Use a different email") {
            sentTo = nil
            error = nil
            pastedLink = ""
        }
        .font(.subheadline)
    }

    private var pastedToken: String? {
        URL(string: pastedLink.trimmingCharacters(in: .whitespacesAndNewlines)).flatMap(SessionStore.signupToken(in:))
    }

    // MARK: Actions

    private func checkSlug() async {
        let value = cleanSlug
        guard !value.isEmpty else {
            check = nil
            return
        }
        // Wait for typing to pause.
        try? await Task.sleep(for: .milliseconds(350))
        guard !Task.isCancelled else { return }
        checking = true
        defer { checking = false }
        let result = try? await store.checkSignupSlug(value)
        guard !Task.isCancelled, value == cleanSlug else { return }
        check = result
    }

    private func submit() async {
        guard canSubmit, !busy else { return }
        busy = true
        error = nil
        defer { busy = false }
        do {
            try await store.requestSignup(
                name: name.trimmingCharacters(in: .whitespaces),
                slug: cleanSlug,
                ownerName: ownerName.trimmingCharacters(in: .whitespaces),
                email: cleanEmail,
                password: password
            )
            password = ""
            sentTo = cleanEmail
            UserDefaults.standard.set(cleanSlug, forKey: "nidus.lastCompany")
            UserDefaults.standard.set(cleanEmail, forKey: "nidus.lastEmail")
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func confirmPasted() async {
        guard let token = pastedToken, !busy else { return }
        busy = true
        error = nil
        defer { busy = false }
        do {
            if try await store.confirmSignup(token: token) == false {
                error = "That link was already used. Go back and sign in with your email and password."
            }
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func primaryButton(_ title: String, disabled: Bool, action: @escaping () async -> Void) -> some View {
        Button {
            Task { await action() }
        } label: {
            HStack(spacing: 8) {
                if busy { ProgressView() } else { Text(title).bold() }
            }
            .frame(maxWidth: .infinity, minHeight: 28)
        }
        .buttonStyle(.borderedProminent)
        .buttonBorderShape(.roundedRectangle(radius: 14))
        .controlSize(.large)
        .disabled(disabled)
    }

    /// `suggestSlug` in packages/shared/src/signup.ts: "Northwind Traders, Inc." → "northwind-traders-inc".
    static func suggestSlug(_ name: String) -> String {
        let folded = name.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: .init(identifier: "en_US_POSIX"))
            .lowercased()
            .replacingOccurrences(of: "&", with: " and ")
        var out = ""
        var dash = false
        for scalar in folded.unicodeScalars {
            if ("a"..."z").contains(Character(scalar)) || ("0"..."9").contains(Character(scalar)) {
                out.unicodeScalars.append(scalar)
                dash = false
            } else if !dash, !out.isEmpty {
                out.append("-")
                dash = true
            }
        }
        while out.hasSuffix("-") { out.removeLast() }
        out = String(out.prefix(40))
        while out.hasSuffix("-") { out.removeLast() }
        return out
    }
}
