import SwiftUI

/// Lists, forms and scroll views stretch edge to edge, which reads badly in a
/// wide window (iPad, iPhone Duo unfolded, Mac). This keeps their content to
/// a column no wider than `maxWidth`, using the view's own width so it
/// follows window resizing, split view, the sidebar and folding. Screens
/// align the column with their large title (`.leading`), like Home and the
/// lists beside the sidebar; sign-in centers it. Narrow windows (every
/// iPhone) keep the system margins unchanged.
///
/// In a two-column split view the sidebar floats over the detail column, so
/// the scroll view starts under the sidebar and the sidebar arrives only as
/// a leading safe-area inset. Content margins are measured from the scroll
/// view's edge and the larger of the margin and the safe area wins, so each
/// side's margin adds its own inset. Without that, the leading margin vanished
/// under the sidebar and content sat flush against it (Reports, Exports,
/// Import CSV, Count stock).
private struct ReadableWidth: ViewModifier {
    var maxWidth: CGFloat
    var alignment: HorizontalAlignment
    @State private var layout = Layout()

    /// The system's own side margin in a wide window; the large title uses it.
    private let systemMargin: CGFloat = 20

    nonisolated struct Layout: Equatable, Sendable {
        var width: CGFloat = 0
        var leading: CGFloat = 0
        var trailing: CGFloat = 0
    }

    func body(content: Content) -> some View {
        content
            .contentMargins(.leading, margins?.leading, for: .scrollContent)
            .contentMargins(.trailing, margins?.trailing, for: .scrollContent)
            .onGeometryChange(for: Layout.self) { proxy in
                Layout(width: proxy.size.width, leading: proxy.safeAreaInsets.leading, trailing: proxy.safeAreaInsets.trailing)
            } action: { layout = $0 }
    }

    /// nil keeps the system's own margins, which is what narrow windows get.
    private var margins: (leading: CGFloat, trailing: CGFloat)? {
        let spare = layout.width - maxWidth
        guard spare > systemMargin * 2 else { return nil }
        let leading = alignment == .center ? spare / 2 : systemMargin
        return (leading + layout.leading, spare - leading + layout.trailing)
    }
}

extension View {
    /// Keeps scrolling content to a readable column in wide windows.
    func readableWidth(_ maxWidth: CGFloat = 900, alignment: HorizontalAlignment = .leading) -> some View {
        modifier(ReadableWidth(maxWidth: maxWidth, alignment: alignment))
    }
}
