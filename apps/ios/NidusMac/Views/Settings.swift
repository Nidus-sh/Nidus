import AppKit
import SwiftUI

/// Nidus → Settings… (⌘,): the signed-in person's own account.
struct MacSettingsView: View {
    @Environment(SessionStore.self) private var store

    var body: some View {
        Group {
            if store.phase == .signedIn {
                TabView {
                    Tab("Profile", systemImage: "person.crop.circle") { ProfileSettings() }
                    Tab("Colors", systemImage: "paintpalette") { ColorSettings() }
                    Tab("Security", systemImage: "lock.shield") { SecuritySettings() }
                    Tab("Notifications", systemImage: "bell") { NotificationSettings() }
                }
            } else {
                Text("Sign in to change your settings.").padding(40)
            }
        }
        .frame(width: 560, height: 520)
    }
}

private struct ProfileSettings: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.openWindow) private var openWindow
    @AppStorage(MacUpdater.autoCheckKey) private var autoUpdate = true
    @State private var name = ""
    @State private var changingPassword = false
    @State private var runner = ActionRunner()

    var body: some View {
        Form {
            Section {
                TextField("Display name", text: $name)
                Button("Save Name") {
                    runner.run {
                        try await store.convex.updateDisplayName(name.blankAsNil)
                        await store.loadAccess()
                        runner.notice = "Saved."
                    }
                }
                Field("Email", store.access?.user?.email)
                Field("Company", store.access?.company?.brandName)
                Field("Roles", store.access?.roles.map { $0.name ?? Fmt.title($0.key) }.joined(separator: ", "))
                if let scope = store.access?.locationScope { Field("Locations", scope.locations.map(\.name).joined(separator: ", ")) }
            }
            Section("Updates") {
                Toggle("Check for updates automatically", isOn: $autoUpdate)
                Button("Check for Updates…") { openWindow(id: "updates") }
            }
            Section {
                // Which backend is only worth showing off production (Debug builds that picked dev).
                if !store.backend.isProduction {
                    LabeledContent("Backend", value: "\(store.backend.label) (\(store.backend.deployment))")
                }
                LabeledContent("App version", value: "\(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "") (\(Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? ""))")
                if store.isDemo {
                    Button("Leave Demo") { Task { await store.exitDemo() } }
                } else {
                    Button("Sign Out") { Task { await store.signOut() } }
                }
            }
        }
        .formStyle(.grouped)
        .onAppear { name = store.access?.user?.displayName ?? "" }
        .runnerAlerts(runner)
    }
}

private struct ColorSettings: View {
    @Environment(SessionStore.self) private var store
    @State private var primary = Color.black
    @State private var accent = Color.orange
    @State private var runner = ActionRunner()

    var body: some View {
        Form {
            Section {
                Text("Your own colors for Nidus. They don't change anyone else's.").foregroundStyle(.secondary)
                ColorPicker("Primary", selection: $primary, supportsOpacity: false)
                ColorPicker("Accent", selection: $accent, supportsOpacity: false)
                HStack {
                    ForEach(BrandTheme.primaryPresets, id: \.self) { hex in swatch(hex) { primary = RGB(hex: hex)!.color } }
                }
                HStack {
                    ForEach(BrandTheme.accentPresets, id: \.self) { hex in swatch(hex) { accent = RGB(hex: hex)!.color } }
                }
            }
            Section {
                HStack {
                    Button("Save") {
                        runner.run { try await store.setAppearance(primary: RGB(primary), accent: RGB(accent)) }
                    }
                    Button("Use Company Colors") {
                        runner.run { try await store.setAppearance(primary: nil, accent: nil) }
                    }
                }
            }
        }
        .formStyle(.grouped)
        .onAppear {
            primary = store.theme.primary.color
            accent = store.theme.accent.color
        }
        .onChange(of: primary) { _, value in store.previewTheme = BrandTheme(primary: RGB(value), accent: RGB(accent)) }
        .onChange(of: accent) { _, value in store.previewTheme = BrandTheme(primary: RGB(primary), accent: RGB(value)) }
        .onDisappear { store.previewTheme = nil }
        .runnerAlerts(runner)
    }

    private func swatch(_ hex: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Circle().fill(RGB(hex: hex)!.color).frame(width: 22, height: 22).overlay(Circle().strokeBorder(.separator))
        }
        .buttonStyle(.plain)
    }
}

private struct SecuritySettings: View {
    @Environment(SessionStore.self) private var store
    @State private var enrolling: TotpStart?
    @State private var codePrompt: String?
    @State private var changingPassword = false
    @State private var confirmSignOut = false
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(load: { () async throws -> (MySecurity, [SecurityActivity]) in
            async let s = store.convex.mySecurity()
            async let a = (try? store.convex.myActivity()) ?? []
            return try await (s, a)
        }) { data, reload in
            let (s, activity) = data
            Form {
                if s.passwordUser {
                    Section("Password") {
                        LabeledContent("Last changed", value: Fmt.date(s.passwordSetAt))
                        Button("Change Password…") { changingPassword = true }
                    }
                    Section {
                        if let verified = s.emailVerifiedAt {
                            LabeledContent("Email", value: "\(s.email ?? "") · confirmed \(Fmt.date(verified))")
                        } else {
                            LabeledContent("Email", value: "\(s.email ?? "") · not confirmed")
                            Button("Send Confirmation Email") {
                                runner.run {
                                    struct R: Decodable { let sent: Bool; let email: String? }
                                    let r: R = try await store.convex.mutation("emails:requestEmailVerification")
                                    runner.notice = r.sent ? "We sent a link to \(r.email ?? "your email"). Open it to confirm." : "Your email is already confirmed."
                                    await reload()
                                }
                            }
                        }
                    } header: {
                        Text("Email")
                    } footer: {
                        Text("A confirmed email lets you reset your password and receive security notices.")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    Section("Verification app") {
                        if let enabled = s.totpEnabledAt {
                            LabeledContent("On since", value: Fmt.date(enabled))
                            LabeledContent("Recovery codes left", value: s.recoveryCodesLeft.whole)
                            Button("New Recovery Codes…") { codePrompt = "regenerateRecoveryCodes" }
                            Button("Turn Off…", role: .destructive) { codePrompt = "disableTotp" }
                        } else {
                            Button("Set Up Verification App") { runner.run { enrolling = try await store.convex.beginTotp() } }
                        }
                    }
                } else {
                    Section { Text("You sign in with Microsoft. Your organization manages your password and two-step verification.").foregroundStyle(.secondary) }
                }
                if !s.passkeys.isEmpty {
                    Section("Passkeys") {
                        ForEach(s.passkeys) { key in
                            HStack {
                                Text(key.nickname)
                                Text("Last used \(Fmt.relative(key.lastUsedAt))").foregroundStyle(.secondary)
                                Spacer()
                                Button("Remove") { runner.run { try await store.convex.removePasskey(key.id); await reload() } }
                            }
                        }
                    }
                }
                Section {
                    Button("Sign Out Other Sessions…") { confirmSignOut = true }
                } header: {
                    Text("Sessions")
                } footer: {
                    Text("Ends every other place you're signed in: other browsers, phones and Macs. This Mac stays signed in.")
                        .font(.caption).foregroundStyle(.secondary)
                }
                Section("Recent activity") {
                    ForEach(activity.prefix(12)) { a in
                        LabeledContent(Fmt.title(a.action.split(separator: ".").last.map(String.init) ?? a.action), value: "\(Fmt.dateTime(a.createdAt))\(a.byAdmin ? " (by an admin)" : "")")
                    }
                }
            }
            .formStyle(.grouped)
            .sheet(item: Binding(get: { enrolling.map { EditBox(value: $0) } }, set: { enrolling = $0?.value })) { box in
                TotpEnrollSheet(start: box.value) { code in
                    let result = try await store.convex.totpCode("confirmTotpEnrollment", code: code)
                    guard result.status == "ok" else { throw NidusError(message: "That code didn't match. Try the newest code.") }
                    return result.recoveryCodes
                } done: { Task { await reload() } }
            }
            .sheet(item: Binding(get: { codePrompt.map { EditBox(value: $0) } }, set: { codePrompt = $0?.value })) { box in
                TextPromptSheet(title: box.value == "disableTotp" ? "Turn Off Verification App" : "New Recovery Codes", label: "Code from your verification app", action: "Confirm") { code in
                    let result = try await store.convex.totpCode(box.value, code: code)
                    guard result.status == "ok" else { throw NidusError(message: result.status == "locked" ? "Too many tries. Wait a few minutes." : "That code didn't match.") }
                    if !result.recoveryCodes.isEmpty {
                        NSPasteboard.general.clearContents()
                        NSPasteboard.general.setString(result.recoveryCodes.joined(separator: "\n"), forType: .string)
                        runner.notice = "Your new recovery codes were copied to the clipboard. Save them somewhere safe."
                    }
                    await reload()
                }
            }
            .sheet(isPresented: $changingPassword) { ChangePasswordSheet() }
            .confirmationDialog("Sign out everywhere else?", isPresented: $confirmSignOut) {
                Button("Sign Out Other Sessions", role: .destructive) {
                    runner.run {
                        struct R: Decodable { let ended: Double }
                        let r: R = try await store.convex.mutation("account:signOutOtherSessions")
                        runner.notice = r.ended == 0 ? "You weren't signed in anywhere else." : "Signed out of \(r.ended.whole) other session\(r.ended == 1 ? "" : "s")."
                        await reload()
                    }
                }
            }
        }
        .runnerAlerts(runner)
    }
}

private struct ChangePasswordSheet: View {
    @Environment(SessionStore.self) private var store
    @State private var current = ""
    @State private var new = ""
    @State private var confirm = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Change Password", action: "Change", disabled: current.isEmpty || new.count < 12 || new != confirm, width: 420, runner: runner, submit: {
            try await store.changePassword(current: current, new: new)
        }) {
            SecureField("Current password", text: $current)
            SecureField("New password (12+ characters)", text: $new)
            SecureField("Confirm new password", text: $confirm)
        }
    }
}

private struct NotificationSettings: View {
    @Environment(SessionStore.self) private var store
    @State private var update: NotificationPreferencesUpdate?
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(load: { try await store.convex.notificationPreferences() }) { prefs, _ in
            Form {
                if let binding = Binding($update) {
                    Section("How alerts reach you") {
                        Toggle("Email", isOn: binding.email)
                        Toggle("Daily digest at \(prefs.digestTimeUtc) UTC", isOn: binding.digest)
                        Toggle("Push to this Mac and your phone", isOn: binding.push)
                        Button("Send a Test Push") {
                            runner.run {
                                let result = try await store.convex.sendTestPush()
                                runner.notice = "\(Fmt.title(result.status)). \(result.detail)"
                            }
                        }
                    }
                    Section("Alerts") {
                        ForEach(prefs.rules) { rule in
                            Toggle(isOn: Binding(get: { !binding.wrappedValue.mutedRules.contains(rule.key) }, set: { on in
                                if on { binding.wrappedValue.mutedRules.removeAll { $0 == rule.key } } else { binding.wrappedValue.mutedRules.append(rule.key) }
                            })) {
                                VStack(alignment: .leading) {
                                    Text(rule.label)
                                    Text(rule.companyEnabled ? rule.description : "Turned off for the company.").font(.caption).foregroundStyle(.secondary)
                                }
                            }
                            .disabled(!rule.companyEnabled)
                        }
                    }
                    Section {
                        Button("Save") { runner.run { try await store.convex.updateNotificationPreferences(binding.wrappedValue); runner.notice = "Saved." } }
                        Button("Open System Notification Settings") {
                            NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.Notifications-Settings.extension")!)
                        }
                    }
                }
            }
            .formStyle(.grouped)
            .onAppear {
                update = NotificationPreferencesUpdate(digest: prefs.digest, email: prefs.email, push: prefs.push, mutedRules: prefs.rules.filter(\.muted).map(\.key))
            }
        }
        .runnerAlerts(runner)
    }
}
