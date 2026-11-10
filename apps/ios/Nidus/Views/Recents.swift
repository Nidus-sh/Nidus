import SwiftUI

/// A record someone opened, for the Search tab's "Recently viewed".
nonisolated struct RecentItem: Codable, Hashable, Identifiable {
    enum Kind: String, Codable { case asset, stock, location, account, directoryPerson }

    let kind: Kind
    let recordId: String
    let title: String
    let subtitle: String?
    /// Directory id kept for an account holder, so their directory details still load.
    var personId: String?

    var id: String { "\(kind.rawValue):\(recordId)" }

    var route: Route {
        switch kind {
        case .asset: .asset(recordId)
        case .stock: .stock(recordId)
        case .location: .location(recordId)
        case .account: .account(userId: recordId, name: title, personId: personId)
        case .directoryPerson: .directoryPerson(personId: recordId, name: title)
        }
    }

    var systemImage: String {
        switch kind {
        case .asset: "laptopcomputer"
        case .stock: "shippingbox"
        case .location: "mappin"
        case .account, .directoryPerson: "person"
        }
    }
}

/// Recent searches and recently viewed records on this device, kept per
/// backend and per signed-in person so dev and prod (or two people) never mix.
@Observable
final class Recents {
    private(set) var searches: [String] = []
    private(set) var viewed: [RecentItem] = []
    private var key: String?

    private static let maxSearches = 8
    private static let maxViewed = 12

    /// Loads the list for this person. Call when the signed-in person is known.
    func use(backend: Backend, userId: String?) {
        let next = userId.map { "nidus.recents.\(backend.rawValue).\($0)" }
        guard next != key else { return }
        key = next
        guard let next, let data = UserDefaults.standard.data(forKey: next),
              let saved = try? JSONDecoder().decode(Saved.self, from: data)
        else {
            searches = []
            viewed = []
            return
        }
        searches = saved.searches
        viewed = saved.viewed
    }

    func remember(search raw: String) {
        let term = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard term.count >= 2 else { return }
        searches.removeAll { $0.caseInsensitiveCompare(term) == .orderedSame }
        searches.insert(term, at: 0)
        searches = Array(searches.prefix(Self.maxSearches))
        save()
    }

    func remember(_ item: RecentItem) {
        viewed.removeAll { $0.id == item.id }
        viewed.insert(item, at: 0)
        viewed = Array(viewed.prefix(Self.maxViewed))
        save()
    }

    func forget(search: String) {
        searches.removeAll { $0 == search }
        save()
    }

    func forget(_ item: RecentItem) {
        viewed.removeAll { $0.id == item.id }
        save()
    }

    func clear() {
        searches = []
        viewed = []
        save()
    }

    private struct Saved: Codable {
        var searches: [String]
        var viewed: [RecentItem]
    }

    private func save() {
        guard let key, let data = try? JSONEncoder().encode(Saved(searches: searches, viewed: viewed)) else { return }
        UserDefaults.standard.set(data, forKey: key)
    }
}
