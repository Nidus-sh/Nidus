import StoreKit
import SwiftUI
#if os(macOS)
import AppKit
#endif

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

    /// The App Store's subscription sheet on iPhone and iPad; on a Mac, the App Store's subscriptions page.
    func manageSubscriptionsOnPhone(isPresented: Binding<Bool>) -> some View {
        #if os(iOS)
        manageSubscriptionsSheet(isPresented: isPresented)
        #else
        onChange(of: isPresented.wrappedValue) { _, shown in
            guard shown else { return }
            isPresented.wrappedValue = false
            NSWorkspace.shared.open(URL(string: "macappstore://apps.apple.com/account/subscriptions")!)
        }
        #endif
    }

    #if os(macOS)
    /// iPhone Duo keyboard avoidance; nothing to do on a Mac.
    func avoidsDuoKeyboard() -> some View { self }
    #endif
}
