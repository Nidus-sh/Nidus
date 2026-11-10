import SwiftUI

struct AssetListView: View {
    @Environment(SessionStore.self) private var store
    @Environment(Router.self) private var router
    @State private var rows: [AssetSummary] = []
    @State private var cursor: String?
    @State private var isDone = false
    @State private var loading = false
    @State private var error: String?
    @State private var includeArchived = false
    @State private var counts: [String: Double] = [:]
    @State private var creating = false

    var body: some View {
        List {
            if !counts.isEmpty {
                Section {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            FilterChip(title: "All", count: nil, selected: router.assetStatus == nil) { router.assetStatus = nil }
                            ForEach(AssetStatus.allCases) { item in
                                FilterChip(title: item.label, count: counts[item.rawValue], selected: router.assetStatus == item) {
                                    router.assetStatus = router.assetStatus == item ? nil : item
                                }
                            }
                        }
                        .padding(.horizontal)
                    }
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                }
            }

            ErrorSection(message: error)

            Section {
                ForEach(rows) { asset in
                    NavigationLink(value: Route.asset(asset.id)) {
                        AssetRow(asset: asset)
                    }
                    .onAppear {
                        if asset.id == rows.last?.id { Task { await loadMore() } }
                    }
                }
                if loading {
                    ProgressView().frame(maxWidth: .infinity)
                }
            }
        }
        .overlay {
            if !loading, rows.isEmpty, error == nil {
                ContentUnavailableView(
                    "No assets",
                    systemImage: "laptopcomputer",
                    description: Text("Assets you can see will show up here.")
                )
            }
        }
        .navigationTitle("Assets")
        .task(id: QueryKey(status: router.assetStatus, archived: includeArchived)) {
            await reload()
        }
        .task { await loadCounts() }
        .refreshable {
            await reload()
            await loadCounts()
        }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Filter", systemImage: "line.3.horizontal.decrease") {
                    Toggle("Include archived", isOn: $includeArchived)
                }
            }
            ToolbarItem(placement: .topBarTrailing) { ScanToolbarButton() }
            if store.can("assets.write") {
                ToolbarSpacer(.fixed, placement: .topBarTrailing)
                ToolbarItem(placement: .topBarTrailing) {
                    Button("New asset", systemImage: "plus") { creating = true }
                }
            }
        }
        .sheet(isPresented: $creating) {
            AssetFormView(existing: nil) { id in
                Task { await reload() }
                router.open(.asset(id))
            }
        }
    }

    private struct QueryKey: Equatable {
        let status: AssetStatus?
        let archived: Bool
    }

    private func reload() async {
        cursor = nil
        isDone = false
        await fetch(replacing: true)
    }

    private func loadMore() async {
        guard !isDone, !loading else { return }
        await fetch(replacing: false)
    }

    private func fetch(replacing: Bool) async {
        loading = true
        defer { loading = false }
        do {
            let page = try await store.convex.assets(query: "", status: router.assetStatus, includeArchived: includeArchived, cursor: replacing ? nil : cursor)
            rows = replacing ? page.page : rows + page.page.filter { row in !rows.contains { $0.id == row.id } }
            cursor = page.continueCursor
            isDone = page.isDone
            error = nil
        } catch is CancellationError {
        } catch {
            if replacing { rows = [] }
            self.error = error.localizedDescription
        }
    }

    private func loadCounts() async {
        if let result = try? await store.convex.assetStatusCounts() {
            counts = result.counts
        }
    }
}

struct AssetRow: View {
    let asset: AssetSummary

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline) {
                Text(asset.name).font(.body.weight(.medium)).lineLimit(1)
                Spacer()
                StatusBadge(status: asset.status)
            }
            HStack(spacing: 6) {
                Text(asset.assetTag).monospaced()
                Text("·")
                Text(asset.categoryName)
                if asset.isArchived {
                    Text("· Archived").foregroundStyle(.orange)
                }
            }
            .font(.caption)
            .foregroundStyle(.secondary)
            if let holder = asset.assigneeName ?? asset.locationName {
                Label(holder, systemImage: asset.assigneeName != nil ? "person" : "mappin")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
    }
}

struct FilterChip: View {
    let title: String
    let count: Double?
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 4) {
                Text(title)
                if let count { Text(count.whole).foregroundStyle(.secondary) }
            }
            .font(.subheadline)
            .padding(.horizontal, 4)
        }
        .buttonStyle(.glass)
        .tint(selected ? .accentColor : nil)
        .overlay {
            if selected {
                Capsule().strokeBorder(Color.accentColor, lineWidth: 1.5)
            }
        }
    }
}
