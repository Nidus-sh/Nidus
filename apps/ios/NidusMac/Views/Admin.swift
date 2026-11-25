import AppKit
import CoreImage.CIFilterBuiltins
import SwiftUI
import UniformTypeIdentifiers

// Administration. Platform-operator pages stay on the web.

/// A titled settings page: a grouped form inside the detail column.
private struct AdminPage<Content: View>: View {
    var subtitle: String?
    @ViewBuilder let content: Content
    var body: some View {
        Form {
            if let subtitle { Section { Text(subtitle).foregroundStyle(.secondary) } }
            content
        }
        .formStyle(.grouped)
    }
}

/// A secret field that keeps the saved value when left blank.
private struct SecretField: View {
    let title: String
    let configured: Bool
    let last4: String?
    @Binding var text: String
    var body: some View {
        SecureField(title, text: $text, prompt: Text(configured ? "Saved (•••\(last4 ?? "")). Leave blank to keep." : "Not set"))
    }
}

// MARK: - Users

struct UsersAdminView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @State private var search = ""
    @State private var creating = false
    @State private var selection: ConvexID?

    var body: some View {
        Loaded(load: { try await store.convex.companyUsers() }) { data, reload in
            let users = data.users.filter { search.isEmpty || $0.displayName.localizedCaseInsensitiveContains(search) || ($0.email ?? "").localizedCaseInsensitiveContains(search) }
            Table(users, selection: $selection) {
                TableColumn("Name") { u in
                    HStack {
                        Text(u.displayName)
                        if u.isOwner { StatusBadge(text: "Owner", tone: .info) }
                        if u.invitePending { StatusBadge(text: "Invited", tone: .warn) }
                    }
                }
                TableColumn("Email") { Text($0.email ?? "").foregroundStyle(.secondary) }
                TableColumn("Roles") { Text($0.roles.map { "\(Fmt.title($0.key))\($0.source == "direct" ? "" : " (\($0.source))")" }.joined(separator: ", ")) }
                TableColumn("Sign-in") { u in Text(u.fromDirectory ? "Microsoft" : u.hasPassword ? "Password" : "—").foregroundStyle(.secondary) }.width(90)
                TableColumn("Locations") { Text($0.locationScope.isEmpty ? "All" : $0.locationScope.map(\.name).joined(separator: ", ")) }
                TableColumn("Status") { u in StatusBadge(text: u.accountEnabled ? Fmt.title(u.lifecycle) : "Disabled", tone: u.accountEnabled && u.lifecycle == "active" ? .good : .warn) }.width(100)
            }
            .contextMenu(forSelectionType: ConvexID.self) { ids in
                if let id = ids.first { OpenMenu(route: .user(id)) }
            } primaryAction: { ids in
                if let id = ids.first { navigator.open(.user(id)) }
            }
            .searchable(text: $search)
            .toolbar {
                ToolbarItem { Button("New User", systemImage: "person.badge.plus") { creating = true } }
            }
            .sheet(isPresented: $creating) { NewUserSheet(passwordEnabled: data.passwordEnabled, emailReady: data.emailReady) { Task { await reload() } } }
        }
    }
}

private struct NewUserSheet: View {
    @Environment(SessionStore.self) private var store
    let passwordEnabled: Bool
    let emailReady: Bool
    let done: () -> Void
    @State private var name = ""
    @State private var email = ""
    @State private var password = ""
    @State private var role: RoleKey = .viewer
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "New User", action: "Create", disabled: name.trimmed.isEmpty || !email.contains("@"), runner: runner, submit: {
            try await store.convex.createUser(name: name.trimmed, email: email.trimmed, password: password.blankAsNil, role: role)
            done()
        }) {
            TextField("Name", text: $name)
            TextField("Email", text: $email)
            Picker("Role", selection: $role) { ForEach(RoleKey.allCases) { Text($0.label).tag($0) } }
            if passwordEnabled {
                SecureField("Temporary password", text: $password, prompt: Text(emailReady ? "Blank emails an invite" : "Required"))
            }
        }
    }
}

struct UserAdminPage: View {
    @Environment(SessionStore.self) private var store
    let id: ConvexID
    @State private var scoping = false
    @State private var renaming = false
    @State private var resetting = false
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(id: id, load: { try await store.convex.companyUser(id) }) { detail, reload in
            let u = detail.user
            Form {
                Section {
                    LabeledContent("Name", value: u.displayName)
                    Field("Email", u.email)
                    Field("Directory name", u.directoryDisplayName)
                    LabeledContent("Sign-in", value: u.fromDirectory ? "Microsoft (directory)" : u.hasPassword ? "Company password" : "Not set up")
                    LabeledContent("Status", value: u.accountEnabled ? Fmt.title(u.lifecycle) : "Disabled")
                    if u.isOwner { LabeledContent("Owner", value: "Yes") }
                }
                Section("Role") {
                    Picker("Direct role", selection: Binding(get: { RoleKey(rawValue: u.roles.first { $0.source == "direct" }?.key ?? "") }, set: { role in
                        guard let role else { return }
                        runner.run { try await store.convex.setUserRole(id, role); await reload() }
                    })) {
                        Text("None").tag(RoleKey?.none)
                        ForEach(RoleKey.allCases) { Text($0.label).tag(RoleKey?.some($0)) }
                    }
                    ForEach(u.roles.filter { $0.source != "direct" }, id: \.self) { role in
                        LabeledContent(Fmt.title(role.key), value: "From \(role.source)")
                    }
                }
                Section("Location scope") {
                    Text(u.locationScope.isEmpty ? "Every location" : u.locationScope.map(\.path).joined(separator: "\n"))
                    Button("Change…") { scoping = true }
                }
            }
            .formStyle(.grouped)
            .navigationTitle(u.displayName)
            .toolbar {
                ToolbarItem { Button("Rename", systemImage: "pencil") { renaming = true } }
                if detail.passwordEnabled && !u.fromDirectory {
                    ToolbarItem {
                        Menu("Password") {
                            Button("Set Temporary Password…") { resetting = true }
                            if detail.emailReady {
                                Button("Email a Reset Link") { runner.run { runner.notice = try await store.convex.sendResetLink(id) } }
                            }
                        }
                    }
                }
            }
            .sheet(isPresented: $renaming) {
                TextPromptSheet(title: "Display Name", label: "Name (blank uses the directory name)", initial: u.customName ? u.displayName : "") { name in
                    try await store.convex.setUserName(id, name.blankAsNil)
                    await reload()
                }
            }
            .sheet(isPresented: $resetting) {
                TextPromptSheet(title: "Temporary Password", label: "At least 12 characters", action: "Set") { password in
                    try await store.convex.resetUserPassword(id, password)
                    runner.notice = "They'll choose a new password when they next sign in."
                }
            }
            .sheet(isPresented: $scoping) { ScopeSheet(userId: id, current: Set(u.locationScope.map(\.id))) { Task { await reload() } } }
        }
        .runnerAlerts(runner)
    }
}

private struct ScopeSheet: View {
    @Environment(SessionStore.self) private var store
    let userId: ConvexID
    let current: Set<ConvexID>
    let done: () -> Void
    @State private var chosen = Set<ConvexID>()
    @State private var locations: [Location] = []
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Location Scope", runner: runner, submit: {
            try await store.convex.setUserScope(userId, Array(chosen))
            done()
        }) {
            Text("Leave everything unchecked for every location.").foregroundStyle(.secondary)
            ForEach(locations) { location in
                Toggle(isOn: Binding(get: { chosen.contains(location.id) }, set: { if $0 { chosen.insert(location.id) } else { chosen.remove(location.id) } })) {
                    Text(String(repeating: "   ", count: location.depth) + location.name)
                }
            }
        }
        .task {
            chosen = current
            locations = (try? await store.convex.locations()) ?? []
        }
    }
}

// MARK: - Groups and Entra

struct GroupsAdminView: View {
    @Environment(SessionStore.self) private var store
    @State private var adding = false
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(load: { () async throws -> ([GroupMapping], [RoleInfo]) in
            async let m = store.convex.groupMappings()
            async let r = store.convex.roleCatalog()
            return try await (m, r)
        }) { data, reload in
            let (mappings, roles) = data
            AdminPage(subtitle: "People get roles from their Entra security groups. Changes apply at their next sign-in or sync.") {
                Section("Mappings") {
                    if mappings.isEmpty { Text("No group mappings.").foregroundStyle(.secondary) }
                    ForEach(mappings) { m in
                        HStack {
                            VStack(alignment: .leading) {
                                Text(m.displayLabel ?? m.entraGroupObjectId)
                                Text(m.entraGroupObjectId).font(.caption.monospaced()).foregroundStyle(.secondary)
                            }
                            Spacer()
                            Text(m.roleName)
                            Button { runner.run { try await store.convex.removeGroupMapping(m.id); await reload() } } label: { Image(systemName: "trash") }.buttonStyle(.borderless)
                        }
                    }
                    Button("Add Mapping", systemImage: "plus") { adding = true }
                }
                Section("Roles") {
                    ForEach(roles) { role in
                        VStack(alignment: .leading) {
                            Text(role.name).bold()
                            Text(role.description).foregroundStyle(.secondary)
                            Text(role.permissions.joined(separator: ", ")).font(.caption.monospaced()).foregroundStyle(.tertiary)
                        }
                    }
                }
            }
            .sheet(isPresented: $adding) { GroupMappingSheet { Task { await reload() } } }
        }
        .runnerAlerts(runner)
    }
}

private struct GroupMappingSheet: View {
    @Environment(SessionStore.self) private var store
    let done: () -> Void
    @State private var groupId = ""
    @State private var label = ""
    @State private var role: RoleKey = .viewer
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Map a Group", action: "Add", disabled: groupId.trimmed.count < 8, runner: runner, submit: {
            try await store.convex.saveGroupMapping(groupId: groupId.trimmed, role: role, label: label.blankAsNil)
            done()
        }) {
            TextField("Entra group object ID", text: $groupId)
            TextField("Label", text: $label)
            Picker("Role", selection: $role) { ForEach(RoleKey.allCases) { Text($0.label).tag($0) } }
        }
    }
}

struct EntraAdminView: View {
    @Environment(SessionStore.self) private var store
    @State private var tenantId = ""
    @State private var clientId = ""
    @State private var secret = ""
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(load: { try await store.convex.entraSettings() }) { s, reload in
            AdminPage(subtitle: "Microsoft sign-in for this company. Register an app in Entra with the redirect URIs below.") {
                if let problem = s.problem { Section { Label(problem, systemImage: "exclamationmark.triangle").foregroundStyle(.orange) } }
                Section("App registration") {
                    TextField("Directory (tenant) ID", text: $tenantId)
                    TextField("Application (client) ID", text: $clientId)
                    SecretField(title: "Client secret", configured: s.clientSecretConfigured, last4: s.clientSecretLast4, text: $secret)
                    Button("Save") {
                        runner.run {
                            try await store.convex.saveEntra(tenantId: tenantId.trimmed, clientId: clientId.trimmed, clientSecret: secret.blankAsNil)
                            secret = ""
                            runner.notice = "Saved."
                            await reload()
                        }
                    }
                }
                Section("Redirect URIs") {
                    ForEach(s.redirectUris, id: \.self) { uri in
                        HStack {
                            Text(uri).font(.callout.monospaced()).textSelection(.enabled)
                            Spacer()
                            Button { NSPasteboard.general.clearContents(); NSPasteboard.general.setString(uri, forType: .string) } label: { Image(systemName: "doc.on.doc") }.buttonStyle(.borderless)
                        }
                    }
                }
                Section {
                    LabeledContent("Authority", value: s.authority)
                    LabeledContent("Scopes", value: s.scopes.joined(separator: " "))
                    LabeledContent("Source", value: Fmt.title(s.source))
                }
            }
            .onAppear { tenantId = s.tenantId ?? ""; clientId = s.clientId ?? "" }
        }
        .runnerAlerts(runner)
    }
}

// MARK: - Integrations

nonisolated struct MdmSetting: Decodable, Identifiable {
    let provider: String
    let label: String
    let enabled: Bool
    let fields: [String: String?]
    let secretConfigured: Bool
    let secretLast4: String?
    let problem: String?
    let entitled: Bool
    var id: String { provider }
}

struct IntegrationsAdminView: View {
    @Environment(SessionStore.self) private var store
    @State private var tab = 0

    var body: some View {
        VStack(spacing: 0) {
            Picker("", selection: $tab) {
                Text("Directory").tag(0)
                Text("Intune").tag(1)
                Text("Datto").tag(2)
                Text("Jamf, Kandji, Google").tag(3)
                Text("Freshdesk").tag(4)
                if store.has("scim") { Text("SCIM").tag(5) }
            }
            .pickerStyle(.segmented).labelsHidden().padding(10)
            switch tab {
            case 0: DirectorySyncSettings()
            case 1, 2: DiscoverySettingsView(intune: tab == 1)
            case 3: DeviceSourcesSettings()
            case 4: FreshdeskSettingsView()
            default: ScimSettings()
            }
        }
    }
}

private struct DirectorySyncSettings: View {
    @Environment(SessionStore.self) private var store
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(load: { try await store.convex.directoryStatus() }) { s, reload in
            AdminPage(subtitle: "People sync from Microsoft Entra every hour.") {
                if let blocker = s.blocker { Section { Label(blocker, systemImage: "exclamationmark.triangle").foregroundStyle(.orange) } }
                Section("Settings") {
                    toggle("Sync people", "syncEnabled", s.settings.syncEnabled, reload)
                    toggle("Include guests", "includeGuests", s.settings.includeGuests, reload)
                    toggle("Sync cost center", "syncCostCenter", s.settings.syncCostCenter, reload)
                    toggle("Allow editing synced fields", "allowEditing", s.settings.allowEditing, reload)
                    toggle("Hide unlicensed people", "hideUnlicensed", s.settings.hideUnlicensed, reload)
                }
                Section("People") {
                    LabeledContent("Total", value: s.counts.total.whole)
                    LabeledContent("Active", value: s.counts.active.whole)
                    LabeledContent("Disabled", value: s.counts.disabled.whole)
                    LabeledContent("Departed", value: s.counts.departed.whole)
                    LabeledContent("Guests", value: s.counts.guests.whole)
                    LabeledContent("Unlicensed", value: s.counts.unlicensed.whole)
                    Button("Sync Now") { runner.run { try await store.convex.syncDirectory(); runner.notice = "Sync started." } }
                }
            }
        }
        .runnerAlerts(runner)
    }

    private func toggle(_ title: String, _ key: String, _ value: Bool, _ reload: @escaping () async -> Void) -> some View {
        Toggle(title, isOn: Binding(get: { value }, set: { v in runner.run { try await store.convex.updateDirectorySetting(key, v); await reload() } }))
    }
}

private struct DiscoverySettingsView: View {
    @Environment(SessionStore.self) private var store
    let intune: Bool
    @State private var enabled = false
    @State private var custom = false
    @State private var directoryId = ""
    @State private var clientId = ""
    @State private var secret = ""
    @State private var apiUrl = ""
    @State private var apiKey = ""
    @State private var apiSecret = ""
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(id: intune, load: { try await store.convex.discoverySettings() }) { s, reload in
            AdminPage {
                if intune {
                    if let p = s.intune.problem { Section { Label(p, systemImage: "exclamationmark.triangle").foregroundStyle(.orange) } }
                    Section("Microsoft Intune") {
                        Toggle("On", isOn: $enabled)
                        Toggle("Use separate app credentials", isOn: $custom)
                        if custom {
                            TextField("Directory (tenant) ID", text: $directoryId)
                            TextField("Client ID", text: $clientId)
                            SecretField(title: "Client secret", configured: s.intune.clientSecretConfigured, last4: s.intune.clientSecretLast4, text: $secret)
                        } else {
                            Text("Uses the Entra sign-in app. It needs DeviceManagementManagedDevices.Read.All.").foregroundStyle(.secondary)
                        }
                        Button("Save") {
                            runner.run {
                                try await store.convex.saveIntune(enabled: enabled, custom: custom, directoryId: directoryId.blankAsNil, clientId: clientId.blankAsNil, clientSecret: secret.blankAsNil)
                                secret = ""; runner.notice = "Saved."; await reload()
                            }
                        }
                    }
                } else {
                    if let p = s.datto.problem { Section { Label(p, systemImage: "exclamationmark.triangle").foregroundStyle(.orange) } }
                    Section("Datto RMM") {
                        Toggle("On", isOn: $enabled)
                        TextField("API URL", text: $apiUrl, prompt: Text("https://pinotage-api.centrastage.net"))
                        SecretField(title: "API key", configured: s.datto.apiKeyConfigured, last4: s.datto.apiKeyLast4, text: $apiKey)
                        SecretField(title: "API secret key", configured: s.datto.apiSecretConfigured, last4: s.datto.apiSecretLast4, text: $apiSecret)
                        Text("In Datto RMM, Setup → Users: generate API keys for a user with API access, then copy the API URL, key and secret key.")
                            .foregroundStyle(.secondary)
                        HStack {
                            Button("Save") {
                                runner.run {
                                    try await store.convex.saveDatto(enabled: enabled, apiUrl: apiUrl.trimmed, apiKey: apiKey.blankAsNil, apiSecret: apiSecret.blankAsNil)
                                    apiKey = ""; apiSecret = ""; runner.notice = "Saved."; await reload()
                                }
                            }
                            Button("Sync Now") { runner.run { try await store.convex.syncDiscovery("datto"); runner.notice = "Datto sync started." } }
                        }
                    }
                }
            }
            .onAppear {
                if intune {
                    enabled = s.intune.enabled; custom = s.intune.credentialSource == "custom"
                    directoryId = s.intune.directoryId ?? ""; clientId = s.intune.clientId ?? ""
                } else {
                    enabled = s.datto.enabled; apiUrl = s.datto.apiUrl ?? ""
                }
            }
        }
        .runnerAlerts(runner)
    }
}

private struct DeviceSourcesSettings: View {
    @Environment(SessionStore.self) private var store

    var body: some View {
        Loaded(load: { () async throws -> [MdmSetting] in
            struct R: Decodable { let settings: [MdmSetting] }
            let r: R = try await store.convex.query("deviceSources:getSettings")
            return r.settings
        }) { settings, reload in
            AdminPage(subtitle: "More device sources for discovery.") {
                ForEach(settings) { s in MdmSourceSection(setting: s, reload: reload) }
            }
        }
    }
}

private struct MdmSourceSection: View {
    @Environment(SessionStore.self) private var store
    let setting: MdmSetting
    let reload: () async -> Void
    @State private var enabled = false
    @State private var fields: [String: String] = [:]
    @State private var secret = ""
    @State private var runner = ActionRunner()

    private var fieldKeys: [(String, String)] {
        switch setting.provider {
        case "jamf": [("baseUrl", "Jamf Pro URL"), ("clientId", "API client ID")]
        case "kandji": [("apiUrl", "API URL")]
        default: [("customerId", "Customer ID"), ("adminEmail", "Admin email"), ("serviceAccountEmail", "Service account email")]
        }
    }

    var body: some View {
        Section(setting.label) {
            if !setting.entitled {
                Text("Your plan does not include this source.").foregroundStyle(.secondary)
            } else {
                if let p = setting.problem { Label(p, systemImage: "exclamationmark.triangle").foregroundStyle(.orange) }
                Toggle("On", isOn: $enabled)
                ForEach(fieldKeys, id: \.0) { key, label in
                    TextField(label, text: Binding(get: { fields[key] ?? "" }, set: { fields[key] = $0 }))
                }
                SecretField(title: setting.provider == "google" ? "Service account key (JSON)" : setting.provider == "jamf" ? "Client secret" : "API token", configured: setting.secretConfigured, last4: setting.secretLast4, text: $secret)
                Button("Save") {
                    runner.run {
                        var args = Args()
                        args["provider"] = setting.provider
                        args["enabled"] = enabled
                        args["fields"] = fields.mapValues { $0.trimmed }
                        args["secret"] = secret.blankAsNil
                        try await store.convex.call("mutation", "deviceSources:saveSettings", args)
                        secret = ""
                        runner.notice = "Saved."
                        await reload()
                    }
                }
                if setting.enabled, setting.problem == nil, setting.secretConfigured {
                    Button("Sync Now") {
                        runner.run { try await store.convex.syncDiscovery(setting.provider); runner.notice = "\(setting.label) sync started." }
                    }
                }
            }
        }
        .onAppear {
            enabled = setting.enabled
            fields = setting.fields.compactMapValues { $0 }
        }
        .runnerAlerts(runner)
    }
}

private struct FreshdeskSettingsView: View {
    @Environment(SessionStore.self) private var store
    @State private var enabled = false
    @State private var domain = ""
    @State private var field = ""
    @State private var apiKey = ""
    @State private var webhook = ""
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(load: { try await store.convex.freshdeskSettings() }) { s, reload in
            AdminPage(subtitle: "Pull Freshdesk tickets that mention an asset tag.") {
                if let p = s.problem { Section { Label(p, systemImage: "exclamationmark.triangle").foregroundStyle(.orange) } }
                Section("Freshdesk") {
                    Toggle("On", isOn: $enabled)
                    TextField("Domain", text: $domain, prompt: Text("yourcompany.freshdesk.com"))
                    TextField("Asset tag field", text: $field, prompt: Text("cf_asset_tag"))
                    SecretField(title: "API key", configured: s.apiKeyConfigured, last4: s.apiKeyLast4, text: $apiKey)
                    SecretField(title: "Webhook secret", configured: s.webhookSecretConfigured, last4: s.webhookSecretLast4, text: $webhook)
                    HStack {
                        Button("Save") {
                            runner.run {
                                try await store.convex.saveFreshdesk(enabled: enabled, domain: domain.trimmed, assetTagField: field.blankAsNil, apiKey: apiKey.blankAsNil, webhookSecret: webhook.blankAsNil)
                                apiKey = ""; webhook = ""; runner.notice = "Saved."; await reload()
                            }
                        }
                        Button("Test Connection") { runner.run { runner.notice = try await store.convex.testFreshdesk() } }
                        Button("Sync Now") { runner.run { try await store.convex.syncFreshdesk(); runner.notice = "Sync started." } }
                    }
                }
                if let last = s.lastSync {
                    Section("Last sync") {
                        LabeledContent("Status", value: Fmt.title(last.status))
                        LabeledContent("Started", value: Fmt.dateTime(last.startedAt))
                        Field("Error", last.error)
                    }
                }
            }
            .onAppear { enabled = s.enabled; domain = s.domain ?? ""; field = s.assetTagField ?? "" }
        }
        .runnerAlerts(runner)
    }
}

private struct ScimSettings: View {
    @Environment(SessionStore.self) private var store
    @State private var newToken: String?
    @State private var runner = ActionRunner()

    private struct Token: Decodable, Identifiable { let id: ConvexID; let prefix: String; let createdAt: Double; let lastUsedAt: Double? }
    private struct Group: Decodable, Identifiable { let id: ConvexID; let displayName: String; let members: Double }

    var body: some View {
        Loaded(load: { () async throws -> ([Token], [Group]) in
            struct R: Decodable { let tokens: [Token] }
            struct G: Decodable { let groups: [Group] }
            async let r: R = store.convex.query("scim:listTokens")
            async let g: G? = try? store.convex.query("scim:groupsOverview")
            return try await (r.tokens, g?.groups ?? [])
        }) { data, reload in
            let (tokens, groups) = data
            AdminPage(subtitle: "SCIM 2.0 provisioning from Entra or Okta. Base URL: https://\(store.access?.company?.slug ?? "company").nidus.sh/scim/v2") {
                if let newToken {
                    Section("New token (shown once)") {
                        Text(newToken).font(.callout.monospaced()).textSelection(.enabled)
                        Button("Copy") { NSPasteboard.general.clearContents(); NSPasteboard.general.setString(newToken, forType: .string) }
                    }
                }
                Section("Tokens") {
                    ForEach(tokens) { t in
                        HStack {
                            Text("\(t.prefix)…").monospaced()
                            Text("Created \(Fmt.date(t.createdAt)), last used \(Fmt.relative(t.lastUsedAt))").foregroundStyle(.secondary)
                            Spacer()
                            Button("Revoke") { runner.run { try await store.convex.call("mutation", "scim:revokeToken", Args(values: ["tokenId": AnyEncodable(t.id)])); await reload() } }
                        }
                    }
                    Button("Create Token", systemImage: "plus") {
                        runner.run {
                            struct R: Decodable { let token: String }
                            let r: R = try await store.convex.mutation("scim:createToken")
                            newToken = r.token
                            await reload()
                        }
                    }
                }
                if !groups.isEmpty {
                    Section {
                        ForEach(groups) { group in
                            LabeledContent(group.displayName, value: "\(group.members.whole) member\(group.members == 1 ? "" : "s")")
                        }
                    } header: {
                        Text("Groups pushed")
                    } footer: {
                        Text("Nidus roles still come from your Entra group mappings.").font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
        }
        .runnerAlerts(runner)
    }
}

// MARK: - Alerts

struct AlertsAdminView: View {
    @Environment(SessionStore.self) private var store
    @State private var teamsOn = false
    @State private var webhook = ""
    @State private var reorder = ""
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(load: { try await store.convex.alertRules() }) { rules, reload in
            AdminPage {
                Section("Rules") {
                    Grid(alignment: .leading, horizontalSpacing: 14, verticalSpacing: 10) {
                        GridRow {
                            Text("Rule").bold(); Text("On").bold(); Text("Severity").bold(); Text("Email").bold(); Text("Teams").bold(); Text("Push").bold()
                        }
                        ForEach(rules.rules) { rule in
                            GridRow {
                                VStack(alignment: .leading) {
                                    Text(rule.label)
                                    Text(rule.description).font(.caption).foregroundStyle(.secondary)
                                }
                                ruleToggle(rule, \.enabled, reload)
                                Picker("", selection: Binding(get: { rule.severity }, set: { v in var r = rule; r.severity = v; save(r, reload) })) {
                                    Text("Info").tag("info"); Text("Warning").tag("warning"); Text("Urgent").tag("urgent")
                                }
                                .labelsHidden().frame(width: 100)
                                ruleToggle(rule, \.email, reload)
                                ruleToggle(rule, \.teams, reload)
                                ruleToggle(rule, \.push, reload)
                            }
                        }
                    }
                    Button("Check Now") { runner.run { try await store.convex.evaluateAlerts(); runner.notice = "Rules checked." } }
                }
                Section("Microsoft Teams") {
                    Toggle("Post alerts to Teams", isOn: $teamsOn)
                    SecureField("Incoming webhook URL", text: $webhook, prompt: Text(rules.teams?.configured == true ? "Saved (…\(rules.teams?.last4 ?? "")). Leave blank to keep." : "https://…"))
                    Button("Save") { runner.run { try await store.convex.updateTeams(enabled: teamsOn, webhookUrl: webhook.trimmed); webhook = ""; await reload() } }
                }
                Section("Low stock") {
                    TextField("Default reorder point", text: $reorder)
                    Button("Save") { runner.run { try await store.convex.setDefaultReorderPoint(Int(reorder.trimmed)); await reload() } }
                }
            }
            .onAppear {
                teamsOn = rules.teams?.enabled ?? false
                reorder = rules.defaultReorderPoint.map { String(Int($0)) } ?? ""
            }
        }
        .runnerAlerts(runner)
    }

    private func ruleToggle(_ rule: AlertRules.Rule, _ key: WritableKeyPath<AlertRules.Rule, Bool>, _ reload: @escaping () async -> Void) -> some View {
        Toggle("", isOn: Binding(get: { rule[keyPath: key] }, set: { v in var r = rule; r[keyPath: key] = v; save(r, reload) })).labelsHidden()
    }

    private func save(_ rule: AlertRules.Rule, _ reload: @escaping () async -> Void) {
        runner.run { try await store.convex.updateAlertRule(rule); await reload() }
    }
}

// MARK: - Features

nonisolated struct ModuleSettings: Decodable {
    struct Module: Decodable, Identifiable {
        let key: String
        let label: String
        let description: String
        let requires: [String]
        let requiresAny: [String]
        let group: String
        let enabled: Bool
        let effective: Bool
        let planBlocked: Bool
        var id: String { key }
    }
    let modules: [Module]
    let distanceUnit: String
    let entriesNeedProject: Bool
    let laborRateMinor: Double?
    let laborCurrency: String?
}

struct FeaturesAdminView: View {
    @Environment(SessionStore.self) private var store
    @State private var enabled = Set<String>()
    @State private var unit = "mi"
    @State private var needProject = false
    @State private var labor = ""
    @State private var laborCurrency = "USD"
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(load: { () async throws -> ModuleSettings in try await store.convex.query("companyModules:settings") }) { settings, reload in
            AdminPage(subtitle: "Turn optional modules on or off for everyone in this company.") {
                ForEach(Array(Set(settings.modules.map(\.group))).sorted(), id: \.self) { group in
                    Section(Fmt.title(group)) {
                        ForEach(settings.modules.filter { $0.group == group }) { m in
                            Toggle(isOn: Binding(get: { enabled.contains(m.key) }, set: { if $0 { enabled.insert(m.key) } else { enabled.remove(m.key) } })) {
                                VStack(alignment: .leading) {
                                    HStack {
                                        Text(m.label)
                                        if m.planBlocked { StatusBadge(text: "Not on your plan", tone: .warn) }
                                        if m.enabled && !m.effective && !m.planBlocked { StatusBadge(text: "Needs \((m.requires + m.requiresAny).joined(separator: ", "))") }
                                    }
                                    Text(m.description).font(.caption).foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                }
                Section("Projects and field work") {
                    Picker("Distance unit", selection: $unit) { Text("Miles").tag("mi"); Text("Kilometers").tag("km") }
                    Toggle("Trips and time need a project", isOn: $needProject)
                    HStack {
                        TextField("Labor rate per hour", text: $labor)
                        TextField("Currency", text: $laborCurrency).frame(width: 70)
                    }
                }
                Section {
                    Button("Save") {
                        runner.run {
                            var args = Args()
                            args["enabled"] = Array(enabled).sorted()
                            args["distanceUnit"] = unit
                            args["entriesNeedProject"] = needProject
                            let minor = Fmt.minor(from: labor)
                            args["laborRateMinor"] = Nullable(minor)
                            args["laborCurrency"] = Nullable(minor == nil ? nil : laborCurrency.trimmed.uppercased())
                            try await store.convex.call("mutation", "companyModules:save", args)
                            await store.loadModules()
                            runner.notice = "Saved."
                            await reload()
                        }
                    }
                    .buttonStyle(.borderedProminent)
                }
            }
            .onAppear {
                enabled = Set(settings.modules.filter(\.enabled).map(\.key))
                unit = settings.distanceUnit
                needProject = settings.entriesNeedProject
                labor = Fmt.major(settings.laborRateMinor)
                laborCurrency = settings.laborCurrency ?? "USD"
            }
        }
        .runnerAlerts(runner)
    }
}

// MARK: - Billing

/// Plan and usage. The Mac app sells nothing: plans, add-ons and the card are handled on the website (Stripe).
struct BillingAdminView: View {
    @Environment(SessionStore.self) private var store
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(load: { try await store.convex.billing() }) { b, _ in
            AdminPage {
                Section("Plan") {
                    LabeledContent("Plan", value: PlanCatalog.label(b.effectivePlan ?? b.plan))
                    if let status = status(b) { LabeledContent("Status", value: status) }
                    if !b.legacy, let interval = b.interval, b.status != "trialing" {
                        LabeledContent("Billing", value: interval == "year" ? "Yearly" : "Monthly")
                    }
                    if let end = b.currentPeriodEnd, b.status == "active" || b.status == "past_due" {
                        LabeledContent(b.payment.cancelAtPeriodEnd ? "Ends" : "Renews", value: Fmt.date(end))
                    }
                    ForEach(b.activeGrants, id: \.id) { grant in
                        LabeledContent(grant.label, value: grant.endsAt.map { "Granted until \(Fmt.date($0))" } ?? "Granted by Nidus")
                    }
                }
                Section {
                    LabeledContent("Assets", value: usage(b.assetCount, b.assetCap))
                    LabeledContent("Users", value: usage(b.userCount, b.userCap))
                    if let overage = b.overage, overage.billed, overage.peak > 0 {
                        LabeledContent("Extra assets this period", value: "\(PlanCatalog.count(overage.peak)) × \(PlanCatalog.money(overage.perAssetMinor)) = \(PlanCatalog.money(overage.estimateMinor))")
                    }
                } header: {
                    Text("Usage")
                } footer: {
                    if let text = PlanCatalog.overageExplanation(b) {
                        Text(text).foregroundStyle(.secondary)
                    }
                }
                Section("Add-ons") {
                    if b.addons.isEmpty { Text("No add-ons").foregroundStyle(.secondary) }
                    ForEach(b.addons, id: \.self) { Label(PlanCatalog.addonLabel($0), systemImage: "checkmark.circle.fill") }
                }
                Section {
                    if b.legacy {
                        Text("This company is on early access terms. Contact Nidus to move it onto a plan.")
                    } else if b.enterprise {
                        Text("Enterprise terms are set by contract. Contact Nidus to change them.")
                    } else if b.billedByApple {
                        Text("This company pays through the App Store on an iPhone or iPad. Manage that subscription there.")
                    } else {
                        if b.billedByStripe, b.payment.canManage, b.payment.available {
                            Button("Manage Billing…") { runner.run { NSWorkspace.shared.open(try await store.convex.stripePortal()) } }
                        }
                        if let url = webBillingURL {
                            Button(b.billedByStripe ? "Change Plan or Add-ons on the Web…" : "Choose a Plan on the Web…") { NSWorkspace.shared.open(url) }
                                .buttonStyle(.borderedProminent)
                        }
                        Text("Plans, add-ons and payment are handled on the web at \(host).").foregroundStyle(.secondary)
                    }
                }
            }
        }
        .runnerAlerts(runner)
    }

    private var host: String { "\(store.access?.company?.slug ?? "your-company").nidus.sh" }
    private var webBillingURL: URL? { store.backend.isProduction ? URL(string: "https://\(host)/admin/billing") : nil }

    private func usage(_ count: Double?, _ cap: Double?) -> String {
        let used = count.map { $0.whole } ?? "—"
        return cap.map { "\(used) of \($0.whole)" } ?? "\(used) (no limit)"
    }

    private func status(_ b: BillingView) -> String? {
        if b.legacy { return "Early access" }
        switch b.status {
        case "trialing": return b.trialEndsAt.map { "Trial, ends \(Fmt.date($0))" } ?? "Trial"
        case "active": return "Active"
        case "past_due": return "Payment due"
        case "canceled": return "Canceled (Free limits)"
        default: return b.status.map(Fmt.title)
        }
    }
}

// MARK: - Finance

nonisolated struct FiscalPolicy: Decodable {
    struct Category: Decodable, Identifiable { let id: ConvexID; let name: String; let months: Double?; let effectiveMonths: Double }
    let defaultMonths: Double
    let maxMonths: Double
    let companyMonths: Double?
    let effectiveMonths: Double
    let fiscalYearStartMonth: Double
    let currentFiscalYear: Double
    let timeZone: String
    let timeZoneSet: Bool
    let canEdit: Bool
    let categories: [Category]
}

nonisolated struct MileageRate: Decodable, Identifiable { let id: ConvexID; let unit: String; let currency: String; let rateMinor: Double; let effectiveFrom: String }

struct FinanceAdminView: View {
    @Environment(SessionStore.self) private var store
    @State private var months = ""
    @State private var startMonth = 1
    @State private var timeZone = TimeZone.current.identifier
    @State private var addingRate = false
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(load: { () async throws -> (FiscalPolicy, [MileageRate]?) in
            let policy: FiscalPolicy = try await store.convex.query("fiscal:policy")
            var rates: [MileageRate]?
            if store.has("mileage") {
                struct C: Decodable { let rates: [MileageRate] }
                rates = (try? await store.convex.query("mileage:config") as C)?.rates
            }
            return (policy, rates)
        }) { data, reload in
            let (p, rates) = data
            AdminPage {
                Section("Depreciation") {
                    TextField("Useful life (months)", text: $months, prompt: Text("Default \(p.defaultMonths.whole)"))
                    Picker("Fiscal year starts", selection: $startMonth) {
                        ForEach(1...12, id: \.self) { Text(Calendar.current.monthSymbols[$0 - 1]).tag($0) }
                    }
                    Button("Save") {
                        runner.run {
                            var args = Args()
                            args["depreciationMonths"] = Nullable(Double(months.trimmed))
                            args["fiscalYearStartMonth"] = Nullable(Double(startMonth))
                            try await store.convex.call("mutation", "fiscal:setPolicy", args)
                            await reload()
                        }
                    }
                }
                Section("By category") {
                    ForEach(p.categories) { c in
                        HStack {
                            Text(c.name)
                            Spacer()
                            TextField("", value: Binding(get: { c.months.map(Int.init) }, set: { v in
                                runner.run {
                                    try await store.convex.call("mutation", "fiscal:setCategoryDepreciation", Args(values: ["categoryId": AnyEncodable(c.id), "depreciationMonths": AnyEncodable(Nullable(v.map(Double.init)))]))
                                    await reload()
                                }
                            }), format: .number, prompt: Text("\(c.effectiveMonths.whole)"))
                            .frame(width: 80)
                            Text("months").foregroundStyle(.secondary)
                        }
                    }
                }
                Section("Time zone") {
                    Picker("Company time zone", selection: $timeZone) {
                        ForEach(TimeZone.knownTimeZoneIdentifiers, id: \.self) { Text($0).tag($0) }
                    }
                    Button("Save") { runner.run { try await store.convex.call("mutation", "fiscal:setTimeZone", Args(values: ["timeZone": AnyEncodable(timeZone)])); await reload() } }
                }
                if let rates {
                    Section("Mileage rates") {
                        ForEach(rates) { r in
                            HStack {
                                Text("\(Fmt.money(r.rateMinor, r.currency)) per \(r.unit)")
                                Text("from \(Fmt.day(r.effectiveFrom))").foregroundStyle(.secondary)
                                Spacer()
                                Button { runner.run { try await store.convex.call("mutation", "mileage:removeRate", Args(values: ["rateId": AnyEncodable(r.id)])); await reload() } } label: { Image(systemName: "trash") }.buttonStyle(.borderless)
                            }
                        }
                        Button("Add Rate", systemImage: "plus") { addingRate = true }
                    }
                }
            }
            .onAppear {
                months = p.companyMonths.map { String(Int($0)) } ?? ""
                startMonth = Int(p.fiscalYearStartMonth)
                timeZone = p.timeZone
            }
            .sheet(isPresented: $addingRate) { RateSheet(unit: store.modules?.distanceUnit ?? "mi") { Task { await reload() } } }
        }
        .runnerAlerts(runner)
    }
}

private struct RateSheet: View {
    @Environment(SessionStore.self) private var store
    let unit: String
    let done: () -> Void
    @State private var rate = ""
    @State private var currency = "USD"
    @State private var from = Date()
    @State private var fill = false
    /// Saved trips from that day with no amount (`mileage:missingRateCount`).
    @State private var missing: (count: Double, truncated: Bool)?
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Mileage Rate", action: "Add", disabled: Fmt.minor(from: rate) == nil, runner: runner, submit: {
            var args = Args()
            args["unit"] = unit
            args["currency"] = currency.trimmed.uppercased()
            args["rateMinor"] = Fmt.minor(from: rate)
            args["effectiveFrom"] = Fmt.dayString(from)
            args["fillMissing"] = fill
            try await store.convex.call("mutation", "mileage:addRate", args)
            done()
        }) {
            HStack {
                TextField("Rate per \(unit)", text: $rate, prompt: Text("0.70"))
                TextField("Currency", text: $currency, prompt: Text("USD")).labelsHidden().frame(width: 70)
            }
            DatePicker("Starting", selection: $from, displayedComponents: .date)
            if let missing, missing.count > 0 {
                Toggle("Give \(missing.count.whole)\(missing.truncated ? "+" : "") saved trip\(missing.count == 1 ? "" : "s") with no amount this rate", isOn: $fill)
                Text("Only unpaid trips from that day with no amount change. Trips that already have a rate keep it.")
                    .font(.caption).foregroundStyle(.secondary)
            } else {
                Text("A rate applies from its start day until the next one for the same unit. Old trips keep the rate they were saved with.")
                    .font(.caption).foregroundStyle(.secondary)
            }
        }
        .task(id: Fmt.dayString(from)) {
            struct R: Decodable { let count: Double; let truncated: Bool }
            let r: R? = try? await store.convex.query("mileage:missingRateCount", Args(values: ["unit": AnyEncodable(unit), "effectiveFrom": AnyEncodable(Fmt.dayString(from))]))
            missing = r.map { ($0.count, $0.truncated) }
            if (r?.count ?? 0) == 0 { fill = false }
        }
    }
}

// MARK: - AI

struct AIAdminView: View {
    @Environment(SessionStore.self) private var store
    @State private var reading = false
    @State private var provider = "anthropic"
    @State private var model = ""
    @State private var key = ""
    @State private var runner = ActionRunner()

    private struct Settings: Decodable {
        let invoiceReading: Bool
        let provider: String
        let model: String?
        let keyProvider: String?
        let keyLast4: String?
        let enabled: Bool
        let readBy: String?
        let disabledReason: String?
    }

    var body: some View {
        Loaded(load: { () async throws -> Settings in try await store.convex.query("ai:settings") }) { s, reload in
            AdminPage(subtitle: "Read invoices with your company's own Anthropic or OpenAI key. Nidus supplies no AI. On a Mac with Apple Intelligence, invoices can also be read on the device with no key.") {
                Section {
                    Toggle("Read invoices with AI", isOn: $reading)
                    Picker("Provider", selection: $provider) { Text("Anthropic").tag("anthropic"); Text("OpenAI").tag("openai") }
                    TextField("Model", text: $model, prompt: Text("Provider default"))
                    SecureField("API key", text: $key, prompt: Text(s.keyLast4.map { "Saved (…\($0)). Leave blank to keep." } ?? "Not set"))
                    HStack {
                        Button("Save") {
                            runner.run {
                                var args = Args()
                                args["invoiceReading"] = reading
                                args["provider"] = provider
                                args["model"] = Nullable(model.blankAsNil)
                                args["apiKey"] = key.blankAsNil
                                try await store.convex.call("mutation", "ai:save", args)
                                key = ""
                                await reload()
                            }
                        }
                        if s.keyLast4 != nil { Button("Remove Key") { runner.run { try await store.convex.call("mutation", "ai:removeKey"); await reload() } } }
                        Spacer()
                        Button("Test Connection") {
                            runner.run {
                                struct R: Decodable { let ok: Bool; let message: String }
                                let r: R = try await store.convex.action("aiTest:testConnection")
                                if r.ok { runner.notice = r.message } else { throw NidusError(message: r.message) }
                            }
                        }
                        .disabled(!s.enabled || runner.busy)
                        .help(s.enabled ? "Sends a tiny request with the saved key" : "Save a key and turn on invoice reading first")
                    }
                }
                Section {
                    LabeledContent("Status", value: s.enabled ? "On (\(s.readBy ?? ""))" : (s.disabledReason ?? "Off"))
                }
            }
            .onAppear { reading = s.invoiceReading; provider = s.provider; model = s.model ?? "" }
        }
        .runnerAlerts(runner)
    }
}

// MARK: - API and webhooks

struct APIAdminView: View {
    @Environment(SessionStore.self) private var store
    @State private var newKey: String?
    @State private var creatingKey = false
    @State private var creatingHook = false
    @State private var runner = ActionRunner()

    private struct Key: Decodable, Identifiable { let id: ConvexID; let name: String; let prefix: String; let scopes: [String]; let createdAt: Double; let lastUsedAt: Double? }
    private struct Hook: Decodable, Identifiable {
        struct Delivery: Decodable, Identifiable { let id: ConvexID; let event: String; let status: String; let attempts: Double }
        let id: ConvexID; let url: String; let events: [String]; let enabled: Bool; let description: String?; let consecutiveFailures: Double; let lastDeliveryAt: Double?; let recent: [Delivery]
    }

    var body: some View {
        Group {
            if !store.has("api") {
                ContentUnavailableView("API is off", systemImage: "network", description: Text("Turn on API and webhooks under Features."))
            } else {
                Loaded(load: { () async throws -> ([Key], [Hook]) in
                    struct K: Decodable { let keys: [Key] }
                    struct H: Decodable { let endpoints: [Hook] }
                    async let k: K = store.convex.query("publicApi:listKeys")
                    async let h: H = store.convex.query("publicApi:listWebhooks")
                    return try await (k.keys, h.endpoints)
                }) { data, reload in
                    let (keys, hooks) = data
                    AdminPage(subtitle: "REST API at https://\(store.access?.company?.slug ?? "company").nidus.sh/api/v1 with a bearer key.") {
                        if let newKey {
                            Section("New key (shown once)") {
                                Text(newKey).font(.callout.monospaced()).textSelection(.enabled)
                                Button("Copy") { NSPasteboard.general.clearContents(); NSPasteboard.general.setString(newKey, forType: .string) }
                            }
                        }
                        Section("API keys") {
                            ForEach(keys) { k in
                                HStack {
                                    VStack(alignment: .leading) {
                                        Text(k.name)
                                        Text("\(k.prefix)… · \(k.scopes.joined(separator: ", ")) · last used \(Fmt.relative(k.lastUsedAt))").font(.caption).foregroundStyle(.secondary)
                                    }
                                    Spacer()
                                    Button("Revoke") { runner.run { try await store.convex.call("mutation", "publicApi:revokeKey", Args(values: ["keyId": AnyEncodable(k.id)])); await reload() } }
                                }
                            }
                            Button("Create Key", systemImage: "plus") { creatingKey = true }
                        }
                        Section("Webhooks") {
                            ForEach(hooks) { h in
                                VStack(alignment: .leading, spacing: 4) {
                                    HStack {
                                        Text(h.url).font(.callout.monospaced())
                                        if h.consecutiveFailures > 0 { StatusBadge(text: "\(h.consecutiveFailures.whole) failures", tone: .bad) }
                                        Spacer()
                                        Toggle("", isOn: Binding(get: { h.enabled }, set: { v in
                                            runner.run { try await store.convex.call("mutation", "publicApi:updateWebhook", Args(values: ["endpointId": AnyEncodable(h.id), "enabled": AnyEncodable(v), "events": AnyEncodable(h.events)])); await reload() }
                                        })).labelsHidden()
                                        Button("Test") { runner.run { try await store.convex.call("mutation", "publicApi:sendTest", Args(values: ["endpointId": AnyEncodable(h.id)])); runner.notice = "Test sent." } }
                                        Button { runner.run { try await store.convex.call("mutation", "publicApi:deleteWebhook", Args(values: ["endpointId": AnyEncodable(h.id)])); await reload() } } label: { Image(systemName: "trash") }.buttonStyle(.borderless)
                                    }
                                    Text(h.events.joined(separator: ", ")).font(.caption).foregroundStyle(.secondary)
                                    ForEach(h.recent.prefix(3)) { d in Text("\(d.event): \(d.status) (\(d.attempts.whole) tries)").font(.caption2).foregroundStyle(.tertiary) }
                                }
                            }
                            Button("Add Webhook", systemImage: "plus") { creatingHook = true }
                        }
                    }
                    .sheet(isPresented: $creatingKey) {
                        ApiKeySheet { key in newKey = key; Task { await reload() } }
                    }
                    .sheet(isPresented: $creatingHook) { WebhookSheet { Task { await reload() } } }
                }
            }
        }
        .runnerAlerts(runner)
    }
}

private struct ApiKeySheet: View {
    @Environment(SessionStore.self) private var store
    let created: (String) -> Void
    static let scopes = [("assets.read", "Assets"), ("assets.write", "Create and update assets"), ("people.read", "Directory people"), ("inventory.read", "Stock items"), ("licenses.read", "Software licenses"), ("contracts.read", "Contracts")]
    @State private var name = ""
    @State private var chosen: Set<String> = ["assets.read"]
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Create API Key", action: "Create", disabled: name.trimmed.isEmpty || chosen.isEmpty, runner: runner, submit: {
            struct R: Decodable { let key: String }
            let r: R = try await store.convex.mutation("publicApi:createKey", Args(values: ["name": AnyEncodable(name.trimmed), "scopes": AnyEncodable(Array(chosen).sorted())]))
            created(r.key)
        }) {
            TextField("Name", text: $name)
            ForEach(Self.scopes, id: \.0) { key, label in
                Toggle(label, isOn: Binding(get: { chosen.contains(key) }, set: { if $0 { chosen.insert(key) } else { chosen.remove(key) } }))
            }
        }
    }
}

private struct WebhookSheet: View {
    @Environment(SessionStore.self) private var store
    let done: () -> Void
    static let events = ["asset.created", "asset.updated", "asset.archived", "asset.restored", "asset.deleted", "asset.assigned", "asset.returned", "asset.disposed", "stock.moved", "license.seat_assigned", "license.seat_released", "contract.created", "contract.updated", "loan.checked_out", "loan.returned", "maintenance.opened", "maintenance.closed", "person.left", "receipt.signed"]
    @State private var url = ""
    @State private var description = ""
    @State private var chosen = Set<String>()
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Add Webhook", action: "Add", disabled: !url.hasPrefix("https://") || chosen.isEmpty, runner: runner, submit: {
            var args = Args()
            args["url"] = url.trimmed
            args["events"] = Array(chosen).sorted()
            args["description"] = description.blankAsNil
            try await store.convex.call("mutation", "publicApi:createWebhook", args)
            done()
        }) {
            TextField("HTTPS URL", text: $url)
            TextField("Description", text: $description)
            Section("Events") {
                ForEach(Self.events, id: \.self) { e in
                    Toggle(e, isOn: Binding(get: { chosen.contains(e) }, set: { if $0 { chosen.insert(e) } else { chosen.remove(e) } }))
                }
            }
        }
    }
}

// MARK: - Branding

struct BrandingAdminView: View {
    @Environment(SessionStore.self) private var store
    @State private var name = ""
    @State private var brandName = ""
    @State private var primary = Color.black
    @State private var accent = Color.orange
    @State private var runner = ActionRunner()

    var body: some View {
        let company = store.access?.company
        AdminPage(subtitle: "Name, logo and colors for this company, on the web, in email and in the apps.") {
            Section("Name") {
                TextField("Company name", text: $name)
                TextField("Brand name", text: $brandName)
            }
            Section("Colors") {
                ColorPicker("Primary", selection: $primary, supportsOpacity: false)
                ColorPicker("Accent", selection: $accent, supportsOpacity: false)
            }
            Section("Logo") {
                HStack {
                    BrandMark(company: company, theme: store.theme, size: 56)
                    Button("Upload…") {
                        guard let url = MacFiles.pick([.png, .jpeg, .svg, .webP]) else { return }
                        runner.run {
                            try await store.convex.uploadLogo(try Data(contentsOf: url), contentType: MacFiles.contentType(of: url))
                            await store.loadAccess()
                        }
                    }
                    if company?.logoUrl != nil {
                        Button("Remove") { runner.run { try await store.convex.removeLogo(); await store.loadAccess() } }
                        Button("White Background") { runner.run { try await store.convex.setLogoBackground("#ffffff"); await store.loadAccess() } }
                        Button("Transparent") { runner.run { try await store.convex.setLogoBackground(nil); await store.loadAccess() } }
                    }
                }
            }
            Section {
                HStack(spacing: 12) {
                    faviconPreview(company)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(company?.faviconUrl != nil ? "Your uploaded favicon" : (company?.faviconUseLogo == true && company?.logoUrl != nil) ? "Your logo (no favicon uploaded)" : "The default Nidus icon")
                        Text("The small icon in browser tabs and bookmarks on your company address.").font(.caption).foregroundStyle(.secondary)
                    }
                }
                HStack {
                    Button("Upload…") {
                        guard let url = MacFiles.pick([.png, .svg, .ico]) else { return }
                        runner.run {
                            let data = try Data(contentsOf: url)
                            if data.count > 1_000_000 { throw NidusError(message: "A favicon must be 1 MB or smaller.") }
                            struct Upload: Decodable { let uploadUrl: String }
                            struct Result: Decodable { let ok: Bool; let message: String? }
                            let upload: Upload = try await store.convex.mutation("tenants:generateLogoUploadUrl")
                            let type = url.pathExtension.lowercased() == "ico" ? "image/x-icon" : MacFiles.contentType(of: url)
                            let id = try await store.convex.uploadToStorage(upload.uploadUrl, data: data, contentType: type)
                            let result: Result = try await store.convex.mutation("tenants:setFavicon", Args(values: ["storageId": AnyEncodable(id)]))
                            guard result.ok else { throw NidusError(message: result.message ?? "The favicon could not be saved.") }
                            await store.loadAccess()
                        }
                    }
                    if company?.faviconUrl != nil {
                        Button("Remove") { runner.run { try await store.convex.call("mutation", "tenants:removeFavicon"); await store.loadAccess() } }
                    }
                }
                Toggle("Use the logo when there's no favicon", isOn: Binding(
                    get: { company?.faviconUseLogo ?? false },
                    set: { value in saveFavicon(background: company?.faviconBackgroundColor, useLogo: value) }
                ))
                Picker("Tile background", selection: Binding(
                    get: { company?.faviconBackgroundColor ?? "" },
                    set: { value in saveFavicon(background: value.isEmpty ? nil : value, useLogo: company?.faviconUseLogo ?? false) }
                )) {
                    Text("Transparent").tag("")
                    Text("White").tag("#ffffff")
                    Text("Light gray").tag("#f4f4f5")
                    Text("Near black").tag("#18181b")
                    Text("Black").tag("#000000")
                    if let custom = company?.faviconBackgroundColor, !["#ffffff", "#f4f4f5", "#18181b", "#000000"].contains(custom) {
                        Text(custom).tag(custom)
                    }
                }
            } header: {
                Text("Favicon")
            } footer: {
                Text("PNG, SVG or ICO. A square image of at least 64×64 looks sharpest.").font(.caption).foregroundStyle(.secondary)
            }
            Section {
                Button("Save") {
                    runner.run {
                        try await store.convex.updateBranding(name: name.trimmed, brandName: brandName.trimmed, primary: RGB(primary).hex, accent: RGB(accent).hex)
                        await store.loadAccess()
                        runner.notice = "Saved."
                    }
                }
                .buttonStyle(.borderedProminent)
                .disabled(name.trimmed.isEmpty)
            }
        }
        .onAppear {
            name = company?.name ?? ""
            brandName = company?.brandName ?? ""
            primary = RGB(hex: company?.primaryColor)?.color ?? .black
            accent = RGB(hex: company?.accentColor)?.color ?? .orange
        }
        .runnerAlerts(runner)
    }

    private func saveFavicon(background: String?, useLogo: Bool) {
        runner.run {
            var args = Args()
            args.values["backgroundColor"] = AnyEncodable(background)
            args["useLogo"] = useLogo
            try await store.convex.call("mutation", "tenants:setFaviconOptions", args)
            await store.loadAccess()
        }
    }

    @ViewBuilder private func faviconPreview(_ company: MyAccess.Company?) -> some View {
        let source = company?.faviconUrl ?? (company?.faviconUseLogo == true ? company?.logoUrl : nil)
        let tile = source != nil ? RGB(hex: company?.faviconBackgroundColor)?.color : nil
        ZStack {
            RoundedRectangle(cornerRadius: 6).fill(tile ?? Color.clear)
            if let source, let url = URL(string: source) {
                AsyncImage(url: url) { $0.resizable().scaledToFit() } placeholder: { ProgressView().controlSize(.small) }
                    .padding(3)
            } else {
                Image(systemName: "app.dashed").font(.title2).foregroundStyle(.secondary)
            }
        }
        .frame(width: 36, height: 36)
        .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(.separator))
    }
}

// MARK: - Owner recovery

struct OwnerRecoveryAdminView: View {
    @Environment(SessionStore.self) private var store
    @State private var password = ""
    @State private var enrolling: TotpStart?
    @State private var transferTo: ConvexID?
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(load: { try await store.convex.ownerRecovery() }) { s, reload in
            AdminPage(subtitle: "A way for the company owner to sign in if Microsoft sign-in breaks: an email, password and verification app at https://\(s.slug).nidus.sh/owner.") {
                Section("Owner") {
                    LabeledContent("Owner", value: s.owner?.displayName ?? "Nobody")
                    if s.canClaim { Button("Become the Owner") { runner.run { try await store.convex.claimOwnership(); await reload() } } }
                }
                if s.isOwner {
                    Section("Recovery sign-in") {
                        LabeledContent("Status", value: s.recovery.ready ? "Ready" : s.recovery.disabledAt != nil ? "Turned off" : "Not finished")
                        Field("Email", s.recovery.email)
                        SecureField(s.recovery.passwordSet ? "New password" : "Password (12+ characters)", text: $password)
                        Button(s.recovery.passwordSet ? "Change Password" : "Save Password") {
                            runner.run {
                                try await store.ownerRecoveryPost("password", ["password": password])
                                password = ""
                                await reload()
                            }
                        }
                        .disabled(password.count < 12)
                        if s.recovery.passwordSet, !s.recovery.totpEnrolled {
                            Button("Set Up Verification App") { runner.run { enrolling = try await store.convex.beginOwnerTotp() } }
                        }
                        if s.recovery.ready {
                            Button("Turn Off Recovery", role: .destructive) { runner.run { try await store.convex.disableOwnerRecovery(); await reload() } }
                        }
                    }
                    Section("Transfer ownership") {
                        Picker("New owner", selection: $transferTo) {
                            Text("Choose…").tag(ConvexID?.none)
                            ForEach(s.transferCandidates) { Text($0.displayName).tag(ConvexID?.some($0.id)) }
                        }
                        Button("Transfer") { if let transferTo { runner.run { try await store.convex.transferOwnership(transferTo); await reload() } } }
                            .disabled(transferTo == nil)
                    }
                }
            }
            .sheet(item: Binding(get: { enrolling.map { EditBox(value: $0) } }, set: { enrolling = $0?.value })) { box in
                TotpEnrollSheet(start: box.value) { code in
                    try await store.ownerRecoveryPost("confirm-totp", ["code": code])
                    return []
                } done: { Task { await reload() } }
            }
        }
        .runnerAlerts(runner)
    }
}

/// Shows the verification-app QR and confirms the first code.
struct TotpEnrollSheet: View {
    @Environment(\.dismiss) private var dismiss
    let start: TotpStart
    let confirm: (String) async throws -> [String]
    let done: () -> Void
    @State private var code = ""
    @State private var codes: [String]?
    @State private var runner = ActionRunner()

    var body: some View {
        VStack(spacing: 16) {
            Text("Set up a verification app").font(.title2.weight(.semibold))
            if let codes {
                Text("Save these recovery codes somewhere safe. Each works once.")
                Text(codes.joined(separator: "\n")).font(.body.monospaced()).textSelection(.enabled)
                HStack {
                    Button("Copy") { NSPasteboard.general.clearContents(); NSPasteboard.general.setString(codes.joined(separator: "\n"), forType: .string) }
                    Button("Done") { done(); dismiss() }.keyboardShortcut(.defaultAction)
                }
            } else {
                if let image = qr(start.otpauthUrl) { Image(nsImage: image).interpolation(.none).resizable().frame(width: 200, height: 200) }
                Text("Scan with your authenticator, or enter this key:").foregroundStyle(.secondary)
                Text(start.secret).font(.body.monospaced()).textSelection(.enabled)
                TextField("6-digit code", text: $code).textFieldStyle(.roundedBorder).frame(width: 200)
                HStack {
                    Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                    Button("Confirm") {
                        Task {
                            await runner.perform {
                                let result = try await confirm(code.trimmed)
                                if result.isEmpty { done(); dismiss() } else { codes = result }
                            }
                        }
                    }
                    .keyboardShortcut(.defaultAction)
                    .disabled(code.trimmed.count < 6)
                }
            }
        }
        .padding(28)
        .frame(width: 420)
        .runnerAlerts(runner)
    }

    private func qr(_ text: String) -> NSImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        guard let output = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)),
              let cg = CIContext().createCGImage(output, from: output.extent) else { return nil }
        return NSImage(cgImage: cg, size: NSSize(width: cg.width, height: cg.height))
    }
}

// MARK: - Feature requests

struct FeatureRequestsAdminView: View {
    @Environment(SessionStore.self) private var store
    @State private var asking = false
    @State private var runner = ActionRunner()

    var body: some View {
        Loaded(load: { try await store.convex.featureRequests() }) { data, reload in
            AdminPage(subtitle: "Ask for features and upvote what other companies asked for.") {
                Section("Your requests") {
                    if data.ours.isEmpty { Text("None yet.").foregroundStyle(.secondary) }
                    ForEach(data.ours) { row($0, reload) }
                    Button("Ask for a Feature", systemImage: "plus") { asking = true }
                }
                Section("Popular") { ForEach(data.popular) { row($0, reload) } }
            }
            .sheet(isPresented: $asking) { FeatureRequestSheet { Task { await reload() } } }
        }
        .runnerAlerts(runner)
    }

    private func row(_ r: FeatureRequest, _ reload: @escaping () async -> Void) -> some View {
        HStack {
            Button {
                runner.run { try await store.convex.vote(r.id, on: !r.votedByUs); await reload() }
            } label: {
                VStack(spacing: 0) {
                    Image(systemName: r.votedByUs ? "arrowtriangle.up.fill" : "arrowtriangle.up")
                    Text(r.voteCount.whole).font(.caption)
                }
            }
            .buttonStyle(.borderless)
            .disabled(r.createdByUs)
            VStack(alignment: .leading) {
                Text(r.title)
                if let note = r.operatorNote { Text(note).font(.caption).foregroundStyle(.blue) }
            }
            Spacer()
            StatusBadge(text: Fmt.title(r.status))
        }
    }
}

private struct FeatureRequestSheet: View {
    @Environment(SessionStore.self) private var store
    let done: () -> Void
    @State private var title = ""
    @State private var details = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: "Ask for a Feature", action: "Send", disabled: title.trimmed.count < 5, runner: runner, submit: {
            runner.notice = try await store.convex.submitFeatureRequest(title: title.trimmed, description: details.blankAsNil)
            done()
        }) {
            TextField("What would help?", text: $title)
            TextField("Details", text: $details, axis: .vertical).lineLimit(3...8)
        }
    }
}
