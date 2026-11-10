import SwiftUI

/// Shown when `getMyAccess` says `password_change_required` (an operator-issued
/// temporary password). Same endpoint as the web: `/api/auth/company/change-password`.
struct ChangePasswordView: View {
    @Environment(SessionStore.self) private var store
    @State private var current = ""
    @State private var new = ""
    @State private var confirm = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    SecureField("Temporary password", text: $current)
                        .textContentType(.password)
                    SecureField("New password", text: $new)
                        .textContentType(.newPassword)
                    SecureField("Confirm new password", text: $confirm)
                        .textContentType(.newPassword)
                } footer: {
                    Text("Your administrator set a temporary password. Choose a new one to continue.")
                }
                if let error {
                    Section {
                        Label(error, systemImage: "exclamationmark.triangle.fill").foregroundStyle(.red)
                    }
                }
                Section {
                    Button {
                        Task { await submit() }
                    } label: {
                        ProgressLabel("Change password", busy: busy)
                    }
                    .disabled(current.isEmpty || new.isEmpty || new != confirm)
                    Button("Sign out", role: .destructive) { Task { await store.signOut() } }
                }
            }
            .disabled(busy)
            .navigationTitle("Choose a new password")
            .navigationBarTitleDisplayMode(.inline)
            .avoidsDuoKeyboard()
        }
    }

    private func submit() async {
        busy = true
        error = nil
        defer { busy = false }
        do {
            try await store.changePassword(current: current, new: new)
        } catch {
            self.error = error.localizedDescription
        }
    }
}
