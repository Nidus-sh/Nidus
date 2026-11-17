import SwiftUI

// Modifiers that only mean something on iPhone and iPad, so views shared with the Mac app can use them.
extension View {
    func inlineTitleOnPhone() -> some View {
        #if os(iOS)
        navigationBarTitleDisplayMode(.inline)
        #else
        self
        #endif
    }

    func capitalizesCharacters() -> some View {
        #if os(iOS)
        textInputAutocapitalization(.characters)
        #else
        self
        #endif
    }

    func numberPadOnPhone() -> some View {
        #if os(iOS)
        keyboardType(.numberPad)
        #else
        self
        #endif
    }

    func alwaysSearchable(text: Binding<String>, prompt: String) -> some View {
        #if os(iOS)
        searchable(text: text, placement: .navigationBarDrawer(displayMode: .always), prompt: Text(prompt))
        #else
        searchable(text: text, prompt: Text(prompt))
        #endif
    }

    #if os(macOS)
    /// iPhone Duo keyboard avoidance; nothing to do on a Mac.
    func avoidsDuoKeyboard() -> some View { self }
    #endif
}
