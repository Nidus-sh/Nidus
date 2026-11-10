import SwiftUI
import UIKit

/// iPhone Duo (unfolded) doesn't add the keyboard to the app's safe area, so
/// forms can't scroll their lower fields above it and bottom bars sit under it.
/// This measures how much of the view the keyboard still covers and adds that
/// as bottom safe-area padding. On other iPhones the system already clears the
/// keyboard, so the overlap is zero and nothing changes.
private struct DuoKeyboardAvoidance: ViewModifier {
    @State private var keyboardTop: CGFloat?
    @State private var viewBottom: CGFloat = 0

    func body(content: Content) -> some View {
        content
            .safeAreaPadding(.bottom, overlap)
            .scrollDismissesKeyboard(.interactively)
            // safeAreaPadding doesn't change the frame, so this stays put as the
            // padding changes (no feedback loop).
            .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).maxY } action: { viewBottom = $0 }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillChangeFrameNotification)) { note in
                keyboardTop = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect)?.minY
            }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
                keyboardTop = nil
            }
            .animation(.snappy, value: overlap)
    }

    private var overlap: CGFloat {
        guard let keyboardTop, viewBottom > 0 else { return 0 }
        return max(0, viewBottom - keyboardTop)
    }
}

extension View {
    /// Keeps fields and bottom bars above the keyboard on iPhone Duo.
    func avoidsDuoKeyboard() -> some View { modifier(DuoKeyboardAvoidance()) }
}
