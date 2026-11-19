import SwiftUI

/// A section of the wide layout's sidebar. Mirrors the web app's navigation:
/// the four main areas, then every module the person can open.
enum SidebarItem: String, Hashable, CaseIterable, Identifiable {
    case home, search, inbox
    case assets, inventory, people, receipts
    case counts, discovery, support
    case projects, mileage, time
    case locations, categories, invoices, inventoryActivity
    case reports, exports, imports
    case admin

    var id: Self { self }

    init(tab: AppTab) {
        switch tab {
        case .home: self = .home
        case .assets: self = .assets
        case .inventory: self = .inventory
        case .people: self = .people
        case .search: self = .search
        }
    }

    /// The tab this section is on a phone, if it has one.
    var tab: AppTab? {
        switch self {
        case .home: .home
        case .assets: .assets
        case .inventory: .inventory
        case .people: .people
        case .search: .search
        default: nil
        }
    }

    /// How a phone reaches a section that has no tab (pushed from Home).
    var route: Route? {
        switch self {
        case .inbox: .inbox
        case .receipts: .screen(.receipts)
        case .counts: .counts
        case .discovery: .discovery(.new)
        case .support: .screen(.support)
        case .projects: .screen(.projects)
        case .mileage: .screen(.mileage)
        case .time: .screen(.time)
        case .locations: .locations
        case .categories: .screen(.categories)
        case .invoices: .screen(.invoices)
        case .inventoryActivity: .screen(.inventoryActivity)
        case .reports: .screen(.reports)
        case .exports: .screen(.exports)
        case .imports: .screen(.imports)
        case .admin: .screen(.admin)
        case .home, .search, .assets, .inventory, .people: nil
        }
    }

    var title: String {
        switch self {
        case .home: "Home"
        case .search: "Search"
        case .inbox: "Inbox"
        case .assets: "Assets"
        case .inventory: "Inventory"
        case .people: "People"
        case .receipts: "Receipts"
        case .counts: "Count stock"
        case .discovery: "Discovery"
        case .support: "Support tickets"
        case .projects: "Projects"
        case .mileage: "Mileage"
        case .time: "Time"
        case .locations: "Locations"
        case .categories: "Categories"
        case .invoices: "Invoices"
        case .inventoryActivity: "Counts and discrepancies"
        case .reports: "Reports"
        case .exports: "Exports"
        case .imports: "Import CSV"
        case .admin: "Admin"
        }
    }

    var systemImage: String {
        switch self {
        case .home: "house"
        case .search: "magnifyingglass"
        case .inbox: "tray"
        case .assets: "laptopcomputer"
        case .inventory: "shippingbox"
        case .people: "person.2"
        case .receipts: "signature"
        case .counts: "number.square"
        case .discovery: "antenna.radiowaves.left.and.right"
        case .support: "lifepreserver"
        case .projects: "folder"
        case .mileage: "car"
        case .time: "clock"
        case .locations: "mappin.and.ellipse"
        case .categories: "square.grid.2x2"
        case .invoices: "doc.text"
        case .inventoryActivity: "checklist"
        case .reports: "chart.bar.doc.horizontal"
        case .exports: "square.and.arrow.down.on.square"
        case .imports: "square.and.arrow.up.on.square"
        case .admin: "gearshape.2"
        }
    }

    /// List sections show their list and the chosen record side by side.
    var isList: Bool {
        switch self {
        case .home, .counts, .time, .reports, .exports, .imports: false
        default: true
        }
    }

    /// Whether this person can open it, matching Home's module list.
    func isVisible(_ store: SessionStore) -> Bool {
        let can = store.can
        switch self {
        case .home, .search: return true
        case .inbox: return can("notifications.read")
        case .assets: return can("assets.read")
        case .inventory: return can("inventory.read")
        case .people: return can("people.read")
        case .receipts: return store.has("receipts") && (can("people.read") || can("acknowledgments.respond"))
        case .counts: return can("inventory.write") || can("assets.write")
        case .discovery: return can("discovery.read")
        case .support: return can("support.read")
        case .projects: return store.has("projects") && can("projects.read")
        case .mileage: return store.has("mileage")
        case .time: return store.has("timeLog")
        case .locations, .categories, .inventoryActivity: return can("assets.read") || can("inventory.read")
        case .invoices: return store.has("invoices") && (can("assets.read") || can("inventory.read"))
        case .reports: return can("reports.read")
        case .exports: return store.has("exports") && (can("assets.read") || can("inventory.read") || can("support.read"))
        case .imports: return store.has("imports") && (can("assets.write") || can("inventory.write"))
        case .admin: return can("admin.access")
        }
    }

    @ViewBuilder var root: some View {
        switch self {
        case .home: HomeView()
        case .search: SearchView()
        case .inbox: InboxView()
        case .assets: AssetListView()
        case .inventory: StockListView()
        case .people: PeopleListView()
        case .receipts: ReceiptListView()
        case .counts: CountSessionView()
        case .discovery: DiscoveryView(bucket: .new)
        case .support: SupportView()
        case .projects: ProjectListView()
        case .mileage: MileageListView()
        case .time: TimeListView()
        case .locations: LocationListView()
        case .categories: CategoryListView()
        case .invoices: InvoiceListView()
        case .inventoryActivity: InventoryActivityView()
        case .reports: ReportsView()
        case .exports: ExportsView()
        case .imports: ImportView()
        case .admin: AdminView()
        }
    }

    static let groups: [(title: String?, items: [SidebarItem])] = [
        (nil, [.home, .search, .inbox]),
        ("Records", [.assets, .inventory, .people, .receipts]),
        ("Work", [.counts, .discovery, .support]),
        ("Projects and field", [.projects, .mileage, .time]),
        ("Catalog", [.locations, .categories, .invoices, .inventoryActivity]),
        ("Data", [.reports, .exports, .imports]),
        (nil, [.admin]),
    ]
}

/// The wide layout (iPad, iPhone Duo unfolded, Mac): a sidebar with every
/// section beside it. List sections use three columns (sidebar, list, the
/// chosen record), like Mail; the rest use two. The system collapses columns
/// when space runs short (portrait, Split View).
struct WideShell: View {
    @Environment(Router.self) private var router
    @State private var twoColumns: NavigationSplitViewVisibility = .all
    @State private var threeColumns: NavigationSplitViewVisibility = .all

    var body: some View {
        @Bindable var router = router
        let item = router.item
        Group {
            if item.isList {
                NavigationSplitView(columnVisibility: $threeColumns) {
                    sidebar
                } content: {
                    NavigationStack {
                        item.root.routes()
                    }
                    .environment(\.routeSelection, RouteSelection(current: router.selection) { router.select($0) })
                    .environment(\.sidebarShowsScan, sidebarShown(threeColumns, columns: 3))
                    .navigationSplitViewColumnWidth(min: 320, ideal: 380, max: 460)
                    .id(item)
                } detail: {
                    NavigationStack(path: $router.widePath) {
                        Group {
                            if let selection = router.selection {
                                selection.destination.id(selection)
                            } else {
                                ContentUnavailableView(
                                    "Nothing selected",
                                    systemImage: item.systemImage,
                                    description: Text("Choose from \(item.title.lowercased()) to see it here.")
                                )
                            }
                        }
                        .routes()
                    }
                    .environment(\.sidebarShowsScan, sidebarShown(threeColumns, columns: 3))
                }
            } else {
                NavigationSplitView(columnVisibility: $twoColumns) {
                    sidebar
                } detail: {
                    NavigationStack(path: $router.widePath) {
                        item.root.routes()
                    }
                    .environment(\.sidebarShowsScan, sidebarShown(twoColumns, columns: 2))
                    // Fresh state for each section, like switching tabs.
                    .id(item)
                }
            }
        }
        .background { KeyboardShortcuts() }
    }

    /// Whether the sidebar, and so its Scan button, is on screen. In three
    /// columns `.doubleColumn` means the list and record without the sidebar.
    private func sidebarShown(_ visibility: NavigationSplitViewVisibility, columns: Int) -> Bool {
        switch visibility {
        case .detailOnly: false
        case .doubleColumn: columns == 2
        default: true
        }
    }

    private var sidebar: some View {
        Sidebar().navigationSplitViewColumnWidth(min: 230, ideal: 260, max: 320)
    }
}

private struct Sidebar: View {
    @Environment(SessionStore.self) private var store
    @Environment(Router.self) private var router
    @State private var showingAccount = false

    var body: some View {
        List(selection: Binding(get: { router.item }, set: { if let item = $0 { router.go(item) } })) {
            ForEach(Array(SidebarItem.groups.enumerated()), id: \.offset) { _, group in
                let items = group.items.filter { $0.isVisible(store) }
                if !items.isEmpty {
                    Section {
                        ForEach(items) { item in
                            NavigationLink(value: item) {
                                Label(item.title, systemImage: item.systemImage)
                            }
                            .badge(item == .inbox ? router.unread : 0)
                        }
                    } header: {
                        if let title = group.title { Text(title) }
                    }
                }
            }
            // The narrow sidebar toolbar has no room for a DEV badge beside
            // the account, scan and sidebar buttons, so it ends the list.
            if !store.backend.isProduction {
                Section {
                    Label("Development backend", systemImage: "hammer")
                        .font(.caption.bold())
                        .foregroundStyle(.orange)
                        .listRowBackground(Color.clear)
                        .selectionDisabled()
                }
            }
        }
        .listStyle(.sidebar)
        .navigationTitle(store.access?.company?.brandName ?? "Nidus")
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button { showingAccount = true } label: {
                    BrandMark(company: store.access?.company, theme: store.theme, size: 28)
                }
                .accessibilityLabel("Account")
            }
            ToolbarItem(placement: .topBarTrailing) { ScanToolbarButton() }
        }
        // Rows scrolled under the floating toolbar buttons fade out instead
        // of showing between them.
        .scrollEdgeEffectStyle(.soft, for: .top)
        .sheet(isPresented: $showingAccount) { AccountView() }
        // Module switches can change while the app is open.
        .task { await store.loadModules() }
    }
}

/// Hardware keyboard shortcuts for the main sections (iPad keyboard, Mac).
private struct KeyboardShortcuts: View {
    @Environment(SessionStore.self) private var store
    @Environment(Router.self) private var router

    var body: some View {
        let shortcuts: [(SidebarItem, KeyEquivalent)] = [(.home, "1"), (.assets, "2"), (.inventory, "3"), (.people, "4"), (.inbox, "5")]
        ZStack {
            ForEach(shortcuts, id: \.0) { item, key in
                if item.isVisible(store) {
                    Button(item.title) { router.go(item) }
                        .keyboardShortcut(key, modifiers: .command)
                }
            }
            Button("Search") { router.go(.search) }
                .keyboardShortcut("f", modifiers: .command)
            Button("Scan") { router.scan() }
                .keyboardShortcut("s", modifiers: [.command, .shift])
        }
        // Invisible and zero-sized, so they can't be tapped; the shortcuts still work.
        .frame(width: 0, height: 0)
        .opacity(0)
        .accessibilityHidden(true)
    }
}

/// Lets a row in a side-by-side list show its record beside the list.
struct RouteSelection {
    var current: Route?
    var select: (Route) -> Void
}

extension EnvironmentValues {
    @Entry var routeSelection: RouteSelection? = nil
}

/// A link to a record. Pushes it, like `NavigationLink(value:)`, except in a
/// side-by-side list, where it shows the record beside the list and stays
/// highlighted while it is shown.
struct RouteLink<Label: View>: View {
    let route: Route
    let label: Label
    @Environment(\.routeSelection) private var selection

    init(_ route: Route, @ViewBuilder label: () -> Label) {
        self.route = route
        self.label = label()
    }

    var body: some View {
        if let selection {
            Button { selection.select(route) } label: {
                HStack {
                    label
                    Spacer(minLength: 8)
                    Image(systemName: "chevron.right")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(.tertiary)
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .listRowBackground(selection.current == route ? Color.accentColor.opacity(0.18) : nil)
        } else {
            NavigationLink(value: route) { label }
        }
    }
}

extension RouteLink where Label == Text {
    init(_ title: String, value route: Route) {
        self.init(route) { Text(title) }
    }
}
