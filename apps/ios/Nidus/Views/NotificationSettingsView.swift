import SwiftUI
import UserNotifications

/// The person's own alert settings (`notifications:myPreferences`), the same
/// as Profile → Notifications on the web. Each switch saves right away.
struct NotificationSettingsView: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.openURL) private var openURL
    @State private var data: NotificationPreferences?
    @State private var prefs = NotificationPreferencesUpdate(digest: true, email: true, push: true, mutedRules: [])
    @State private var error: String?
    @State private var systemDenied = false
    @State private var testing = false
    @State private var testResult: String?

    var body: some View {
        Form {
            ErrorSection(message: error)
            if let data {
                Section {
                    Toggle("Daily digest", isOn: binding(\.digest))
                } footer: {
                    Text("One email each morning, after \(data.digestTimeUtc) UTC, that rolls up informational alerts held overnight. Turn it off and those alerts stay in your inbox only.")
                }

                Section {
                    Toggle("Email", isOn: binding(\.email))
                    Toggle("Push to this app", isOn: binding(\.push))
                    Button {
                        Task { await sendTest() }
                    } label: {
                        HStack {
                            Label("Send a test notification", systemImage: "bell.badge")
                            if testing { Spacer(); ProgressView() }
                        }
                    }
                    .disabled(testing)
                    if let testResult {
                        Text(testResult).font(.footnote).foregroundStyle(.secondary)
                    }
                } header: {
                    Text("How alerts reach you")
                } footer: {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("For the company alerts below. They still show in your inbox. Approvals, scheduled reports, and service notices aren't affected.")
                        if systemDenied, prefs.push {
                            Button("Notifications are off for Nidus in Settings. Turn them on") {
                                if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
                            }
                            .font(.footnote)
                        }
                    }
                }

                Section {
                    if data.rules.isEmpty {
                        Text("Your role doesn't receive any company alerts.").foregroundStyle(.secondary)
                    }
                    ForEach(data.rules) { rule in
                        Toggle(isOn: ruleBinding(rule.key)) {
                            VStack(alignment: .leading, spacing: 2) {
                                HStack(spacing: 6) {
                                    Text(rule.label)
                                    if rule.severity == "urgent" {
                                        Image(systemName: "exclamationmark.triangle.fill")
                                            .font(.caption)
                                            .foregroundStyle(.red)
                                            .accessibilityLabel("Urgent")
                                    }
                                }
                                Text(rule.companyEnabled ? rule.description : "Off for the company.")
                                    .font(.footnote)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        .disabled(!rule.companyEnabled)
                    }
                } header: {
                    Text("Alerts you receive")
                } footer: {
                    Text("Turn off an alert to stop getting it at all, in your inbox too. Admins choose which alerts the company sends.")
                }
            }
        }
        .overlay {
            if data == nil, error == nil { ProgressView() }
        }
        .navigationTitle("Notifications")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
    }

    /// Registers this device again (in case it never did), then asks Nidus to push to the person's own devices.
    private func sendTest() async {
        testing = true
        testResult = nil
        defer { testing = false }
        let settings = await UNUserNotificationCenter.current().notificationSettings()
        if settings.authorizationStatus == .denied {
            testResult = "Notifications are off for Nidus in Settings. Turn them on, then try again."
            return
        }
        await PushRegistration.start(store)
        // Give APNs a moment to hand over the device token before Nidus looks for this device.
        try? await Task.sleep(for: .seconds(2))
        do {
            let result = try await store.convex.sendTestPush()
            testResult = switch result.status {
            case "sent": "Sent to \(result.detail). It should arrive in a few seconds."
            case "not_configured": "Push isn't set up on this Nidus server yet. Alerts still reach your inbox and email."
            case "skipped": "This device hasn't registered for push yet. Allow notifications, wait a moment, and try again."
            default: "Apple didn't deliver it (\(result.detail)). Sign out and back in to register this device again."
            }
        } catch {
            testResult = error.localizedDescription
        }
    }

    private func binding(_ keyPath: WritableKeyPath<NotificationPreferencesUpdate, Bool>) -> Binding<Bool> {
        Binding(
            get: { prefs[keyPath: keyPath] },
            set: { value in
                var next = prefs
                next[keyPath: keyPath] = value
                Task { await save(next) }
            }
        )
    }

    private func ruleBinding(_ key: String) -> Binding<Bool> {
        Binding(
            get: { !prefs.mutedRules.contains(key) },
            set: { on in
                var next = prefs
                next.mutedRules.removeAll { $0 == key }
                if !on { next.mutedRules.append(key) }
                Task { await save(next) }
            }
        )
    }

    private func load() async {
        do {
            let loaded = try await store.convex.notificationPreferences()
            data = loaded
            prefs = NotificationPreferencesUpdate(
                digest: loaded.digest,
                email: loaded.email,
                push: loaded.push,
                mutedRules: loaded.rules.filter(\.muted).map(\.key)
            )
            error = nil
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
        let status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        systemDenied = status == .denied
    }

    /// Shows the change at once and puts it back if the save fails.
    private func save(_ next: NotificationPreferencesUpdate) async {
        let previous = prefs
        prefs = next
        do {
            try await store.convex.updateNotificationPreferences(next)
            error = nil
        } catch {
            prefs = previous
            self.error = error.localizedDescription
        }
    }
}
