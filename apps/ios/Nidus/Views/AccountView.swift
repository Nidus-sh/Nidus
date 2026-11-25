import SwiftUI

/// Who you are, which company and backend, display name, plan & billing, notifications, and sign out.
struct AccountView: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var displayName = ""
    @State private var savingName = false
    @State private var message: String?
    @State private var signingOut = false
    @AppStorage(TripTracker.useCompanyLocationsKey) private var tripsUseCompanyLocations = true

    var body: some View {
        NavigationStack {
            Form {
                if let access = store.access {
                    Section {
                        TextField("Display name", text: $displayName)
                            .textContentType(.name)
                            .onSubmit { Task { await saveName() } }
                        LabeledContent("Email", value: access.user?.email ?? "—")
                    } header: {
                        Text("You")
                    } footer: {
                        if let message { Text(message) }
                    }
                    Section {
                        NavigationLink {
                            MyColorsView()
                        } label: {
                            LabeledContent {
                                HStack(spacing: 4) {
                                    Circle().fill(store.theme.primary.color).frame(width: 18, height: 18)
                                    Circle().fill(store.theme.accent.color).frame(width: 18, height: 18)
                                }
                            } label: {
                                Label("My colors", systemImage: "paintpalette")
                                Text(access.appearance == nil ? "Following company colors" : "Your own colors")
                            }
                        }
                    }
                    // Owners and admins (#100). The demo has nothing to buy.
                    if store.can("admin.access"), !store.isDemo {
                        Section {
                            NavigationLink { PlanBillingView() } label: { Label("Plan & billing", systemImage: "creditcard") }
                        }
                    }
                    Section {
                        NavigationLink { NotificationSettingsView() } label: { Label("Notifications", systemImage: "bell.badge") }
                        NavigationLink { SecurityView() } label: { Label("Security", systemImage: "lock.shield") }
                    }
                    if store.has("mileage") {
                        Section {
                            Toggle(isOn: $tripsUseCompanyLocations) {
                                Label("Use company locations", systemImage: "building.2")
                            }
                        } header: {
                            Text("GPS trips")
                        } footer: {
                            Text(tripsUseCompanyLocations
                                ? "When a GPS trip starts, stops or ends within about 200 feet of a company location, the trip uses that location and its address. Elsewhere it uses the address where you are."
                                : "GPS trips always use the exact address where you start, stop and end.")
                        }
                    }
                    if let company = access.company {
                        Section("Company") {
                            LabeledContent("Name", value: company.brandName)
                            LabeledContent("Address", value: "\(company.slug).nidus.sh")
                        }
                    }
                    Section("Roles") {
                        if access.roles.isEmpty {
                            Text("No roles yet").foregroundStyle(.secondary)
                        }
                        ForEach(access.roles, id: \.key) { role in
                            Text(role.name ?? role.key)
                        }
                    }
                }

                Section {
                    Link(destination: URL(string: "https://nidus.sh/doc")!) {
                        Label("Help & docs", systemImage: "questionmark.circle")
                    }
                } footer: {
                    Text("How to use Nidus, on nidus.sh.")
                }

                Section {
                    // Which backend is only worth showing off production (Debug builds that picked dev).
                    if !store.backend.isProduction {
                        LabeledContent("Backend", value: store.backend.label)
                        LabeledContent("Convex", value: store.backend.deployment)
                    }
                    LabeledContent("Version", value: Bundle.main.versionString)
                } footer: {
                    if !store.backend.isProduction {
                        Text("Development data. Nothing here is production.")
                    }
                }

                Section {
                    Button(store.isDemo ? "Exit demo" : "Sign out", role: .destructive) {
                        signingOut = true
                        Task {
                            if store.isDemo { await store.exitDemo() } else { await store.signOut() }
                            signingOut = false
                        }
                    }
                    .disabled(signingOut)
                }
            }
            .navigationTitle("Account")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    if displayName != (store.access?.user?.displayName ?? "") {
                        Button("Save", role: .confirm) { Task { await saveName() } }
                            .disabled(savingName)
                    } else {
                        Button("Done", role: .close) { dismiss() }
                    }
                }
            }
            .onAppear { displayName = store.access?.user?.displayName ?? "" }
            .avoidsDuoKeyboard()
        }
    }

    private func saveName() async {
        savingName = true
        defer { savingName = false }
        do {
            try await store.convex.updateDisplayName(displayName.nilIfBlank)
            await store.loadAccess()
            displayName = store.access?.user?.displayName ?? displayName
            message = "Saved."
        } catch {
            message = error.localizedDescription
        }
    }
}

extension Bundle {
    var versionString: String {
        let version = infoDictionary?["CFBundleShortVersionString"] as? String ?? "?"
        let build = infoDictionary?["CFBundleVersion"] as? String ?? "?"
        return "\(version) (\(build))"
    }
}
