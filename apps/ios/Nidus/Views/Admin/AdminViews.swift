import PhotosUI
import SwiftUI

/// Company administration (`admin.access`). Platform-operator tools stay on the web.
struct AdminView: View {
    var body: some View {
        List {
            Section("People and access") {
                RouteLink(Route.screen(.users)) { Label("Users", systemImage: "person.2.badge.key") }
                RouteLink(Route.screen(.groups)) { Label("Entra groups", systemImage: "person.3.sequence") }
                RouteLink(Route.screen(.directoryAdmin)) { Label("Directory sync", systemImage: "arrow.triangle.2.circlepath.circle") }
                RouteLink(Route.screen(.ownerRecovery)) { Label("Owner recovery", systemImage: "key") }
            }
            Section("Company") {
                RouteLink(Route.screen(.branding)) { Label("Branding", systemImage: "paintbrush") }
                RouteLink(Route.screen(.alerts)) { Label("Alerts", systemImage: "bell.badge") }
                RouteLink(Route.screen(.audit)) { Label("Audit log", systemImage: "list.bullet.rectangle") }
            }
            Section("Connections") {
                RouteLink(Route.screen(.entra)) { Label("Microsoft Entra", systemImage: "building.columns") }
                RouteLink(Route.screen(.integrations)) { Label("Device sources and Freshdesk", systemImage: "puzzlepiece.extension") }
            }
            Section {
                RouteLink(Route.screen(.featureRequests)) { Label("Feature requests", systemImage: "lightbulb") }
            }
        }
        .navigationTitle("Admin")
    }
}

// MARK: - Users

struct UsersView: View {
    @Environment(SessionStore.self) private var store
    @State private var data: CompanyUsers?
    @State private var runner = FormRunner()
    @State private var creating = false

    var body: some View {
        let users = data?.users ?? []
        List {
            ErrorSection(message: runner.error)
            ForEach(users) { user in
                RouteLink(Route.user(user.id)) {
                    HStack {
                        PersonRow(name: user.displayName, detail: user.email)
                        VStack(alignment: .trailing, spacing: 2) {
                            Text(user.roles.map { $0.key.capitalized }.joined(separator: ", ")).font(.caption)
                            if user.isOwner { Text("Owner").font(.caption2).foregroundStyle(.tint) }
                            if user.invitePending { Text("Invited").font(.caption2).foregroundStyle(.orange) }
                        }
                    }
                }
            }
        }
        .overlay { if data == nil, runner.error == nil { ProgressView() } }
        .navigationTitle("Users")
        .task { await load() }
        .refreshable { await load() }
        .toolbar {
            if data?.passwordEnabled == true {
                ToolbarItem(placement: .topBarTrailing) { Button("Add user", systemImage: "plus") { creating = true } }
            }
        }
        .sheet(isPresented: $creating) { CreateUserSheet(emailReady: data?.emailReady ?? false) { Task { await load() } } }
    }

    private func load() async { await runner.run { data = try await store.convex.companyUsers() } }
}

private struct CreateUserSheet: View {
    @Environment(SessionStore.self) private var store
    let emailReady: Bool
    var done: () -> Void
    @State private var name = ""
    @State private var email = ""
    @State private var setPassword = false
    @State private var password = ""
    @State private var role: RoleKey = .viewer
    @State private var runner = FormRunner()

    var body: some View {
        SheetForm(title: "Add user", confirm: "Add", canSave: name.nilIfBlank != nil && email.contains("@") && (!setPassword || password.count >= 8), runner: runner, save: save) {
            Section {
                TextField("Name", text: $name).textContentType(.name)
                TextField("Email", text: $email).keyboardType(.emailAddress).textInputAutocapitalization(.never).textContentType(.emailAddress)
                Picker("Role", selection: $role) { ForEach(RoleKey.allCases) { Text($0.label).tag($0) } }
            }
            Section {
                Toggle("Set a temporary password", isOn: $setPassword)
                if setPassword {
                    SecureField("Temporary password", text: $password).textContentType(.newPassword)
                }
            } footer: {
                Text(setPassword
                     ? "They must choose a new password at first sign-in."
                     : emailReady ? "They get an email invite to set their password." : "Email is not set up, so set a temporary password.")
            }
        }
        .onAppear { if !emailReady { setPassword = true } }
    }

    private func save() async -> Bool {
        let ok = await runner.run {
            try await store.convex.createUser(name: name.trimmingCharacters(in: .whitespaces), email: email.trimmingCharacters(in: .whitespaces), password: setPassword ? password : nil, role: role)
        }
        if ok { done() }
        return ok
    }
}

struct UserDetailView: View {
    @Environment(SessionStore.self) private var store
    let userId: ConvexID
    @State private var detail: CompanyUserDetail?
    @State private var roles: [RoleInfo] = []
    @State private var locations: [Location] = []
    @State private var runner = FormRunner()
    @State private var name = ""
    @State private var resetting = false
    @State private var newPassword = ""
    @State private var scope: Set<ConvexID> = []
    @State private var editingScope = false

    var body: some View {
        List {
            ErrorSection(message: runner.error)
            if let notice = runner.notice { Section { Label(notice, systemImage: "checkmark.circle").foregroundStyle(.green) } }
            if let detail {
                let user = detail.user
                Section {
                    TextField("Display name", text: $name)
                        .onSubmit { Task { await act({ try await store.convex.setUserName(user.id, name.nilIfBlank) }, notice: "Name saved.") } }
                    if user.customName, let directory = user.directoryDisplayName {
                        Button("Use directory name (\(directory))") { Task { await act({ try await store.convex.setUserName(user.id, nil) }, notice: "Name reset.") } }
                    }
                    LabeledContent("Email", value: user.email ?? "—")
                    LabeledContent("Status", value: user.accountEnabled ? user.lifecycle.capitalized : "Disabled")
                    if user.isOwner { LabeledContent("Owner", value: "Yes") }
                }

                Section {
                    let manual = user.roles.first { $0.source == "manual" }?.key
                    Picker("Role", selection: Binding(
                        get: { RoleKey(rawValue: manual ?? user.roles.first?.key ?? "") },
                        set: { value in if let value { Task { await act({ try await store.convex.setUserRole(user.id, value) }, notice: "Role saved.") } } }
                    )) {
                        Text("None").tag(RoleKey?.none)
                        ForEach(RoleKey.allCases) { Text($0.label).tag(RoleKey?.some($0)) }
                    }
                    ForEach(user.roles.filter { $0.source != "manual" }, id: \.self) { role in
                        LabeledContent(role.key.capitalized, value: "From \(role.source)")
                    }
                    if let info = roles.first(where: { $0.key == (manual ?? user.roles.first?.key) }) {
                        Text(info.description).font(.caption).foregroundStyle(.secondary)
                    }
                } header: {
                    Text("Role")
                }

                Section {
                    if user.locationScope.isEmpty {
                        Text("Every location").foregroundStyle(.secondary)
                    }
                    ForEach(user.locationScope, id: \.id) { Text($0.path) }
                    Button("Change locations") {
                        scope = Set(user.locationScope.map(\.id))
                        editingScope = true
                    }
                } header: {
                    Text("Works in")
                } footer: {
                    Text("Limit this person to some locations and everything inside them.")
                }

                if user.hasPassword {
                    Section("Password") {
                        if detail.emailReady, user.email != nil {
                            Button(user.invitePending ? "Resend invite" : "Send reset link") {
                                Task {
                                    var message = ""
                                    if await runner.run({ message = try await store.convex.sendResetLink(user.id) }) { runner.notice = message }
                                }
                            }
                        }
                        Button("Set temporary password") { newPassword = ""; resetting = true }
                    }
                }
            }
        }
        .overlay { if detail == nil, runner.error == nil { ProgressView() } }
        .navigationTitle(detail?.user.displayName ?? "User")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            await load()
            roles = (try? await store.convex.roleCatalog()) ?? []
            locations = (try? await store.convex.locations()) ?? []
        }
        .alert("Temporary password", isPresented: $resetting) {
            SecureField("At least 8 characters", text: $newPassword)
            Button("Set") { Task { await act({ try await store.convex.resetUserPassword(userId, newPassword) }, notice: "Temporary password set. They change it at next sign-in.") } }
            Button("Cancel", role: .cancel) {}
        }
        .sheet(isPresented: $editingScope) {
            NavigationStack {
                List(locations) { location in
                    Button {
                        if scope.contains(location.id) { scope.remove(location.id) } else { scope.insert(location.id) }
                    } label: {
                        HStack {
                            Text(location.name).padding(.leading, CGFloat(location.depth) * 14)
                            Spacer()
                            if scope.contains(location.id) { Image(systemName: "checkmark").foregroundStyle(.tint) }
                        }
                    }
                    .tint(.primary)
                }
                .navigationTitle("Locations")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { editingScope = false } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Save", role: .confirm) {
                            editingScope = false
                            Task { await act({ try await store.convex.setUserScope(userId, Array(scope)) }, notice: scope.isEmpty ? "Works in every location." : "Locations saved.") }
                        }
                    }
                }
                .safeAreaInset(edge: .bottom) {
                    Text(scope.isEmpty ? "None selected: every location." : "\(scope.count) selected")
                        .font(.footnote).padding(8).glassEffect(.regular, in: .capsule).padding(.bottom, 8)
                }
                .avoidsDuoKeyboard()
            }
        }
    }

    private func load() async {
        await runner.run { detail = try await store.convex.companyUser(userId) }
        if let user = detail?.user { name = user.displayName }
    }

    private func act(_ action: () async throws -> Void, notice: String) async {
        runner.notice = nil
        if await runner.run(action) {
            runner.notice = notice
            await load()
        }
    }
}

// MARK: - Groups

struct GroupsView: View {
    @Environment(SessionStore.self) private var store
    @State private var mappings: [GroupMapping] = []
    @State private var roles: [RoleInfo] = []
    @State private var runner = FormRunner()
    @State private var adding = false
    @State private var groupId = ""
    @State private var label = ""
    @State private var role: RoleKey = .viewer

    var body: some View {
        List {
            ErrorSection(message: runner.error)
            Section {
                if mappings.isEmpty { Text("No groups mapped").foregroundStyle(.secondary) }
                ForEach(mappings) { mapping in
                    VStack(alignment: .leading, spacing: 2) {
                        LabeledContent(mapping.displayLabel ?? "Group", value: mapping.roleName)
                        Text(mapping.entraGroupObjectId).font(.caption).monospaced().foregroundStyle(.secondary)
                    }
                    .swipeActions {
                        Button("Remove", role: .destructive) { Task { await act { try await store.convex.removeGroupMapping(mapping.id) } } }
                    }
                }
            } footer: {
                Text("Members of a mapped Entra group get that role when they sign in or when access refreshes.")
            }
            Section("Roles") {
                ForEach(roles) { info in
                    DisclosureGroup {
                        Text(info.description).font(.caption)
                        Text(info.permissions.joined(separator: ", ")).font(.caption2).monospaced().foregroundStyle(.secondary)
                    } label: {
                        Text(info.name)
                    }
                }
            }
        }
        .navigationTitle("Entra groups")
        .task { await load() }
        .refreshable { await load() }
        .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Map group", systemImage: "plus") { groupId = ""; label = ""; adding = true } } }
        .sheet(isPresented: $adding) {
            SheetForm(title: "Map group", canSave: groupId.count >= 30, runner: runner, save: {
                let ok = await runner.run { try await store.convex.saveGroupMapping(groupId: groupId.trimmingCharacters(in: .whitespaces), role: role, label: label.nilIfBlank) }
                if ok { await load() }
                return ok
            }) {
                Section {
                    TextField("Group object ID", text: $groupId).textInputAutocapitalization(.never).autocorrectionDisabled().monospaced()
                    TextField("Label (optional)", text: $label)
                    Picker("Role", selection: $role) { ForEach(RoleKey.allCases) { Text($0.label).tag($0) } }
                } footer: {
                    Text("Find the object ID in the Entra admin center under Groups.")
                }
            }
        }
    }

    private func load() async {
        await runner.run {
            mappings = try await store.convex.groupMappings()
            roles = try await store.convex.roleCatalog()
        }
    }

    private func act(_ action: () async throws -> Void) async { if await runner.run(action) { await load() } }
}

// MARK: - Alerts

struct AlertsAdminView: View {
    @Environment(SessionStore.self) private var store
    @State private var data: AlertRules?
    @State private var runner = FormRunner()
    @State private var webhook = ""
    @State private var teamsOn = false
    @State private var reorder = 3
    @State private var reorderCustom = false

    var body: some View {
        Form {
            ErrorSection(message: runner.error)
            if let notice = runner.notice { Section { Text(notice) } }
            if let data {
                ForEach(data.rules) { rule in
                    Section {
                        Toggle(rule.label, isOn: binding(rule, \.enabled))
                        if rule.enabled {
                            Picker("Severity", selection: binding(rule, \.severity)) {
                                Text("Info").tag("info")
                                Text("Urgent").tag("urgent")
                            }
                            Toggle("Email", isOn: binding(rule, \.email))
                            Toggle("Teams", isOn: binding(rule, \.teams))
                            Toggle("Push", isOn: binding(rule, \.push))
                        }
                    } footer: {
                        Text(rule.description)
                    }
                }
                Section {
                    Toggle("Post to Teams", isOn: $teamsOn)
                    SecureField(data.teams?.last4.map { "Webhook URL (…\($0))" } ?? "Webhook URL", text: $webhook)
                        .textInputAutocapitalization(.never)
                    Button("Save Teams") {
                        Task { await act({ try await store.convex.updateTeams(enabled: teamsOn, webhookUrl: webhook) }, notice: "Teams saved.") }
                    }
                } header: {
                    Text("Microsoft Teams")
                } footer: {
                    Text("Leave the URL empty to keep the saved one.")
                }
                Section {
                    Toggle("Custom default", isOn: $reorderCustom)
                    if reorderCustom { Stepper("Reorder at \(reorder)", value: $reorder, in: 0...100_000) }
                    Button("Save reorder point") {
                        Task { await act({ try await store.convex.setDefaultReorderPoint(reorderCustom ? reorder : nil) }, notice: "Reorder point saved.") }
                    }
                } header: {
                    Text("Low stock")
                } footer: {
                    Text("Used by stock items that don't set their own. The built-in default is 3.")
                }
                Section {
                    Button("Check alerts now") { Task { await act({ try await store.convex.evaluateAlerts() }, notice: "Alerts checked.") } }
                }
            }
        }
        .overlay { if data == nil, runner.error == nil { ProgressView() } }
        .navigationTitle("Alerts")
        .task { await load() }
    }

    private func binding<T>(_ rule: AlertRules.Rule, _ path: WritableKeyPath<AlertRules.Rule, T>) -> Binding<T> {
        Binding(
            get: { data?.rules.first { $0.key == rule.key }?[keyPath: path] ?? rule[keyPath: path] },
            set: { value in
                guard var rules = data?.rules, let index = rules.firstIndex(where: { $0.key == rule.key }) else { return }
                rules[index][keyPath: path] = value
                let updated = rules[index]
                data = AlertRules(teams: data?.teams, defaultReorderPoint: data?.defaultReorderPoint, rules: rules)
                Task { await runner.run { try await store.convex.updateAlertRule(updated) } }
            }
        )
    }

    private func load() async {
        await runner.run { data = try await store.convex.alertRules() }
        teamsOn = data?.teams?.enabled ?? false
        reorderCustom = data?.defaultReorderPoint != nil
        reorder = Int(data?.defaultReorderPoint ?? 3)
    }

    private func act(_ action: () async throws -> Void, notice: String) async {
        runner.notice = nil
        if await runner.run(action) { runner.notice = notice; await load() }
    }
}


// MARK: - Audit

struct AuditView: View {
    @Environment(SessionStore.self) private var store
    @State private var events: [AuditEvent] = []
    @State private var runner = FormRunner()

    var body: some View {
        List {
            ErrorSection(message: runner.error)
            ForEach(events) { event in
                VStack(alignment: .leading, spacing: 2) {
                    HStack {
                        Text(event.action).font(.subheadline.weight(.medium)).monospaced()
                        Spacer()
                        Text(event.createdAt.date, format: .dateTime.month().day().hour().minute()).font(.caption).foregroundStyle(.secondary)
                    }
                    Text("\(event.actorName) · \(event.entityTable)").font(.caption).foregroundStyle(.secondary)
                    if !event.detail.isEmpty { Text(event.detail).font(.caption2).monospaced().foregroundStyle(.secondary).lineLimit(3) }
                }
            }
        }
        .navigationTitle("Audit log")
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async { await runner.run { events = try await store.convex.auditLog() } }
}

// MARK: - Branding

struct BrandingView: View {
    @Environment(SessionStore.self) private var store
    @State private var name = ""
    @State private var brandName = ""
    @State private var primary: Color = .black
    @State private var accent: Color = .black
    @State private var logoItem: PhotosPickerItem?
    @State private var runner = FormRunner()

    var body: some View {
        let company = store.access?.company
        Form {
            ErrorSection(message: runner.error)
            if let notice = runner.notice { Section { Text(notice) } }
            Section {
                HStack(spacing: 12) {
                    BrandMark(company: company, theme: BrandTheme(primary: RGB(primary), accent: RGB(accent)), size: 56)
                    VStack(alignment: .leading) {
                        Text(brandName.isEmpty ? "Brand name" : brandName).font(.headline)
                        Text("\(company?.slug ?? "").nidus.sh").font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            Section("Names") {
                TextField("Company name", text: $name)
                TextField("Brand name", text: $brandName)
            }
            Section {
                ColorPicker("Primary", selection: $primary, supportsOpacity: false)
                ColorPicker("Accent", selection: $accent, supportsOpacity: false)
                Button("Save branding") {
                    Task {
                        await act({
                            try await store.convex.updateBranding(name: name, brandName: brandName, primary: RGB(primary).hex, accent: RGB(accent).hex)
                        }, notice: "Branding saved. People who chose their own colors keep them.")
                    }
                }
            } header: {
                Text("Colors")
            } footer: {
                Text("The company default for everyone. Each person can still pick their own under Account → My colors.")
            }
            Section("Logo") {
                PhotosPicker(selection: $logoItem, matching: .images) { Label(company?.logoUrl == nil ? "Upload logo" : "Replace logo", systemImage: "photo") }
                if company?.logoUrl != nil {
                    Button("Remove logo", role: .destructive) { Task { await act({ try await store.convex.removeLogo() }, notice: "Logo removed.") } }
                    Menu("Logo background") {
                        Button("None") { Task { await act({ try await store.convex.setLogoBackground(nil) }, notice: "Saved.") } }
                        Button("White") { Task { await act({ try await store.convex.setLogoBackground("#ffffff") }, notice: "Saved.") } }
                        Button("Primary color") { Task { await act({ try await store.convex.setLogoBackground(RGB(primary).hex) }, notice: "Saved.") } }
                    }
                }
            }
        }
        .navigationTitle("Branding")
        .disabled(runner.busy)
        .onAppear {
            guard name.isEmpty, let company else { return }
            name = company.name
            brandName = company.brandName
            primary = RGB(hex: company.primaryColor)?.color ?? .black
            accent = RGB(hex: company.accentColor)?.color ?? .black
        }
        .onChange(of: logoItem) { _, item in
            guard let item else { return }
            Task {
                await act({
                    guard let data = try await item.loadTransferable(type: Data.self),
                          let png = UIImage(data: data)?.resizedForUpload(maxSide: 512).pngData()
                    else { throw NidusError(message: "That image could not be read.") }
                    try await store.convex.uploadLogo(png, contentType: "image/png")
                }, notice: "Logo saved.")
                logoItem = nil
            }
        }
    }

    private func act(_ action: () async throws -> Void, notice: String) async {
        runner.notice = nil
        if await runner.run(action) {
            runner.notice = notice
            await store.loadAccess()
        }
    }
}

// MARK: - Entra

struct EntraView: View {
    @Environment(SessionStore.self) private var store
    @State private var settings: EntraSettings?
    @State private var tenantId = ""
    @State private var clientId = ""
    @State private var secret = ""
    @State private var runner = FormRunner()

    var body: some View {
        Form {
            ErrorSection(message: runner.error)
            if let notice = runner.notice { Section { Text(notice) } }
            if let problem = settings?.problem { Section { Label(problem, systemImage: "exclamationmark.triangle").foregroundStyle(.orange) } }
            Section {
                TextField("Directory (tenant) ID", text: $tenantId).textInputAutocapitalization(.never).autocorrectionDisabled().monospaced()
                TextField("Application (client) ID", text: $clientId).textInputAutocapitalization(.never).autocorrectionDisabled().monospaced()
                SecureField(settings?.clientSecretLast4.map { "Client secret (…\($0))" } ?? "Client secret", text: $secret)
            } header: {
                Text("App registration")
            } footer: {
                Text(settings?.source == "environment" ? "Set by the server environment; saving here takes over." : "Leave the secret empty to keep the saved one. It is never shown again.")
            }
            if let uris = settings?.redirectUris, !uris.isEmpty {
                Section("Redirect URIs to register") {
                    ForEach(uris, id: \.self) { uri in
                        Text(uri).font(.caption).monospaced().textSelection(.enabled)
                    }
                }
            }
            Section {
                Button("Save") {
                    Task {
                        runner.notice = nil
                        if await runner.run({ try await store.convex.saveEntra(tenantId: tenantId, clientId: clientId, clientSecret: secret.nilIfBlank) }) {
                            secret = ""
                            runner.notice = "Saved."
                            await load()
                        }
                    }
                }
                .disabled(tenantId.nilIfBlank == nil || clientId.nilIfBlank == nil)
            }
        }
        .navigationTitle("Microsoft Entra")
        .task { await load() }
    }

    private func load() async {
        await runner.run { settings = try await store.convex.entraSettings() }
        tenantId = settings?.tenantId ?? tenantId
        clientId = settings?.clientId ?? clientId
    }
}

// MARK: - Integrations

/// Jamf Pro, Kandji or Google Workspace: its fields, write-only secret, save and sync.
private struct DeviceSourceSection: View {
    @Environment(SessionStore.self) private var store
    let source: DeviceSourceSettings.Source
    let reload: () async -> Void
    @State private var enabled = false
    @State private var fields: [String: String] = [:]
    @State private var secret = ""
    @State private var runner = FormRunner()

    var body: some View {
        Section {
            if !source.entitled {
                Text("Comes with the Device management add-on or the Business plan.").foregroundStyle(.secondary)
            } else {
                Toggle(source.label, isOn: $enabled)
                ForEach(source.formFields, id: \.key) { field in
                    TextField(field.placeholder.isEmpty ? field.label : "\(field.label) (\(field.placeholder))", text: binding(field.key))
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }
                SecureField(
                    source.secretConfigured ? source.secretLast4.map { "\(source.secretLabel) (…\($0))" } ?? "\(source.secretLabel) (saved)" : source.secretLabel,
                    text: $secret
                )
                if let problem = source.problem { Text(problem).font(.caption).foregroundStyle(.orange) }
                if let error = runner.error { Text(error).font(.caption).foregroundStyle(.red) }
                if let notice = runner.notice { Text(notice).font(.caption).foregroundStyle(.secondary) }
                HStack {
                    Button("Save") {
                        Task {
                            runner.notice = nil
                            let ok = await runner.run {
                                try await store.convex.saveDeviceSource(
                                    provider: source.provider,
                                    enabled: enabled,
                                    fields: fields.mapValues { $0.trimmingCharacters(in: .whitespacesAndNewlines) },
                                    secret: secret.nilIfBlank
                                )
                            }
                            if ok { secret = ""; runner.notice = "\(source.label) saved."; await reload() }
                        }
                    }
                    Spacer()
                    Button("Sync now") {
                        Task {
                            runner.notice = nil
                            if await runner.run({ try await store.convex.syncDiscovery(source.provider) }) {
                                runner.notice = "\(source.label) sync started."
                            }
                        }
                    }
                    .disabled(!(source.enabled && source.secretConfigured && source.problem == nil))
                }
                .buttonStyle(.borderless)
                .disabled(runner.busy)
            }
        } header: {
            Text(source.label)
        } footer: {
            Text(source.help)
        }
        .onAppear {
            enabled = source.enabled
            fields = Dictionary(uniqueKeysWithValues: source.formFields.map { ($0.key, source.field($0.key)) })
        }
    }

    private func binding(_ key: String) -> Binding<String> {
        Binding(get: { fields[key] ?? "" }, set: { fields[key] = $0 })
    }
}

struct IntegrationsView: View {
    @Environment(SessionStore.self) private var store
    @State private var discovery: DiscoverySettings?
    @State private var deviceSources: [DeviceSourceSettings.Source] = []
    @State private var freshdesk: FreshdeskSettings?
    @State private var runner = FormRunner()

    @State private var intuneOn = false
    @State private var intuneCustom = false
    @State private var intuneDirectory = ""
    @State private var intuneClient = ""
    @State private var intuneSecret = ""

    @State private var dattoOn = false
    @State private var dattoUrl = ""
    @State private var dattoKey = ""
    @State private var dattoSecret = ""

    @State private var fdOn = false
    @State private var fdDomain = ""
    @State private var fdField = ""
    @State private var fdKey = ""
    @State private var fdWebhook = ""

    var body: some View {
        Form {
            ErrorSection(message: runner.error)
            if let notice = runner.notice { Section { Text(notice) } }

            Section {
                Toggle("Intune", isOn: $intuneOn)
                Picker("Credentials", selection: $intuneCustom) {
                    Text("Use Entra sign-in app").tag(false)
                    Text("Separate app").tag(true)
                }
                if intuneCustom {
                    TextField("Directory ID", text: $intuneDirectory).textInputAutocapitalization(.never).monospaced()
                    TextField("Client ID", text: $intuneClient).textInputAutocapitalization(.never).monospaced()
                    SecureField(discovery?.intune.clientSecretLast4.map { "Client secret (…\($0))" } ?? "Client secret", text: $intuneSecret)
                }
                if let problem = discovery?.intune.problem { Text(problem).font(.caption).foregroundStyle(.orange) }
                HStack {
                    Button("Save") {
                        Task { await act("Intune saved.") { try await store.convex.saveIntune(enabled: intuneOn, custom: intuneCustom, directoryId: intuneDirectory.nilIfBlank, clientId: intuneClient.nilIfBlank, clientSecret: intuneSecret.nilIfBlank) } }
                    }
                    Spacer()
                    Button("Sync now") { Task { await act("Intune sync started.") { try await store.convex.syncDiscovery("intune") } } }
                }
                .buttonStyle(.borderless)
            } header: {
                Text("Microsoft Intune")
            } footer: {
                Text("Needs DeviceManagementManagedDevices.Read.All (application).")
            }

            Section {
                Toggle("Datto RMM", isOn: $dattoOn)
                TextField("API URL (https://…-api.centrastage.net)", text: $dattoUrl).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                SecureField(discovery?.datto.apiKeyLast4.map { "API key (…\($0))" } ?? "API key", text: $dattoKey)
                SecureField(discovery?.datto.apiSecretLast4.map { "API secret key (…\($0))" } ?? "API secret key", text: $dattoSecret)
                if let problem = discovery?.datto.problem { Text(problem).font(.caption).foregroundStyle(.orange) }
                HStack {
                    Button("Save") {
                        Task { await act("Datto saved.") { try await store.convex.saveDatto(enabled: dattoOn, apiUrl: dattoUrl, apiKey: dattoKey.nilIfBlank, apiSecret: dattoSecret.nilIfBlank) } }
                    }
                    Spacer()
                    Button("Sync now") { Task { await act("Datto sync started.") { try await store.convex.syncDiscovery("datto") } } }
                }
                .buttonStyle(.borderless)
            } header: {
                Text("Datto RMM")
            } footer: {
                Text("In Datto RMM, Setup → Users: generate API keys for a user with API access, then copy the API URL, key and secret key.")
            }

            ForEach(deviceSources) { source in
                DeviceSourceSection(source: source) { await load() }
            }

            Section {
                Toggle("Freshdesk", isOn: $fdOn)
                TextField("Domain (company.freshdesk.com)", text: $fdDomain).keyboardType(.URL).textInputAutocapitalization(.never)
                TextField("Asset tag field (optional)", text: $fdField).textInputAutocapitalization(.never)
                SecureField(freshdesk?.apiKeyLast4.map { "API key (…\($0))" } ?? "API key", text: $fdKey)
                SecureField(freshdesk?.webhookSecretLast4.map { "Webhook secret (…\($0))" } ?? "Webhook secret", text: $fdWebhook)
                if let problem = freshdesk?.problem { Text(problem).font(.caption).foregroundStyle(.orange) }
                if let sync = freshdesk?.lastSync {
                    LabeledContent("Last sync", value: "\(sync.status) · \(sync.startedAt.date.formatted(date: .abbreviated, time: .shortened))")
                }
                HStack {
                    Button("Save") {
                        Task { await act("Freshdesk saved.") { try await store.convex.saveFreshdesk(enabled: fdOn, domain: fdDomain, assetTagField: fdField.nilIfBlank, apiKey: fdKey.nilIfBlank, webhookSecret: fdWebhook.nilIfBlank) } }
                    }
                    Spacer()
                    Button("Test") {
                        Task {
                            var message = ""
                            if await runner.run({ message = try await store.convex.testFreshdesk() }) { runner.notice = message }
                        }
                    }
                    Spacer()
                    Button("Sync") { Task { await act("Freshdesk sync started.") { try await store.convex.syncFreshdesk() } } }
                }
                .buttonStyle(.borderless)
            } header: {
                Text("Freshdesk")
            } footer: {
                Text("Secrets are never shown again; leave a field empty to keep it.")
            }
        }
        .navigationTitle("Integrations")
        .disabled(runner.busy)
        .task { await load() }
    }

    private func load() async {
        await runner.run {
            discovery = try await store.convex.discoverySettings()
            deviceSources = (try? await store.convex.deviceSourceSettings().settings) ?? []
            freshdesk = try? await store.convex.freshdeskSettings()
        }
        if let intune = discovery?.intune {
            intuneOn = intune.enabled
            intuneCustom = intune.credentialSource == "custom"
            intuneDirectory = intune.directoryId ?? ""
            intuneClient = intune.clientId ?? ""
        }
        if let datto = discovery?.datto {
            dattoOn = datto.enabled
            dattoUrl = datto.apiUrl ?? ""
        }
        if let freshdesk {
            fdOn = freshdesk.enabled
            fdDomain = freshdesk.domain ?? ""
            fdField = freshdesk.assetTagField ?? ""
        }
        intuneSecret = ""; dattoKey = ""; dattoSecret = ""; fdKey = ""; fdWebhook = ""
    }

    private func act(_ notice: String, _ action: () async throws -> Void) async {
        runner.notice = nil
        if await runner.run(action) { runner.notice = notice; await load() }
    }
}

// MARK: - Directory sync

struct DirectoryAdminView: View {
    @Environment(SessionStore.self) private var store
    @State private var status: DirectoryStatus?
    @State private var runner = FormRunner()

    var body: some View {
        Form {
            ErrorSection(message: runner.error)
            if let notice = runner.notice { Section { Text(notice) } }
            if let status {
                if let blocker = status.blocker { Section { Label(blocker, systemImage: "exclamationmark.triangle").foregroundStyle(.orange) } }
                Section("People") {
                    LabeledContent("Total", value: status.counts.total.whole)
                    LabeledContent("Active", value: status.counts.active.whole)
                    LabeledContent("Departed", value: status.counts.departed.whole)
                    LabeledContent("Guests", value: status.counts.guests.whole)
                    LabeledContent("Unlicensed", value: status.counts.unlicensed.whole)
                    Button("Sync now") { Task { await act("Directory sync started.") { try await store.convex.syncDirectory() } } }
                }
                Section {
                    toggle("Sync people from Entra", "syncEnabled", status.settings.syncEnabled)
                    toggle("Include guests", "includeGuests", status.settings.includeGuests)
                    toggle("Sync cost center", "syncCostCenter", status.settings.syncCostCenter)
                    toggle("Allow editing in Nidus", "allowEditing", status.settings.allowEditing)
                    toggle("Hide unlicensed people", "hideUnlicensed", status.settings.hideUnlicensed)
                } header: {
                    Text("Settings")
                } footer: {
                    Text("Sync runs every hour with app-only User.Read.All.")
                }
            }
        }
        .navigationTitle("Directory sync")
        .task { await load() }
        .refreshable { await load() }
    }

    private func toggle(_ title: String, _ key: String, _ value: Bool) -> some View {
        Toggle(title, isOn: Binding(get: { value }, set: { next in
            Task { await act("Saved.") { try await store.convex.updateDirectorySetting(key, next) } }
        }))
    }

    private func load() async { await runner.run { status = try await store.convex.directoryStatus() } }

    private func act(_ notice: String, _ action: () async throws -> Void) async {
        runner.notice = nil
        if await runner.run(action) { runner.notice = notice; await load() }
    }
}

// MARK: - Feature requests

struct FeatureRequestsView: View {
    @Environment(SessionStore.self) private var store
    @State private var data: FeatureRequests?
    @State private var runner = FormRunner()
    @State private var composing = false
    @State private var title = ""
    @State private var details = ""

    var body: some View {
        List {
            ErrorSection(message: runner.error)
            if let notice = runner.notice { Section { Text(notice) } }
            if let data {
                Section("Yours") {
                    if data.ours.isEmpty { Text("Nothing yet").foregroundStyle(.secondary) }
                    ForEach(data.ours) { row($0) }
                }
                Section("Most wanted") { ForEach(data.popular) { row($0) } }
            }
        }
        .navigationTitle("Feature requests")
        .task { await load() }
        .refreshable { await load() }
        .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("New request", systemImage: "plus") { title = ""; details = ""; composing = true } } }
        .sheet(isPresented: $composing) {
            SheetForm(title: "New request", confirm: "Send", canSave: title.count >= 4, runner: runner, save: {
                var message = ""
                let ok = await runner.run { message = try await store.convex.submitFeatureRequest(title: title, description: details.nilIfBlank) }
                if ok { runner.notice = message; await load() }
                return ok
            }) {
                TextField("What would help?", text: $title)
                TextField("Details (optional)", text: $details, axis: .vertical).lineLimit(3...8)
            }
        }
    }

    private func row(_ request: FeatureRequest) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(request.title)
                Text(request.status.replacingOccurrences(of: "_", with: " ").capitalized).font(.caption).foregroundStyle(.secondary)
                if let note = request.operatorNote { Text(note).font(.caption).foregroundStyle(.secondary) }
            }
            Spacer()
            Button {
                Task { if await runner.run({ try await store.convex.vote(request.id, on: !request.votedByUs) }) { await load() } }
            } label: {
                VStack(spacing: 0) {
                    Image(systemName: request.votedByUs ? "arrowtriangle.up.fill" : "arrowtriangle.up")
                    Text(request.voteCount.whole).font(.caption)
                }
            }
            .buttonStyle(.borderless)
        }
    }

    private func load() async { await runner.run { data = try await store.convex.featureRequests() } }
}

// MARK: - Owner recovery

struct OwnerRecoveryView: View {
    @Environment(SessionStore.self) private var store
    @State private var status: OwnerRecoveryStatus?
    @State private var runner = FormRunner()
    @State private var password = ""
    @State private var enrolling: TotpStart?
    @State private var transferTo: OwnerRecoveryStatus.Person?

    var body: some View {
        Form {
            ErrorSection(message: runner.error)
            if let notice = runner.notice { Section { Text(notice) } }
            if let status {
                Section {
                    LabeledContent("Owner", value: status.owner?.displayName ?? "No owner")
                    LabeledContent("Recovery", value: status.recovery.ready ? "Enrolled" : "Not enrolled")
                    if status.canClaim {
                        Button("Become the owner") { Task { await act("You are now the company owner.") { try await store.convex.claimOwnership() } } }
                    }
                } footer: {
                    Text("Owner recovery lets the owner sign in with a separate password and verification app if Microsoft sign-in breaks.")
                }

                if status.isOwner {
                    Section {
                        SecureField(status.recovery.passwordSet ? "New recovery password" : "Recovery password", text: $password)
                            .textContentType(.newPassword)
                        Button(status.recovery.passwordSet ? "Update password" : "Save password") {
                            Task {
                                await act(status.recovery.passwordSet ? "Password updated." : "Password saved.") {
                                    try await store.ownerRecoveryPost("password", ["password": password])
                                }
                                password = ""
                            }
                        }
                        .disabled(password.count < 12)
                        if status.recovery.passwordSet, !status.recovery.totpEnrolled {
                            Button("Set up verification app") { Task { await runner.run { enrolling = try await store.convex.beginOwnerTotp() } } }
                        }
                    } header: {
                        Text("Recovery sign-in")
                    } footer: {
                        Text(status.recovery.email.map { "Recovery email: \($0)." } ?? "")
                    }

                    if !status.transferCandidates.isEmpty {
                        Section("Transfer ownership") {
                            ForEach(status.transferCandidates) { person in
                                Button { transferTo = person } label: { PersonRow(name: person.displayName, detail: person.email) }.tint(.primary)
                            }
                        }
                    }

                    if status.recovery.passwordSet || status.recovery.totpEnrolled {
                        Section {
                            Button("Disable owner recovery", role: .destructive) { Task { await act("Owner recovery disabled.") { try await store.convex.disableOwnerRecovery() } } }
                        }
                    }
                }
            }
        }
        .navigationTitle("Owner recovery")
        .task { await load() }
        .sheet(item: Binding(get: { enrolling.map(Box.init) }, set: { if $0 == nil { enrolling = nil } })) { box in
            TotpEnrollSheet(start: box.start, confirm: { code in
                try await store.ownerRecoveryPost("confirm-totp", ["code": code])
                return CodeResult(status: "ok", retryAt: nil, recoveryCodes: [])
            }) { _ in
                enrolling = nil
                runner.notice = "Verification app enrolled."
                Task { await load() }
            }
        }
        .confirmationDialog("Make \(transferTo?.displayName ?? "") the owner?", isPresented: Binding(get: { transferTo != nil }, set: { if !$0 { transferTo = nil } }), titleVisibility: .visible) {
            Button("Transfer", role: .destructive) {
                guard let person = transferTo else { return }
                Task { await act("Ownership transferred to \(person.displayName).") { try await store.convex.transferOwnership(person.id) } }
            }
        }
    }

    private struct Box: Identifiable { let start: TotpStart; var id: String { start.secret } }

    private func load() async { await runner.run { status = try await store.convex.ownerRecovery() } }

    private func act(_ notice: String, _ action: () async throws -> Void) async {
        runner.notice = nil
        if await runner.run(action) { runner.notice = notice; await load() }
    }
}
