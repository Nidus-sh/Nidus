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
    case receipt(ConvexID)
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

/// Navigation state for both layouts. Compact windows (iPhone, iPhone Duo
/// folded) use the tabs and their per-tab paths. Wide windows (iPad, Duo
/// unfolded, Mac) use the sidebar: `item`, then for list sections the
/// `selection` shown beside the list, with `widePath` pushed on top.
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
    var unread = 0
    let recents = Recents()

    // Wide layout.
    private(set) var isWide = false
    private(set) var item: SidebarItem = .home
    /// The record shown beside a list section's list.
    var selection: Route?
    /// Screens pushed in the wide layout's detail stack.
    var widePath: [Route] = []

    func scan() { scanning = true }

    /// Opens a sidebar section at its start.
    func go(_ item: SidebarItem) {
        self.item = item
        selection = nil
        widePath = []
    }

    /// Shows `route` beside the list (wide list sections).
    func select(_ route: Route) {
        selection = route
        widePath = []
    }

    /// Opens the Assets list, filtered to `status` (nil for all).
    func showAssets(status: AssetStatus?) {
        assetStatus = status
        if isWide { go(.assets); return }
        assets = []
        tab = .assets
    }

    /// Opens the Inventory list, showing only low stock.
    func showLowStock() {
        lowStockOnly = true
        if isWide { go(.inventory); return }
        inventory = []
        tab = .inventory
    }

    /// Follows a server link (the web path a notification or task carries).
    /// Returns false when the app has no screen for it.
    @discardableResult
    func follow(_ target: LinkTarget) -> Bool {
        switch target {
        case let .route(route): open(route)
        case .home: show(.home)
        case .assets: showAssets(status: nil)
        case .inventory: show(.inventory)
        case .people: show(.people)
        case .external: return false
        }
        return true
    }

    /// Opens a tab (or its sidebar section) at its start.
    func show(_ tab: AppTab) {
        if isWide { go(SidebarItem(tab: tab)); return }
        switch tab {
        case .home: home = []
        case .assets: assets = []
        case .inventory: inventory = []
        case .people: people = []
        case .search: search = []
        }
        self.tab = tab
    }

    func open(_ route: Route) {
        if isWide {
            // Beside a list, a record replaces the one shown; elsewhere it is pushed.
            if item.isList { select(route) } else { widePath.append(route) }
            return
        }
        switch tab {
        case .home: home.append(route)
        case .assets: assets.append(route)
        case .inventory: inventory.append(route)
        case .people: people.append(route)
        case .search: search.append(route)
        }
    }

    /// Carries what is open across a switch between tabs and sidebar
    /// (rotating a large iPhone, folding the Duo, resizing a window).
    func setWide(_ wide: Bool) {
        guard wide != isWide else { return }
        isWide = wide
        if wide {
            let path: [Route]
            switch tab {
            case .home: path = home
            case .assets: path = assets
            case .inventory: path = inventory
            case .people: path = people
            case .search: path = search
            }
            item = SidebarItem(tab: tab)
            // A list section shows the first record beside the list.
            if item.isList, let first = path.first {
                selection = first
                widePath = Array(path.dropFirst())
            } else {
                selection = nil
                widePath = path
            }
        } else {
            var path = (selection.map { [$0] } ?? []) + widePath
            if let tab = item.tab {
                self.tab = tab
            } else {
                // A sidebar-only section opens from Home on a phone.
                tab = .home
                if let root = item.route { path.insert(root, at: 0) }
            }
            switch tab {
            case .home: home = path
            case .assets: assets = path
            case .inventory: inventory = path
            case .people: people = path
            case .search: search = path
            }
            selection = nil
            widePath = []
        }
    }
}

/// The signed-in app. Picks tabs or sidebar from the window's width, and
/// owns what both share: the router, the scanner and the unread count.
struct AppShell: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.openURL) private var openURL
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var router = Router()
    /// The trip form opened for a GPS trip that just ended (#96).
    @State private var reviewingTrip = false
    private var tracker: TripTracker { .shared }

    var body: some View {
        @Bindable var router = router
        let wide = sizeClass == .regular
        // The demo banner sits above the app, not over it, so the top bar's buttons stay reachable.
        VStack(spacing: 0) {
            if store.isDemo { DemoBanner() } else { BillingBanner() }
            if tracker.isRunning { ActiveTripBanner(tracker: tracker) { router.open(.screen(.mileage)) } }
            Group {
                if wide { WideShell() } else { MainTabView() }
            }
        }
        .environment(router)
        .environment(\.wideShell, wide)
        .onChange(of: wide, initial: true) { _, wide in router.setWide(wide) }
        .fullScreenCover(isPresented: $router.scanning) {
            ScanView { route in
                router.scanning = false
                router.open(route)
            }
        }
        .task(id: "\(router.tab)-\(router.item)") { await refreshUnread() }
        .onChange(of: PushTaps.shared.pending, initial: true) { _, tap in
            if let tap { Task { await openPush(tap) } }
        }
        .onChange(of: store.access?.user?.id, initial: true) { _, userId in
            router.recents.use(backend: store.backend, userId: userId)
        }
        // GPS trips: the tracker names places from this company's locations.
        .task(id: store.access?.user?.id) {
            tracker.loadPlaces = { [store] in (try? await store.convex.tripPlaces()) ?? [] }
        }
        .onChange(of: "\(store.has("mileage"))-\(store.modules?.distanceUnit ?? "")", initial: true) { _, _ in
            tracker.mileageAvailable = store.has("mileage")
            tracker.defaultUnit = store.modules?.unitShort ?? "mi"
        }
        // A trip ended (here, on the Lock Screen, or before the app was stopped): open it to save.
        .onChange(of: tracker.phase == .stopped, initial: true) { _, stopped in
            if stopped, !tracker.formOpen, store.has("mileage") { reviewingTrip = true }
        }
        .sheet(isPresented: $reviewingTrip) {
            TripFormView(projectId: tracker.projectId) {}
        }
    }

    /// Opens a tapped push alert like a tap in the inbox, and marks it read. One without a link opens the inbox.
    private func openPush(_ tap: PushTap) async {
        PushTaps.shared.pending = nil
        switch LinkTarget(href: tap.href) {
        case let .external(url)?: openURL(url)
        case let target?: router.follow(target)
        case nil: router.open(.inbox)
        }
        // Test notifications (Profile → Notifications) have no inbox row.
        if let id = tap.notificationId, !id.hasPrefix("test-") {
            try? await store.convex.markRead(id)
            await refreshUnread()
        }
    }

    private func refreshUnread() async {
        guard store.can("notifications.read"),
              let count = try? await store.convex.unreadCount()
        else { return }
        router.unread = Int(count.count)
    }
}

/// Shows a GPS trip in progress above every screen, with its controls (#96).
private struct ActiveTripBanner: View {
    let tracker: TripTracker
    var open: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Button(action: open) {
                HStack(spacing: 10) {
                    Image(systemName: tracker.isPaused ? "pause.circle.fill" : "car.fill")
                        .foregroundStyle(tracker.isPaused ? Color.orange : Color.accentColor)
                        .accessibilityHidden(true)
                    TimelineView(.periodic(from: .now, by: 1)) { context in
                        VStack(alignment: .leading, spacing: 1) {
                            Text(TripFormat.distance(tracker.distance(in: tracker.unit), tracker.unit))
                                .font(.subheadline.monospacedDigit().weight(.semibold))
                            Text(tracker.isPaused ? "Paused" : tracker.phase == .starting ? "Finding your location…" : TripFormat.time(tracker.elapsed(at: context.date)))
                                .font(.caption.monospacedDigit())
                                .foregroundStyle(.secondary)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("GPS trip in progress. Open Mileage.")
            Group {
                if tracker.isPaused {
                    Button("Resume", systemImage: "play.fill") { tracker.resume() }
                } else {
                    Button("Pause", systemImage: "pause.fill") { tracker.pause() }
                }
                Button("Add stop", systemImage: "mappin.and.ellipse") { Task { await tracker.addStop() } }
                    .disabled(!tracker.canAddStop)
                Button("End trip", systemImage: "flag.checkered") { tracker.stop() }
                    .tint(.red)
            }
            .labelStyle(.iconOnly)
            .buttonStyle(.bordered)
            .buttonBorderShape(.circle)
            .controlSize(.small)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(.bar, ignoresSafeAreaEdges: .top)
        .overlay(alignment: .bottom) { Divider() }
    }
}

/// Says this is the shared public demo, with a way out (like the web's demo banner).
private struct DemoBanner: View {
    @Environment(SessionStore.self) private var store
    @State private var exiting = false

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "play.rectangle.fill")
                .foregroundStyle(.tint)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text("Nidus demo").font(.subheadline.weight(.semibold))
                Text("Shared, and resets every night.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            .lineLimit(1)
            .frame(maxWidth: .infinity, alignment: .leading)
            Button {
                exiting = true
                Task { await store.exitDemo() }
            } label: {
                if exiting { ProgressView() } else { Label("Exit demo", systemImage: "rectangle.portrait.and.arrow.right") }
            }
            .buttonStyle(.borderedProminent)
            .buttonBorderShape(.capsule)
            .controlSize(.small)
            .disabled(exiting)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(.bar, ignoresSafeAreaEdges: .top)
        .overlay(alignment: .bottom) { Divider() }
    }
}

extension EnvironmentValues {
    /// True in the sidebar layout (iPad, iPhone Duo unfolded, Mac).
    @Entry var wideShell = false
    /// The wide layout's sidebar is open and has its own Scan button, so a
    /// screen beside it leaves Scan out of its toolbar (one Scan, not two).
    @Entry var sidebarShowsScan = false
}

/// The compact layout: the system tab bar (Liquid Glass on iOS 26 and later)
/// with search as its own tab role.
struct MainTabView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Router.self) private var router

    var body: some View {
        @Bindable var router = router
        TabView(selection: $router.tab) {
            Tab("Home", systemImage: "house", value: AppTab.home) {
                NavigationStack(path: $router.home) {
                    HomeView().routes()
                }
            }
            .badge(router.unread)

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
            case let .receipt(id): ReceiptDetailView(receiptId: id)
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

/// A screen's Scan button. Left out while the sidebar is open beside the
/// screen, since the sidebar has one.
struct ScanToolbarItem: ToolbarContent {
    @Environment(\.sidebarShowsScan) private var sidebarShowsScan

    var body: some ToolbarContent {
        if !sidebarShowsScan {
            ToolbarItem(placement: .topBarTrailing) { ScanToolbarButton() }
        }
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
        case ("receipts", let id?): self = .route(.receipt(id))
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
