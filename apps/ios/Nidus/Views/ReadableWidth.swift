import SwiftUI

/// Lists, forms and scroll views stretch edge to edge, which reads badly in a
/// wide window (iPad, iPhone Duo unfolded, Mac). This centers their content
/// in a column no wider than `maxWidth`, using the view's own width so it
/// follows window resizing, split view, the sidebar and folding. Narrow
/// windows (every iPhone) keep the system margins unchanged.
private struct ReadableWidth: ViewModifier {
    var maxWidth: CGFloat
    @State private var width: CGFloat = 0

    func body(content: Content) -> some View {
        content
            .contentMargins(.horizontal, margin, for: .scrollContent)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    }

    /// nil keeps the system's own margins, which is what narrow windows get.
    private var margin: CGFloat? {
        let side = (width - maxWidth) / 2
        return side > 20 ? side : nil
    }
}

extension View {
    /// Keeps scrolling content to a readable column in wide windows.
    func readableWidth(_ maxWidth: CGFloat = 760) -> some View {
        modifier(ReadableWidth(maxWidth: maxWidth))
    }
}
