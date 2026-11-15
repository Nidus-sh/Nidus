import SwiftUI

// MARK: - Locations

struct LocationListView: View {
    @Environment(SessionStore.self) private var store
    @State private var state: Loadable<[Location]> = .loading
    @State private var creating = false

    private var canEdit: Bool { store.can("assets.write") || store.can("inventory.write") }

    var body: some View {
        LoadableView(state: state, retry: load) { locations in
            let shown = locations
            List(shown) { location in
                RouteLink(Route.location(location.id)) {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(location.name)
                            Text(location.kindName).font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if let code = location.code {
                            Text(code).font(.caption).monospaced().foregroundStyle(.secondary)
                        }
                    }
                    .padding(.leading, CGFloat(location.depth) * 16)
                }
            }
            .overlay {
                if shown.isEmpty { ContentUnavailableView("No locations", systemImage: "mappin.slash") }
            }
        }
        .navigationTitle("Locations")
        .task { await load() }
        .refreshable { await load() }
        .toolbar {
            if canEdit {
                ToolbarItem(placement: .topBarTrailing) { Button("New location", systemImage: "plus") { creating = true } }
            }
        }
        .sheet(isPresented: $creating) { LocationFormSheet(existing: nil) { Task { await load() } } }
    }

    private func load() async {
        do {
            state = .loaded(try await store.convex.locations())
        } catch {
            if state.value == nil { state = .failed(error.localizedDescription) }
        }
    }
}

struct LocationDetailView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Router.self) private var router
    @Environment(\.dismiss) private var dismiss
    let locationId: ConvexID
    @State private var state: Loadable<[Location]> = .loading
    @State private var editing = false
    @State private var addingChild = false
    @State private var showingLabel = false
    @State private var confirmArchive = false
    @State private var runner = FormRunner()
    @State private var contents: LocationContents?
    @State private var addingAssets = false
    @State private var addingStock = false

    var body: some View {
        LoadableView(state: state, retry: load) { all in
            if let location = all.first(where: { $0.id == locationId }) {
                let children = all.filter { $0.parentId == location.id }
                let parent = all.first { $0.id == location.parentId }
                List {
                    ErrorSection(message: runner.error)
                    if let notice = runner.notice {
                        Section { Label(notice, systemImage: "checkmark.circle").foregroundStyle(.green) }
                    }
                    Section {
                        LabeledContent("Kind", value: location.kindName)
                        if let code = location.code {
                            LabeledContent("Code") { Text(code).monospaced().textSelection(.enabled) }
                            LabeledContent("Label", value: "LOC:\(code)")
                        }
                        if let address = location.address?.nilIfBlank {
                            LabeledContent("Address") {
                                Text(address).textSelection(.enabled)
                            }
                            if let url = Self.mapsURL(address) {
                                Link(destination: url) { Label("Open in Maps", systemImage: "map") }
                            }
                        }
                        LabeledContent("Path", value: location.path)
                        if let parent {
                            RouteLink(Route.location(parent.id)) {
                                LabeledContent("Inside", value: parent.name)
                            }
                        }
                    }
                    if !location.extraFields.isEmpty {
                        Section("Custom fields") {
                            ForEach(location.extraFields, id: \.label) { LabeledContent($0.label, value: $0.value) }
                        }
                    }
                    if !children.isEmpty {
                        Section("Inside this location") {
                            ForEach(children) { child in
                                RouteLink(Route.location(child.id)) {
                                    LabeledContent(child.name, value: child.kindName)
                                }
                            }
                        }
                    }
                    if let contents {
                        LocationContentsSections(locationId: location.id, contents: contents)
                    }
                }
                .refreshable { await load() }
                .navigationTitle(location.name)
                .toolbar {
                    if store.can("assets.write") || store.can("inventory.write") {
                        ToolbarItem(placement: .topBarTrailing) {
                            Menu("More", systemImage: "ellipsis") {
                                if store.can("assets.write") {
                                    Button("Add assets here", systemImage: "shippingbox") { addingAssets = true }
                                }
                                if store.can("inventory.write") {
                                    Button("Add stock here", systemImage: "tray.and.arrow.down") { addingStock = true }
                                }
                                Divider()
                                Button("Edit", systemImage: "pencil") { editing = true }
                                Button("Add a location inside", systemImage: "plus") { addingChild = true }
                                if location.code != nil {
                                    Button("Label", systemImage: "qrcode") { showingLabel = true }
                                }
                                Divider()
                                Button("Archive", systemImage: "archivebox", role: .destructive) { confirmArchive = true }
                            }
                        }
                    }
                }
                .sheet(isPresented: $editing) { LocationFormSheet(existing: location) { Task { await load() } } }
                .sheet(isPresented: $showingLabel) { LabelSheet(code: "LOC:\(location.code ?? "")", title: location.name, subtitle: location.kindName) }
                .sheet(isPresented: $addingChild) { LocationFormSheet(existing: nil, parentId: location.id) { Task { await load() } } }
                .sheet(isPresented: $addingAssets) {
                    AddAssetsToLocationSheet(
                        location: location,
                        hereIds: Set((contents?.assets ?? []).filter { $0.locationId == location.id }.map(\.id))
                    ) { moved in
                        runner.notice = moved == 1 ? "Moved 1 asset here." : "Moved \(moved) assets here."
                        Task { await load() }
                    }
                }
                .sheet(isPresented: $addingStock) { AddStockToLocationSheet(location: location) { Task { await load() } } }
                .confirmationDialog("Archive \(location.name)?", isPresented: $confirmArchive, titleVisibility: .visible) {
                    Button("Archive", role: .destructive) {
                        Task { if await runner.run({ try await store.convex.archiveLocation(location.id) }) { dismiss() } }
                    }
                } message: {
                    Text("Move assets and stock out first. Archived locations leave pickers and lists.")
                }
            } else {
                ContentUnavailableView("Location not found", systemImage: "mappin.slash")
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
    }

    private static func mapsURL(_ address: String) -> URL? {
        var components = URLComponents(string: "https://maps.apple.com/")
        components?.queryItems = [URLQueryItem(name: "q", value: address)]
        return components?.url
    }

    private func load() async {
        do {
            async let contentsCall = try? store.convex.locationContents(locationId)
            let all = try await store.convex.locations()
            state = .loaded(all)
            contents = await contentsCall
            if let location = all.first(where: { $0.id == locationId }) {
                router.recents.remember(RecentItem(kind: .location, recordId: location.id, title: location.name, subtitle: location.code ?? location.path))
            }
        } catch {
            state = .failed(error.localizedDescription)
        }
    }
}

// MARK: - Inbox

struct InboxView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Router.self) private var router
    @Environment(\.openURL) private var openURL
    @Environment(\.brand) private var brand
    @State private var unreadOnly = false
    @State private var rows: [InboxNotification] = []
    @State private var cursor: String?
    @State private var isDone = false
    @State private var loading = true
    @State private var error: String?
    @State private var undo: InboxNotification?
    @State private var showSettings = false

    var body: some View {
        List {
            ErrorSection(message: error)
            ForEach(rows) { row in
                VStack(alignment: .leading, spacing: 4) {
                    HStack(alignment: .firstTextBaseline) {
                        if !row.isRead {
                            Circle().fill(brand.highlight).frame(width: 8, height: 8)
                        }
                        if row.severity == "urgent" {
                            Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.red)
                        }
                        Text(row.title).font(.body.weight(row.isRead ? .regular : .semibold))
                        Spacer()
                        Text(row.createdAt.date, format: .relative(presentation: .named))
                            .font(.caption)
                            .foregroundStyle(.secondary)
                        if LinkTarget(href: row.href) != nil {
                            Image(systemName: "chevron.right")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.tertiary)
                        }
                    }
                    Text(row.body).font(.subheadline).foregroundStyle(.secondary)
                }
                .contentShape(.rect)
                .onTapGesture { Task { await openRow(row) } }
                .accessibilityAddTraits(.isButton)
                .swipeActions(edge: .leading) {
                    Button(row.isRead ? "Unread" : "Read", systemImage: row.isRead ? "envelope.badge" : "envelope.open") {
                        Task { await toggle(row, read: !row.isRead) }
                    }
                    .tint(.blue)
                }
                .swipeActions(edge: .trailing) {
                    Button("Dismiss", systemImage: "xmark", role: .destructive) {
                        Task { await dismiss(row) }
                    }
                }
                .onAppear {
                    if row.id == rows.last?.id, !isDone { Task { await fetch(more: true) } }
                }
            }
        }
        .overlay {
            if loading, rows.isEmpty {
                ProgressView()
            } else if rows.isEmpty, error == nil {
                ContentUnavailableView(unreadOnly ? "All caught up" : "No alerts", systemImage: "tray")
            }
        }
        .navigationTitle("Inbox")
        .safeAreaInset(edge: .bottom) {
            if let undo {
                HStack {
                    Text("Dismissed \(undo.title)").lineLimit(1)
                    Spacer()
                    Button("Undo") {
                        Task {
                            try? await store.convex.restoreNotification(undo.id)
                            self.undo = nil
                            await fetch(more: false)
                        }
                    }
                    .bold()
                }
                .font(.subheadline)
                .padding(.horizontal, 16).padding(.vertical, 12)
                .glassEffect(.regular, in: .capsule)
                .padding()
                .task(id: undo.id) {
                    try? await Task.sleep(for: .seconds(5))
                    if self.undo?.id == undo.id { self.undo = nil }
                }
            }
        }
        .toolbar {
            ToolbarItem(placement: .principal) {
                Picker("Show", selection: $unreadOnly) {
                    Text("All").tag(false)
                    Text("Unread").tag(true)
                }
                .pickerStyle(.segmented)
                .fixedSize()
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button("Notification settings", systemImage: "gearshape") { showSettings = true }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button("Mark all read", systemImage: "checkmark.circle") {
                    Task {
                        try? await store.convex.markAllRead()
                        await fetch(more: false)
                    }
                }
            }
        }
        .sheet(isPresented: $showSettings) {
            NavigationStack {
                NotificationSettingsView()
                    .toolbar {
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Done", role: .close) { showSettings = false }
                        }
                    }
            }
        }
        .task(id: unreadOnly) { await fetch(more: false) }
        .refreshable { await fetch(more: false) }
    }

    private func fetch(more: Bool) async {
        loading = true
        defer { loading = false }
        do {
            let page = try await store.convex.inbox(unreadOnly: unreadOnly, cursor: more ? cursor : nil)
            rows = more ? rows + page.page : page.page
            cursor = page.continueCursor
            isDone = page.isDone
            error = nil
        } catch is CancellationError {
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func toggle(_ row: InboxNotification, read: Bool) async {
        guard row.isRead != read else { return }
        do {
            if read { try await store.convex.markRead(row.id) } else { try await store.convex.markUnread(row.id) }
            await fetch(more: false)
        } catch {
            self.error = error.localizedDescription
        }
    }

    /// Opens what the notification is about and marks it read. A notification
    /// without a link just toggles to read, as before.
    private func openRow(_ row: InboxNotification) async {
        switch LinkTarget(href: row.href) {
        case let .external(url)?: openURL(url)
        case let target?: router.follow(target)
        case nil: break
        }
        await toggle(row, read: true)
    }

    private func dismiss(_ row: InboxNotification) async {
        rows.removeAll { $0.id == row.id }
        do {
            try await store.convex.dismissNotification(row.id)
            undo = row
        } catch {
            self.error = error.localizedDescription
            await fetch(more: false)
        }
    }
}

// MARK: - Search

/// The search tab. Before anything is typed: recent searches, recently viewed
/// records, and suggestions. Then assets, stock, people, locations and
/// invoices, each searched on the server (locations are matched on the list
/// the person can see).
struct SearchView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Router.self) private var router
    @State private var assets: [AssetSummary] = []
    @State private var stock: [StockItem] = []
    @State private var people: [Recipient] = []
    @State private var places: [Location] = []
    @State private var invoices: [Invoice] = []
    @State private var allLocations: [Location]?
    @State private var searching = false
    @Environment(\.wideShell) private var wide

    private var text: String { router.searchText.trimmingCharacters(in: .whitespaces) }
    private var nothing: Bool { assets.isEmpty && stock.isEmpty && people.isEmpty && places.isEmpty && invoices.isEmpty }

    var body: some View {
        Group {
            if text.isEmpty {
                SearchIdleView()
            } else {
                List {
                    if !assets.isEmpty {
                        Section("Assets") {
                            ForEach(assets) { asset in
                                RouteLink(Route.asset(asset.id)) { AssetRow(asset: asset) }
                            }
                        }
                    }
                    if !stock.isEmpty {
                        Section("Inventory") {
                            ForEach(stock) { item in
                                RouteLink(Route.stock(item.id)) {
                                    LabeledContent {
                                        Text(item.sku).monospaced()
                                    } label: {
                                        Text(item.name)
                                    }
                                }
                            }
                        }
                    }
                    if !people.isEmpty {
                        Section("People") {
                            ForEach(people) { person in
                                RouteLink(person.userId.map { Route.account(userId: $0, name: person.displayName, personId: person.personId) }
                                    ?? Route.directoryPerson(personId: person.personId ?? "", name: person.displayName)) {
                                    PersonRow(name: person.displayName, detail: person.email, directoryOnly: person.isDirectoryOnly)
                                }
                            }
                        }
                    }
                    if !places.isEmpty {
                        Section("Locations") {
                            ForEach(places) { place in
                                RouteLink(Route.location(place.id)) {
                                    LabeledContent {
                                        if let code = place.code { Text(code).monospaced() }
                                    } label: {
                                        Text(place.name)
                                        Text(place.path)
                                    }
                                }
                            }
                        }
                    }
                    if !invoices.isEmpty {
                        Section("Invoices") {
                            ForEach(invoices) { invoice in
                                RouteLink(Route.invoice(invoice.id)) { InvoiceRow(invoice: invoice) }
                            }
                        }
                    }
                }
                .overlay {
                    if searching, nothing {
                        ProgressView()
                    } else if !searching, nothing {
                        ContentUnavailableView.search(text: text)
                    }
                }
            }
        }
        .navigationTitle("Search")
        .modifier(SearchChrome(wide: wide))
        .onChange(of: router.search.count) { old, new in
            // Opening a result counts as using the search.
            if new > old, !text.isEmpty { router.recents.remember(search: text) }
        }
        .onChange(of: router.selection) { _, selection in
            if selection != nil, !text.isEmpty { router.recents.remember(search: text) }
        }
        .task(id: text) {
            guard let term = text.nilIfBlank else {
                assets = []; stock = []; people = []; places = []; invoices = []
                return
            }
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            searching = true
            defer { searching = false }
            let convex = store.convex
            let canA = store.can("assets.read")
            let canS = store.can("inventory.read")
            let canP = store.can("people.read")
            let canCatalog = canA || canS
            async let a = canA ? (try? convex.assets(query: term, status: nil, includeArchived: false, cursor: nil))?.page ?? [] : []
            async let s = canS ? (try? convex.searchStock(term))?.items ?? [] : []
            async let p = canP ? (try? convex.recipients(term, limit: 10))?.recipients ?? [] : []
            async let i = canCatalog ? (try? convex.invoices(term)) ?? [] : []
            if allLocations == nil, canCatalog { allLocations = try? await convex.locations() }
            let (ra, rs, rp, ri) = await (a, s, p, i)
            guard !Task.isCancelled else { return }
            assets = Array(ra.prefix(20))
            stock = Array(rs.prefix(10))
            people = rp
            invoices = Array(ri.prefix(10))
            places = Array((allLocations ?? []).filter {
                $0.name.localizedCaseInsensitiveContains(term) || ($0.code ?? "").localizedCaseInsensitiveContains(term)
            }.prefix(10))
        }
    }
}

/// Phone: the custom bottom search bar over a hidden tab bar. Wide layout:
/// the system search field in the navigation bar, focused on open, which
/// also takes a hardware keyboard's Return.
private struct SearchChrome: ViewModifier {
    @Environment(Router.self) private var router
    let wide: Bool
    @FocusState private var focused: Bool

    func body(content: Content) -> some View {
        @Bindable var router = router
        if wide {
            content
                .searchable(text: $router.searchText, placement: .navigationBarDrawer(displayMode: .always), prompt: "Assets, stock, people, places, invoices")
                .searchFocused($focused)
                .onSubmit(of: .search) { router.recents.remember(search: router.searchText) }
                .toolbar { ScanToolbarItem() }
                .onAppear { focused = true }
        } else {
            content
                .safeAreaInset(edge: .bottom) { SearchBar() }
                .toolbarVisibility(.hidden, for: .tabBar)
        }
    }
}

/// What the Search tab shows before typing.
private struct SearchIdleView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Router.self) private var router

    var body: some View {
        let recents = router.recents
        List {
            if !recents.searches.isEmpty {
                Section {
                    ForEach(recents.searches, id: \.self) { term in
                        Button { router.searchText = term } label: {
                            Label(term, systemImage: "clock.arrow.circlepath")
                        }
                        .tint(.primary)
                        .swipeActions {
                            Button("Remove", systemImage: "trash", role: .destructive) { recents.forget(search: term) }
                        }
                    }
                } header: {
                    HStack {
                        Text("Recent searches")
                        Spacer()
                        Button("Clear") { recents.clear() }
                            .font(.footnote)
                            .textCase(nil)
                    }
                }
            }

            if !recents.viewed.isEmpty {
                Section("Recently viewed") {
                    ForEach(recents.viewed) { item in
                        RouteLink(item.route) {
                            Label {
                                Text(item.title)
                                if let subtitle = item.subtitle { Text(subtitle).monospaced() }
                            } icon: {
                                Image(systemName: item.systemImage)
                            }
                        }
                        .swipeActions {
                            Button("Remove", systemImage: "trash", role: .destructive) { recents.forget(item) }
                        }
                    }
                }
            }

            Section("Suggestions") {
                if store.can("assets.read") {
                    suggestion("Assets in repair", "wrench.and.screwdriver") { router.showAssets(status: .inRepair) }
                    suggestion("Lost assets", "exclamationmark.magnifyingglass") { router.showAssets(status: .lost) }
                    suggestion("Pending assets", "hourglass") { router.showAssets(status: .pending) }
                    suggestion("Assigned assets", "person.fill.checkmark") { router.showAssets(status: .assigned) }
                }
                if store.can("inventory.read") {
                    suggestion("Low stock", "chart.line.downtrend.xyaxis") { router.showLowStock() }
                }
                if store.can("discovery.read") {
                    suggestion("Devices waiting for approval", "antenna.radiowaves.left.and.right") { router.open(.discovery(.new)) }
                }
                if store.can("notifications.read") {
                    suggestion("Your inbox", "tray") { router.open(.inbox) }
                }
                if store.can("assets.read") || store.can("inventory.read") {
                    suggestion("All locations", "mappin.and.ellipse") { router.open(.locations) }
                }
            }
        }
    }

    private func suggestion(_ title: String, _ systemImage: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack {
                Label(title, systemImage: systemImage)
                Spacer()
                Image(systemName: "arrow.up.left").font(.caption).foregroundStyle(.tertiary)
            }
        }
        .tint(.primary)
    }
}

/// The Search tab's bottom bar: a glass search field, Scan, and close.
/// Stands in for the system tab-bar search field, which cannot hold a button
/// beside it. Focuses when the tab opens; close clears the query and goes
/// back to the tab you came from.
private struct SearchBar: View {
    @Environment(Router.self) private var router
    @FocusState private var focused: Bool
    @Namespace private var glass

    var body: some View {
        @Bindable var router = router
        GlassEffectContainer(spacing: 10) {
            HStack(spacing: 10) {
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                    TextField("Search", text: $router.searchText)
                        .focused($focused)
                        .submitLabel(.search)
                        .autocorrectionDisabled()
                        .onSubmit { router.recents.remember(search: router.searchText) }
                    if !router.searchText.isEmpty {
                        Button("Clear", systemImage: "xmark.circle.fill") { router.searchText = "" }
                            .labelStyle(.iconOnly)
                            .foregroundStyle(.secondary)
                    }
                }
                .padding(.horizontal, 16)
                .frame(height: 48)
                .contentShape(.capsule)
                .onTapGesture { focused = true }
                .glassEffect(.regular.interactive(), in: .capsule)
                .glassEffectID("field", in: glass)

                Button { router.scan() } label: {
                    Image(systemName: "barcode.viewfinder")
                        .font(.title3)
                        .frame(width: 48, height: 48)
                }
                .buttonStyle(.plain)
                .glassEffect(.regular.interactive(), in: .circle)
                .glassEffectID("scan", in: glass)
                .accessibilityLabel("Scan")

                Button {
                    router.searchText = ""
                    focused = false
                    router.tab = router.lastTab
                } label: {
                    Image(systemName: "xmark")
                        .font(.title3.weight(.medium))
                        .frame(width: 48, height: 48)
                }
                .buttonStyle(.plain)
                .glassEffect(.regular.interactive(), in: .circle)
                .glassEffectID("close", in: glass)
                .accessibilityLabel("Close search")
            }
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 8)
        .onAppear { focused = true }
        .onChange(of: router.tab) { _, tab in focused = tab == .search }
    }
}
