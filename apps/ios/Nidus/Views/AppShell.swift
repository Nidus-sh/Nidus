import SwiftUI

/// A record the app can open from anywhere (lists, search, scan, people).
nonisolated enum Route: Hashable {
    case asset(ConvexID)
    case stock(ConvexID)
    case location(ConvexID)
    case account(userId: ConvexID, name: String, personId: ConvexID? = nil)
    case directoryPerson(personId: ConvexID, name: String)
    case inbox
    case locations
    case counts
    case discovery(DiscoveryBucket)
}

enum AppTab: Hashable {
    case home, assets, inventory, people, search
}

/// Per-tab navigation paths, so a scan can open its result in the tab you are on.
@Observable
final class Router {
    var tab: AppTab = .home
    /// The tab to return to when the search bar's close button is tapped.
    var lastTab: AppTab = .home
    var home: [Route] = []
    var assets: [Route] = []
    var inventory: [Route] = []
    var people: [Route] = []
    var search: [Route] = []
    var scanning = false
    /// The search tab's query.
    var searchText = ""
    /// Filters other screens can set when they send someone to a tab.
    var assetStatus: AssetStatus?
    var lowStockOnly = false
    let recents = Recents()

    func scan() { scanning = true }

    /// Opens the Assets tab at its list, filtered to `status` (nil for all).
    func showAssets(status: AssetStatus?) {
        assetStatus = status
        assets = []
        tab = .assets
    }

    /// Opens the Inventory tab at its list, showing only low stock.
    func showLowStock() {
        lowStockOnly = true
        inventory = []
        tab = .inventory
    }

    func open(_ route: Route) {
        switch tab {
        case .home: home.append(route)
        case .assets: assets.append(route)
        case .inventory: inventory.append(route)
        case .people: people.append(route)
        case .search: search.append(route)
        }
    }
}

/// The signed-in app: the system tab bar (Liquid Glass on iOS 26 and later)
/// with search as its own tab role.
struct MainTabView: View {
    @Environment(SessionStore.self) private var store
    @State private var router = Router()
    @State private var unread = 0

    var body: some View {
        @Bindable var router = router
        TabView(selection: $router.tab) {
            Tab("Home", systemImage: "house", value: AppTab.home) {
                NavigationStack(path: $router.home) {
                    HomeView().routes()
                }
            }
            .badge(unread)

            if store.can("assets.read") {
                Tab("Assets", systemImage: "laptopcomputer", value: AppTab.assets) {
                    NavigationStack(path: $router.assets) {
                        AssetListView().routes()
                    }
                }
            }

            if store.can("inventory.read") {
                Tab("Inventory", systemImage: "shippingbox", value: AppTab.inventory) {
                    NavigationStack(path: $router.inventory) {
                        StockListView().routes()
                    }
                }
            }

            if store.can("people.read") {
                Tab("People", systemImage: "person.2", value: AppTab.people) {
                    NavigationStack(path: $router.people) {
                        PeopleListView().routes()
                    }
                }
            }

            // `.prominent` gives Search the separate circle a `.search` tab only
            // gets with a system search field, which this tab replaces.
            Tab("Search", systemImage: "magnifyingglass", value: AppTab.search, role: .prominent) {
                // The Search tab draws its own bottom search bar (field, Scan, close)
                // instead of `.searchable`: the system tab-bar field can't hold a
                // button beside it. A `.searchable` here would also leak to other tabs.
                NavigationStack(path: $router.search) {
                    SearchView().routes()
                }
            }
        }
        .onChange(of: router.tab) { old, new in
            if new == .search, old != .search { router.lastTab = old }
        }
        .environment(router)
        .fullScreenCover(isPresented: $router.scanning) {
            ScanView { route in
                router.scanning = false
                router.open(route)
            }
        }
        .task(id: router.tab) { await refreshUnread() }
        .onChange(of: store.access?.user?.id, initial: true) { _, userId in
            router.recents.use(backend: store.backend, userId: userId)
        }
    }

    private func refreshUnread() async {
        guard store.can("notifications.read"),
              let count = try? await store.convex.unreadCount()
        else { return }
        unread = Int(count.count)
    }
}

extension View {
    /// Destinations every tab's stack can push.
    func routes() -> some View {
        navigationDestination(for: Route.self) { route in
            switch route {
            case let .asset(id): AssetDetailView(assetId: id)
            case let .stock(id): StockDetailView(stockItemId: id)
            case let .location(id): LocationDetailView(locationId: id)
            case let .account(userId, name, personId): PersonDetailView(subject: .account(userId), name: name, personId: personId)
            case let .directoryPerson(personId, name): PersonDetailView(subject: .directory(personId), name: name, personId: personId)
            case .inbox: InboxView()
            case .locations: LocationListView()
            case .counts: CountSessionView()
            case let .discovery(bucket): DiscoveryView(bucket: bucket)
            }
        }
    }
}

/// Toolbar button that opens the camera scanner.
struct ScanToolbarButton: View {
    @Environment(Router.self) private var router

    var body: some View {
        Button("Scan", systemImage: "barcode.viewfinder") { router.scan() }
    }
}

extension SessionStore {
    func can(_ permission: String) -> Bool {
        access?.permissions.contains(permission) ?? false
    }
}

// MARK: - Shared pieces

/// Loading, failure and content for a screen that fetches one value.
enum Loadable<Value> {
    case loading
    case failed(String)
    case loaded(Value)

    var value: Value? {
        if case let .loaded(value) = self { value } else { nil }
    }
}

struct LoadableView<Value, Content: View>: View {
    let state: Loadable<Value>
    var retry: () async -> Void
    @ViewBuilder var content: (Value) -> Content

    var body: some View {
        switch state {
        case .loading:
            ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        case let .failed(message):
            ContentUnavailableView {
                Label("Couldn't load", systemImage: "exclamationmark.triangle")
            } description: {
                Text(message)
            } actions: {
                Button("Try again") { Task { await retry() } }
                    .buttonStyle(.glass)
            }
        case let .loaded(value):
            content(value)
        }
    }
}

struct StatusBadge: View {
    let status: AssetStatus

    var body: some View {
        Text(status.label)
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .foregroundStyle(color)
            .background(color.opacity(0.15), in: .capsule)
    }

    private var color: Color {
        switch status {
        case .inStock: .green
        case .assigned: .blue
        case .inRepair: .orange
        case .retired: .gray
        case .lost: .red
        case .pending: .purple
        }
    }
}

struct ErrorSection: View {
    let message: String?

    var body: some View {
        if let message {
            Section {
                Label(message, systemImage: "exclamationmark.triangle.fill")
                    .foregroundStyle(.red)
            }
        }
    }
}

extension Double {
    /// Convex timestamps are milliseconds since 1970.
    var date: Date { Date(timeIntervalSince1970: self / 1000) }
    var millisDate: Date { date }
    var whole: String { Int(self).formatted() }
}

extension Date {
    var millis: Double { (timeIntervalSince1970 * 1000).rounded() }
}

extension String {
    var nilIfBlank: String? {
        let trimmed = trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }
}

/// Audit action keys such as `custody.assigned` read as "Assigned".
func readableAction(_ action: String) -> String {
    let last = action.split(separator: ".").last.map(String.init) ?? action
    let words = last.replacingOccurrences(of: "_", with: " ")
    return words.prefix(1).uppercased() + words.dropFirst()
}
