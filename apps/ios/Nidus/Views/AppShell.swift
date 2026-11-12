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
    case discoveryDevice(DiscoveryCandidate)
    case category(ConvexID)
    case invoice(ConvexID)
    case user(ConvexID)
    case project(ConvexID)
    case trip(ConvexID)
    case screen(Screen)
}

/// Screens without an id. Every push inside a tab goes through `Route`, so the
/// tab's path is the whole stack: mixing value links with view-destination
/// `NavigationLink { … }` makes back and later links misbehave.
nonisolated enum Screen: Hashable {
    case support, categories, invoices, inventoryActivity
    case reports, exports, imports
    case admin, users, groups, directoryAdmin, ownerRecovery
    case branding, alerts, audit, entra, integrations, featureRequests
    case projects, mileage, time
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

    /// Follows a server link (the web path a notification or task carries).
    /// Returns false when the app has no screen for it.
    @discardableResult
    func follow(_ target: LinkTarget) -> Bool {
        switch target {
        case let .route(route): open(route)
        case .home: home = []; tab = .home
        case .assets: showAssets(status: nil)
        case .inventory: inventory = []; tab = .inventory
        case .people: people = []; tab = .people
        case .external: return false
        }
        return true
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
/// with search as its own tab role. In a wide window (iPad, iPhone Duo
/// unfolded, Mac) the tabs can become a sidebar; the style follows the
/// window's width, so it changes as the window is resized or the Duo folds.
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
        .tabViewStyle(.sidebarAdaptable)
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
    /// Also keeps each screen's fields above the keyboard on iPhone Duo; that
    /// has to be on the screen itself, not the tab view around it.
    /// Every screen is also kept to a readable width in wide windows.
    func routes() -> some View {
        readableWidth()
            .avoidsDuoKeyboard()
            .navigationDestination(for: Route.self) { route in
                route.destination.readableWidth().avoidsDuoKeyboard()
            }
    }
}

extension Route {
    @ViewBuilder var destination: some View {
            switch self {
            case let .asset(id): AssetDetailView(assetId: id)
            case let .stock(id): StockDetailView(stockItemId: id)
            case let .location(id): LocationDetailView(locationId: id)
            case let .account(userId, name, personId): PersonDetailView(subject: .account(userId), name: name, personId: personId)
            case let .directoryPerson(personId, name): PersonDetailView(subject: .directory(personId), name: name, personId: personId)
            case .inbox: InboxView()
            case .locations: LocationListView()
            case .counts: CountSessionView()
            case let .discovery(bucket): DiscoveryView(bucket: bucket)
            case let .discoveryDevice(device): DiscoveryDeviceView(device: device)
            case let .category(id): CategoryDetailView(categoryId: id)
            case let .invoice(id): InvoiceDetailView(invoiceId: id)
            case let .user(id): UserDetailView(userId: id)
            case let .project(id): ProjectDetailView(projectId: id)
            case let .trip(id): TripDetailView(tripId: id)
            case let .screen(screen): screen.view
            }
    }
}

extension Screen {
    @ViewBuilder var view: some View {
        switch self {
        case .support: SupportView()
        case .categories: CategoryListView()
        case .invoices: InvoiceListView()
        case .inventoryActivity: InventoryActivityView()
        case .reports: ReportsView()
        case .exports: ExportsView()
        case .imports: ImportView()
        case .admin: AdminView()
        case .users: UsersView()
        case .groups: GroupsView()
        case .directoryAdmin: DirectoryAdminView()
        case .ownerRecovery: OwnerRecoveryView()
        case .branding: BrandingView()
        case .alerts: AlertsAdminView()
        case .audit: AuditView()
        case .entra: EntraView()
        case .integrations: IntegrationsView()
        case .featureRequests: FeatureRequestsView()
        case .projects: ProjectListView()
        case .mileage: MileageListView()
        case .time: TimeListView()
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

/// Where a web path such as `/assets/<id>` or `/admin/integrations` opens in the app.
nonisolated enum LinkTarget: Equatable {
    case route(Route)
    case home, assets, inventory, people
    case external(URL)

    init?(href: String?) {
        guard let href = href?.trimmingCharacters(in: .whitespaces), !href.isEmpty else { return nil }
        if let url = URL(string: href), let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" {
            self = .external(url)
            return
        }
        let path = href.split(separator: "?").first.map(String.init) ?? href
        let query = URLComponents(string: href)?.queryItems ?? []
        let parts = path.split(separator: "/").map(String.init)
        guard let first = parts.first else { self = .home; return }
        let id = parts.count > 1 ? parts[1] : nil
        switch (first, id) {
        case ("dashboard", _): self = .home
        case ("asset", let id?), ("assets", let id?) where id != "new": self = .route(.asset(id))
        case ("assets", _), ("asset", _): self = .assets
        case ("inventory", let id?): self = .route(.stock(id))
        case ("inventory", nil): self = .inventory
        case ("locations", let id?): self = .route(.location(id))
        case ("locations", nil): self = .route(.locations)
        case ("categories", let id?): self = .route(.category(id))
        case ("categories", nil): self = .route(.screen(.categories))
        case ("invoices", let id?): self = .route(.invoice(id))
        case ("invoices", nil): self = .route(.screen(.invoices))
        case ("people", "directory"):
            if parts.count > 2 { self = .route(.directoryPerson(personId: parts[2], name: "Person")) } else { self = .people }
        case ("people", let id?): self = .route(.account(userId: id, name: "Person"))
        case ("people", nil): self = .people
        case ("discovery", _):
            let bucket = query.first { $0.name == "bucket" }?.value.flatMap(DiscoveryBucket.init(rawValue:)) ?? .new
            self = .route(.discovery(bucket))
        case ("support", _): self = .route(.screen(.support))
        case ("reports", _): self = .route(.screen(.reports))
        case ("exports", _): self = .route(.screen(.exports))
        case ("import", _): self = .route(.screen(.imports))
        case ("inbox", _): self = .route(.inbox)
        case ("projects", let id?): self = .route(.project(id))
        case ("projects", nil): self = .route(.screen(.projects))
        case ("mileage", let id?) where id != "statement": self = .route(.trip(id))
        case ("mileage", _), ("approvals", _): self = .route(.screen(.mileage))
        case ("time", _): self = .route(.screen(.time))
        case ("admin", nil): self = .route(.screen(.admin))
        case ("admin", "users"):
            if parts.count > 2 { self = .route(.user(parts[2])) } else { self = .route(.screen(.users)) }
        case ("admin", let page?):
            let screens: [String: Screen] = [
                "integrations": .integrations, "owner-recovery": .ownerRecovery, "groups": .groups,
                "branding": .branding, "alerts": .alerts, "audit": .audit, "entra": .entra,
                "feature-requests": .featureRequests,
            ]
            self = .route(.screen(screens[page] ?? .admin))
        default: return nil
        }
    }
}
