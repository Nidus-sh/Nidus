import SwiftUI

/// Signed-in landing screen. For now it shows what Convex returned for this
/// session, which proves auth and the connection end to end.
struct HomeView: View {
    @Environment(SessionStore.self) private var store
    @State private var signingOut = false

    var body: some View {
        NavigationStack {
            List {
                if let error = store.accessError {
                    Section {
                        Label(error, systemImage: "exclamationmark.triangle.fill")
                            .foregroundStyle(.orange)
                        Button("Try again") { Task { await store.loadAccess() } }
                    }
                }

                if let access = store.access {
                    Section("You") {
                        LabeledContent("Name", value: access.user?.displayName ?? "—")
                        LabeledContent("Email", value: access.user?.email ?? "—")
                        LabeledContent("Access", value: statusText(access.status))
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
                        LabeledContent("Permissions", value: "\(access.permissions.count)")
                    }
                }

                Section {
                    LabeledContent("Backend", value: store.backend.label)
                    LabeledContent("Convex", value: store.backend.deployment)
                } footer: {
                    if !store.backend.isProduction {
                        Text("Development data. Nothing here is production.")
                    }
                }

                Section {
                    Button("Sign out", role: .destructive) { signOut() }
                        .disabled(signingOut)
                }
            }
            .navigationTitle(store.access?.company?.brandName ?? "Nidus")
            .refreshable { await store.loadAccess() }
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Menu {
                        if let user = store.access?.user {
                            Section(user.email ?? user.displayName) {
                                Button("Sign out", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) {
                                    signOut()
                                }
                            }
                        } else {
                            Button("Sign out", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) {
                                signOut()
                            }
                        }
                    } label: {
                        Label("Account", systemImage: "person.crop.circle")
                    }
                    .disabled(signingOut)
                }
                if !store.backend.isProduction {
                    ToolbarItem(placement: .topBarTrailing) {
                        Text("DEV")
                            .font(.caption.bold())
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .background(.orange, in: .capsule)
                            .foregroundStyle(.white)
                    }
                }
            }
        }
    }

    private func signOut() {
        guard !signingOut else { return }
        signingOut = true
        Task {
            await store.signOut()
            signingOut = false
        }
    }

    private func statusText(_ status: MyAccess.Status) -> String {
        switch status {
        case .allowed: "Allowed"
        case .pending: "Checking your company role"
        case .denied: "No access"
        case .passwordChangeRequired: "Password change required"
        case .signedOut: "Signed out"
        }
    }
}
