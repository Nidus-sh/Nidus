import SwiftUI

// MARK: - What is at a location (#118)

/// The assets and stock at a location and everything under it, as list sections.
struct LocationContentsSections: View {
    let locationId: ConvexID
    let contents: LocationContents

    var body: some View {
        if contents.canAssets {
            Section {
                if contents.assets.isEmpty {
                    Text("No assets are at this location.").foregroundStyle(.secondary)
                }
                ForEach(contents.assets) { asset in
                    RouteLink(Route.asset(asset.id)) { AssetRow(asset: asset) }
                }
            } header: {
                Text("Assets (\(contents.assets.count))")
            } footer: {
                if contents.assets.contains(where: { $0.locationId != locationId }) {
                    Text("Here and in the locations under it.")
                }
            }
        }
        if contents.canStock {
            Section {
                if contents.stock.isEmpty {
                    Text("No stock is on hand at this location.").foregroundStyle(.secondary)
                }
                ForEach(contents.stock) { row in
                    RouteLink(Route.stock(row.stockItemId)) {
                        LabeledContent {
                            Text("\(row.quantity.whole) \(row.unit)").monospacedDigit()
                        } label: {
                            Text(row.name)
                            Text(row.locationId == locationId ? row.sku : "\(row.sku) · \(row.locationName)")
                                .monospaced()
                        }
                    }
                }
            } header: {
                Text("Stock (\(contents.stock.count))")
            }
        }
        if contents.capped {
            Section {
                Text("This location holds more than this list shows. Search for the rest.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
    }
}

/// Pick one or more assets and move them to a location.
struct AddAssetsToLocationSheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let location: Location
    /// Assets already at exactly this location, left out of results.
    let hereIds: Set<ConvexID>
    var done: (Int) -> Void

    @State private var term = ""
    @State private var results: [AssetSummary] = []
    @State private var picked: [AssetSummary] = []
    @State private var note = ""
    @State private var searching = false
    @State private var runner = FormRunner()

    private static let maxAssets = 100

    var body: some View {
        NavigationStack {
            List {
                ErrorSection(message: runner.error)
                if !picked.isEmpty {
                    Section("Moving here (\(picked.count))") {
                        ForEach(picked) { asset in
                            AssetRow(asset: asset)
                                .swipeActions {
                                    Button("Remove", systemImage: "minus.circle", role: .destructive) {
                                        picked.removeAll { $0.id == asset.id }
                                    }
                                }
                        }
                        TextField("Note (optional)", text: $note, axis: .vertical)
                    }
                }
                Section {
                    let pickedIds = Set(picked.map(\.id))
                    let shown = results.filter { !hereIds.contains($0.id) && !pickedIds.contains($0.id) }
                    if term.nilIfBlank == nil {
                        Text("Search by tag, serial, or name.").foregroundStyle(.secondary)
                    } else if shown.isEmpty, !searching {
                        Text("No matching assets.").foregroundStyle(.secondary)
                    }
                    ForEach(shown) { asset in
                        Button {
                            if picked.count < Self.maxAssets { picked.append(asset) }
                        } label: {
                            HStack {
                                AssetRow(asset: asset)
                                Image(systemName: "plus.circle").foregroundStyle(.tint)
                            }
                        }
                        .buttonStyle(.plain)
                    }
                } header: {
                    Text("Find assets")
                }
            }
            .searchable(text: $term, placement: .navigationBarDrawer(displayMode: .always), prompt: "Tag, serial, or name")
            .disabled(runner.busy)
            .navigationTitle("Add to \(location.name)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(picked.count > 1 ? "Move \(picked.count)" : "Move", role: .confirm) { Task { await submit() } }
                        .disabled(picked.isEmpty || runner.busy)
                }
            }
            .task(id: term) {
                guard let query = term.nilIfBlank else { results = []; return }
                try? await Task.sleep(for: .milliseconds(300))
                guard !Task.isCancelled else { return }
                searching = true
                defer { searching = false }
                let page = try? await store.convex.assets(query: query, status: nil, includeArchived: false, cursor: nil)
                guard !Task.isCancelled else { return }
                results = Array((page?.page ?? []).prefix(25))
            }
        }
    }

    private func submit() async {
        var moved = 0
        let ok = await runner.run {
            let result = try await store.convex.moveAssets(picked.map(\.id), to: location.id, note: note.nilIfBlank)
            moved = Int(result.moved)
        }
        if ok {
            done(moved)
            dismiss()
        }
    }
}

/// Receive stock at a location, or transfer it in from another location.
struct AddStockToLocationSheet: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let location: Location
    var done: () -> Void

    @State private var term = ""
    @State private var results: [StockItem] = []
    @State private var item: StockDetail?
    /// Nil means receive new stock.
    @State private var fromId: ConvexID?
    @State private var quantity = 1
    @State private var runner = FormRunner()
    /// One key per chosen item, so a retried tap after a dropped reply is not applied twice.
    @State private var idempotencyKey = "ios-\(UUID().uuidString)"

    var body: some View {
        NavigationStack {
            Form {
                ErrorSection(message: runner.error)
                if let item {
                    let sources = item.balances.filter { $0.locationId != location.id && $0.quantity > 0 }
                    Section {
                        LabeledContent(item.name) { Text(item.sku).monospaced() }
                        Button("Choose another item") { self.item = nil; fromId = nil }
                    }
                    Section {
                        Picker("From", selection: $fromId) {
                            Text("New stock (receipt)").tag(ConvexID?.none)
                            ForEach(sources, id: \.locationId) { balance in
                                Text("\(balance.locationName ?? "Another location") (\(balance.quantity.whole))")
                                    .tag(ConvexID?.some(balance.locationId))
                            }
                        }
                        Stepper(value: $quantity, in: 1...100_000) {
                            LabeledContent("Quantity") {
                                TextField("Quantity", value: $quantity, format: .number)
                                    .keyboardType(.numberPad)
                                    .multilineTextAlignment(.trailing)
                                    .monospacedDigit()
                            }
                        }
                    } footer: {
                        if sources.isEmpty {
                            Text("None of this item is on hand anywhere else, so it can only be received.")
                        }
                    }
                } else {
                    Section {
                        TextField("SKU or name", text: $term)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        ForEach(results) { row in
                            Button {
                                Task { await choose(row.id) }
                            } label: {
                                LabeledContent(row.name) { Text(row.sku).monospaced() }
                            }
                            .buttonStyle(.plain)
                        }
                    } header: {
                        Text("Stock item")
                    }
                }
            }
            .disabled(runner.busy)
            .navigationTitle("Add stock to \(location.name)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(fromId == nil ? "Receive" : "Move", role: .confirm) { Task { await submit() } }
                        .disabled(item == nil || quantity < 1 || runner.busy)
                }
            }
            .task(id: term) {
                guard let query = term.nilIfBlank else { results = []; return }
                try? await Task.sleep(for: .milliseconds(300))
                guard !Task.isCancelled else { return }
                let list = try? await store.convex.searchStock(query)
                guard !Task.isCancelled else { return }
                results = Array((list?.items ?? []).filter { !$0.isArchived }.prefix(20))
            }
            .avoidsDuoKeyboard()
        }
    }

    private func choose(_ id: ConvexID) async {
        await runner.run {
            item = try await store.convex.stockItem(id)
            fromId = nil
            idempotencyKey = "ios-\(UUID().uuidString)"
        }
    }

    private func submit() async {
        guard let item else { return }
        let ok = await runner.run {
            try await store.convex.moveStock(StockMoveInput(
                stockItemId: item.id,
                movementType: fromId == nil ? StockMovementType.receipt.rawValue : StockMovementType.transfer.rawValue,
                quantity: quantity,
                fromLocationId: fromId,
                toLocationId: location.id,
                idempotencyKey: idempotencyKey
            ))
        }
        if ok {
            done()
            dismiss()
        }
    }
}
