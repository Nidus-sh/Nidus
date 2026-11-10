import SwiftUI

/// The person's own primary and accent colors (`profile:setMyAppearance`).
/// Starts from what they see now. While the draft differs from what is saved
/// the whole app repaints live; leaving without saving drops the preview.
struct MyColorsView: View {
    @Environment(SessionStore.self) private var store
    @State private var primary: Color = .black
    @State private var accent: Color = .black
    @State private var busy = false
    @State private var message: String?
    @State private var loaded = false

    var body: some View {
        let company = store.access?.company
        let draft = BrandTheme(primary: RGB(primary), accent: RGB(accent))
        let saved = BrandTheme(access: store.access)
        let companyTheme = BrandTheme(
            primary: RGB(hex: company?.primaryColor) ?? BrandTheme.nidus.primary,
            accent: RGB(hex: company?.accentColor) ?? BrandTheme.nidus.accent
        )
        let dirty = draft.primary.hex != saved.primary.hex || draft.accent.hex != saved.accent.hex
        let hasOverride = store.access?.appearance != nil

        Form {
            Section {
                ColorPreview(theme: draft, company: company, name: store.access?.user?.displayName ?? "")
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
            }

            Section {
                ColorPicker("Primary color", selection: $primary, supportsOpacity: false)
                SwatchRow(hexes: [companyTheme.primary.hex] + BrandTheme.primaryPresets.filter { $0 != companyTheme.primary.hex },
                          selected: draft.primary.hex) { primary = RGB(hex: $0)!.color }
            } header: {
                Text("Primary")
            } footer: {
                Text("Buttons, links, and the selected tab. The first swatch is your company's.")
            }

            Section {
                ColorPicker("Accent color", selection: $accent, supportsOpacity: false)
                SwatchRow(hexes: [companyTheme.accent.hex] + BrandTheme.accentPresets.filter { $0 != companyTheme.accent.hex },
                          selected: draft.accent.hex) { accent = RGB(hex: $0)!.color }
            } header: {
                Text("Accent")
            } footer: {
                Text("Highlights, counts, and unread markers.")
            }

            if let message {
                Section { Text(message).font(.subheadline) }
            }

            Section {
                Button("Save colors") { Task { await save(draft) } }
                    .disabled(!dirty || busy)
                if dirty {
                    Button("Discard changes") { reset(to: saved) }
                }
                Button("Use company colors", role: .destructive) {
                    Task { await resetToCompany(companyTheme) }
                }
                .disabled(busy || (!hasOverride && draft == companyTheme))
            } footer: {
                Text("Only you see these colors, on every device you sign in to. They do not change \(company?.brandName ?? "your company")'s branding.")
            }
        }
        .navigationTitle("My colors")
        .navigationBarTitleDisplayMode(.inline)
        .disabled(busy)
        .onAppear {
            guard !loaded else { return }
            loaded = true
            reset(to: saved)
        }
        .onChange(of: draft) { _, value in
            store.previewTheme = (value.primary.hex == saved.primary.hex && value.accent.hex == saved.accent.hex) ? nil : value
        }
        .onDisappear { store.previewTheme = nil }
    }

    private func reset(to theme: BrandTheme) {
        primary = theme.primary.color
        accent = theme.accent.color
    }

    private func save(_ draft: BrandTheme) async {
        busy = true
        defer { busy = false }
        do {
            try await store.setAppearance(primary: draft.primary, accent: draft.accent)
            reset(to: BrandTheme(access: store.access))
            message = "Your colors are saved."
        } catch {
            message = error.localizedDescription
        }
    }

    private func resetToCompany(_ company: BrandTheme) async {
        busy = true
        defer { busy = false }
        do {
            try await store.setAppearance(primary: nil, accent: nil)
            reset(to: company)
            message = "You're using your company's colors."
        } catch {
            message = error.localizedDescription
        }
    }
}

private struct SwatchRow: View {
    let hexes: [String]
    let selected: String
    let pick: (String) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 10) {
                ForEach(hexes, id: \.self) { hex in
                    Button { pick(hex) } label: {
                        Circle()
                            .fill(RGB(hex: hex)!.color)
                            .frame(width: 32, height: 32)
                            .overlay {
                                if hex == selected {
                                    Image(systemName: "checkmark")
                                        .font(.caption.bold())
                                        .foregroundStyle(RGB(hex: hex)!.foreground.color)
                                }
                            }
                            .overlay { Circle().strokeBorder(.primary.opacity(0.15)) }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(hex)
                }
            }
            .padding(.vertical, 4)
        }
    }
}

private struct ColorPreview: View {
    let theme: BrandTheme
    let company: MyAccess.Company?
    let name: String

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) {
                BrandMark(company: company, theme: theme, size: 36)
                VStack(alignment: .leading) {
                    Text(company?.brandName ?? "Nidus").font(.headline)
                    Text(name).font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                Text("3")
                    .font(.caption.bold())
                    .padding(.horizontal, 8).padding(.vertical, 3)
                    .background(theme.highlight, in: .capsule)
                    .foregroundStyle(theme.accent.foreground.color)
            }
            HStack {
                Button("Primary button") {}
                    .buttonStyle(.glassProminent)
                    .tint(theme.tint)
                Button("Link") {}
                    .tint(theme.tint)
                Spacer()
                Image(systemName: "laptopcomputer").foregroundStyle(theme.highlight)
            }
            .allowsHitTesting(false)
        }
        .padding()
        .glassEffect(.regular, in: .rect(cornerRadius: 20))
    }
}
