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
        case .dashboard: DashboardView()
        case .inbox: InboxView()
        case .scan: ScanView()
        case .assets: AssetsView()
        case .inventory: InventoryView()
        case .invoices: InvoicesView()
        case .locations: LocationsView()
        case .categories: CategoriesView()
        case .people: PeopleView()
        case .receipts: ReceiptsView()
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
        case let .section(section): SectionRoot(section: section)
        case let .asset(id): AssetDetailPage(id: id)
        case let .stock(id): StockDetailPage(id: id)
        case let .location(id): LocationDetailPage(id: id)
        case let .category(id): CategoryDetailPage(id: id)
        case let .invoice(id): InvoiceDetailPage(id: id)
        case let .account(userId, personId): AccountPersonPage(userId: userId, personId: personId)
        case let .directoryPerson(id): DirectoryPersonPage(personId: id)
        case let .receipt(id): ReceiptDetailPage(id: id)
        case .inventoryActivity: InventoryActivityView()
        default:
            ContentUnavailableView("Not available", systemImage: "questionmark")
        }
    }
}

struct MacSettingsView: View {
    var body: some View { Text("Settings") }
}
