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

    /// A form shown in a sheet: on a Mac, grouped sections at a size that fits them.
    /// iPhone and iPad sheets size themselves, so nothing changes there.
    func sheetFormOnMac(width: CGFloat = 640, height: CGFloat = 620) -> some View {
        #if os(macOS)
        formStyle(.grouped)
            .frame(minWidth: width, idealWidth: width, minHeight: 420, idealHeight: height)
        #else
        self
        #endif
    }

    /// A list picker shown in its own sheet: on a Mac, a size to work in and a Cancel button
    /// (there is no swipe-down to close a sheet there).
    func pickerSheetOnMac(cancel: @escaping () -> Void) -> some View {
        #if os(macOS)
        frame(minWidth: 520, idealWidth: 560, minHeight: 420, idealHeight: 520)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel", action: cancel) } }
        #else
        self
        #endif
    }

    #if os(macOS)
    /// iPhone Duo keyboard avoidance; nothing to do on a Mac.
    func avoidsDuoKeyboard() -> some View { self }
    #endif
}
