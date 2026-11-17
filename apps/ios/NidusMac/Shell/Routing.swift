import SwiftUI

/// The root page of a sidebar section.
struct SectionRoot: View {
    let section: MacSection

    var body: some View {
        content
            .navigationTitle(section.label)
    }

    @ViewBuilder private var content: some View {
        switch section {
        default:
            ContentUnavailableView(section.label, systemImage: section.systemImage, description: Text("Coming soon."))
        }
    }
}

/// A pushed record or sub-page.
struct RouteView: View {
    let route: MacRoute

    var body: some View {
        switch route {
        case let .section(section):
            SectionRoot(section: section)
        default:
            ContentUnavailableView("Not available", systemImage: "questionmark")
        }
    }
}

struct MacBillingBanner: View {
    var body: some View { EmptyView() }
}

struct QuickFind: View {
    var body: some View { EmptyView() }
}

struct MacSettingsView: View {
    var body: some View { Text("Settings") }
}
