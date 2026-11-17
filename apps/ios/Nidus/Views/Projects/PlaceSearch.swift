import MapKit
import Observation
import SwiftUI

/// A place on a trip (#103): a company location, or an address or place name
/// typed or picked from Apple Maps suggestions.
struct PlaceDraft: Hashable, Codable {
    var name = ""
    /// What Apple Maps looks up to work out driving distance.
    var address: String?
    /// Set when the place is a company location.
    var locationId: ConvexID?

    var isEmpty: Bool { name.nilIfBlank == nil }

    /// The text saved with a typed place: the full address when there is one.
    var savedText: String? {
        (address?.nilIfBlank ?? name.nilIfBlank).map { String($0.prefix(200)) }
    }

    static func typed(_ text: String) -> PlaceDraft {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return PlaceDraft(name: trimmed, address: trimmed)
    }
}

/// Apple Maps address suggestions while typing.
@Observable
final class AddressCompleter: NSObject {
    private(set) var results: [MKLocalSearchCompletion] = []
    private let completer = MKLocalSearchCompleter()

    override init() {
        super.init()
        completer.resultTypes = [.address, .pointOfInterest]
        completer.delegate = self
    }

    func search(_ text: String) {
        let trimmed = text.trimmingCharacters(in: .whitespaces)
        if trimmed.count < 3 {
            completer.cancel()
            results = []
        } else {
            completer.queryFragment = trimmed
        }
    }
}

extension AddressCompleter: @preconcurrency MKLocalSearchCompleterDelegate {
    func completerDidUpdateResults(_ completer: MKLocalSearchCompleter) {
        results = Array(completer.results.prefix(8))
    }

    func completer(_ completer: MKLocalSearchCompleter, didFailWithError error: any Error) {
        results = []
    }
}

/// Pick a trip place: a company location from the list, an Apple Maps
/// suggestion, or exactly what was typed. With no `places` it is a plain
/// address search (the location form uses it that way).
struct PlaceSearchSheet: View {
    @Environment(\.dismiss) private var dismiss
    let title: String
    var places: [TripPlace] = []
    var current: PlaceDraft?
    var onPick: (PlaceDraft?) -> Void

    @State private var text = ""
    @State private var completer = AddressCompleter()

    private var matches: [TripPlace] {
        let term = text.trimmingCharacters(in: .whitespaces)
        guard !term.isEmpty else { return places }
        return places.filter {
            $0.name.localizedCaseInsensitiveContains(term) || ($0.address?.localizedCaseInsensitiveContains(term) ?? false)
        }
    }

    var body: some View {
        NavigationStack {
            List {
                if let typed = text.nilIfBlank {
                    Section {
                        Button { pick(.typed(typed)) } label: {
                            Label("Use “\(typed.trimmingCharacters(in: .whitespaces))”", systemImage: "text.cursor")
                        }
                    }
                }
                if !matches.isEmpty {
                    Section("Company locations") {
                        ForEach(matches) { place in
                            Button { pick(PlaceDraft(name: place.name, address: place.address, locationId: place.id)) } label: {
                                PlaceLabel(title: place.name, subtitle: place.address ?? "No address", systemImage: "building.2")
                            }
                        }
                    }
                }
                if !completer.results.isEmpty {
                    Section("Addresses") {
                        ForEach(Array(completer.results.enumerated()), id: \.offset) { _, result in
                            Button { pick(Self.draft(from: result)) } label: {
                                PlaceLabel(title: result.title, subtitle: result.subtitle, systemImage: "mappin.and.ellipse")
                            }
                        }
                    }
                }
            }
            .overlay {
                if text.nilIfBlank == nil, places.isEmpty {
                    ContentUnavailableView("Type an address", systemImage: "magnifyingglass", description: Text("Suggestions from Apple Maps show as you type."))
                }
            }
            .searchable(text: $text, placement: .navigationBarDrawer(displayMode: .always), prompt: places.isEmpty ? "Address" : "Location or address")
            .onChange(of: text) { _, value in completer.search(value) }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                if current?.isEmpty == false {
                    ToolbarItem(placement: .destructiveAction) {
                        Button("Clear") { pick(nil) }
                    }
                }
            }
            .task {
                if let current, current.locationId == nil { text = current.address ?? current.name }
            }
        }
    }

    private func pick(_ place: PlaceDraft?) {
        onPick(place)
        dismiss()
    }

    /// "Starbucks" + "123 Main St, Springfield" reads as the title; the address is both.
    private static func draft(from result: MKLocalSearchCompletion) -> PlaceDraft {
        let address = [result.title, result.subtitle].compactMap(\.nilIfBlank).joined(separator: ", ")
        return PlaceDraft(name: result.title, address: address)
    }
}

private struct PlaceLabel: View {
    let title: String
    let subtitle: String
    let systemImage: String

    var body: some View {
        Label {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).foregroundStyle(.primary)
                if !subtitle.isEmpty {
                    Text(subtitle).font(.caption).foregroundStyle(.secondary)
                }
            }
        } icon: {
            Image(systemName: systemImage)
        }
    }
}

/// Driving distance between trip places, with Apple Maps (#103). Only the
/// place addresses go to Apple; the distance comes back to the form.
enum RouteDistance {
    enum Failure: LocalizedError {
        case place(String)
        case route(String, String)

        var errorDescription: String? {
            switch self {
            case .place(let name):
                "Apple Maps could not find “\(name)”. Pick an address, or add one to that location."
            case .route(let from, let to):
                "Apple Maps found no driving route from “\(from)” to “\(to)”. Enter the distance instead."
            }
        }
    }

    /// The driving distance of each leg, in order, in `unit` ("mi" or "km") to 0.1.
    static func legs(_ places: [PlaceDraft], unit: String) async throws -> [Double] {
        var items: [MKMapItem] = []
        for place in places {
            items.append(try await mapItem(place))
        }
        var legs: [Double] = []
        for index in items.indices.dropLast() {
            let request = MKDirections.Request()
            request.source = items[index]
            request.destination = items[index + 1]
            request.transportType = .automobile
            guard let route = try? await MKDirections(request: request).calculate().routes.first else {
                throw Failure.route(places[index].name, places[index + 1].name)
            }
            let meters = route.distance
            let value = unit == "km" ? meters / 1000 : meters / 1609.344
            legs.append((value * 10).rounded() / 10)
        }
        return legs
    }

    private static func mapItem(_ place: PlaceDraft) async throws -> MKMapItem {
        let query = place.address?.nilIfBlank ?? place.name
        if let request = MKGeocodingRequest(addressString: query),
           let item = try? await request.mapItems.first {
            return item
        }
        // A business or landmark name, not an address.
        let search = MKLocalSearch.Request()
        search.naturalLanguageQuery = query
        if let item = try? await MKLocalSearch(request: search).start().mapItems.first {
            return item
        }
        throw Failure.place(place.name)
    }
}
