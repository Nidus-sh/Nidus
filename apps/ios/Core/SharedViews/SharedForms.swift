import Observation
import SwiftUI

@Observable
final class FormRunner {
    var busy = false
    var error: String?
    var notice: String?

    @discardableResult
    func run(_ action: () async throws -> Void) async -> Bool {
        busy = true
        error = nil
        defer { busy = false }
        do {
            try await action()
            return true
        } catch {
            self.error = error.localizedDescription
            return false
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

struct StockPicker: View {
    @Environment(SessionStore.self) private var store
    var pick: (StockItem) -> Void
    @State private var search = ""
    @State private var items: [StockItem] = []
    @State private var selected: ConvexID?

    var body: some View {
        #if os(macOS)
        // A Mac list picks by selection: click a row (or use the arrow keys and Return).
        List(items, selection: $selected) { item in
            LabeledContent(item.name, value: item.sku).tag(item.id)
        }
        .onChange(of: selected) { _, id in
            if let id, let item = items.first(where: { $0.id == id }) { pick(item) }
        }
        .modifier(StockPickerChrome(search: $search, items: $items))
        #else
        List(items) { item in
            Button { pick(item) } label: { LabeledContent(item.name, value: item.sku) }.tint(.primary)
        }
        .modifier(StockPickerChrome(search: $search, items: $items))
        #endif
    }
}

private struct StockPickerChrome: ViewModifier {
    @Environment(SessionStore.self) private var store
    @Binding var search: String
    @Binding var items: [StockItem]

    func body(content: Content) -> some View {
        content
        .navigationTitle("Choose stock item")
        .inlineTitleOnPhone()
        .alwaysSearchable(text: $search, prompt: "Search")
        .task(id: search) {
            try? await Task.sleep(for: .milliseconds(250))
            items = (try? await store.convex.searchStock(search))?.items ?? []
        }
    }
}


struct LocationPicker: View {
    let title: String
    let locations: [Location]
    @Binding var selection: ConvexID?
    var noneLabel = "None"

    var body: some View {
        Picker(title, selection: $selection) {
            Text(noneLabel).tag(ConvexID?.none)
            // Archived locations are hidden, except the one already chosen.
            ForEach(locations.filter { !$0.isArchived || $0.id == selection }) { location in
                Text(String(repeating: "   ", count: location.depth) + location.name + (location.code.map { " (\($0))" } ?? ""))
                    .tag(ConvexID?.some(location.id))
            }
        }
    }
}

