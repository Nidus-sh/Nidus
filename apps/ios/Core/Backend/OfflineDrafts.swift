import Foundation
import Observation

/// Trips and time entries saved on this device while Nidus could not be
/// reached (#96). Each one is sent as soon as the app is back online: when the
/// session loads, when Mileage or Time opens or refreshes, or on "Send now".
///
/// Drafts belong to the account that made them (backend and user), so a
/// different sign-in never sends them. Trip photos wait in the same folder as
/// JPEGs and are uploaded to R2 once the trip is saved. A draft the server
/// turns down (not the network) stays with its error until it is sent again
/// or discarded.
@Observable
final class OfflineDrafts {
    nonisolated struct Draft: Codable, Identifiable {
        enum Kind: String, Codable { case trip, time }

        let id: UUID
        let kind: Kind
        /// `backend:userId` of the person who saved it.
        let account: String
        let createdAt: Date
        var trip: TripInput?
        var time: TimeInput?
        var photoCount: Int
        var lastError: String?

        var day: String { trip?.day ?? time?.day ?? "" }

        var title: String {
            if let trip { return trip.purpose }
            if let time { return "\(time.minutes / 60):\(String(format: "%02d", time.minutes % 60)) hours" }
            return "Draft"
        }
    }

    private(set) var drafts: [Draft] = []
    private(set) var syncing = false

    private let folder: URL
    private var index: URL { folder.appending(path: "drafts.json") }

    init() {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        folder = base.appending(path: "OfflineDrafts", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        if let data = try? Data(contentsOf: index), let saved = try? JSONDecoder().decode([Draft].self, from: data) {
            drafts = saved
        }
    }

    func pending(_ kind: Draft.Kind, account: String?) -> [Draft] {
        drafts.filter { $0.kind == kind && $0.account == account }
    }

    func addTrip(_ input: TripInput, photos: [Data], account: String) throws {
        let draft = Draft(id: UUID(), kind: .trip, account: account, createdAt: Date(), trip: input, time: nil, photoCount: photos.count)
        for (index, jpeg) in photos.enumerated() {
            try jpeg.write(to: photoURL(draft.id, index), options: .completeFileProtectionUntilFirstUserAuthentication)
        }
        drafts.append(draft)
        try save()
    }

    func addTime(_ input: TimeInput, account: String) throws {
        drafts.append(Draft(id: UUID(), kind: .time, account: account, createdAt: Date(), trip: nil, time: input, photoCount: 0))
        try save()
    }

    func discard(_ id: UUID) {
        guard let draft = drafts.first(where: { $0.id == id }) else { return }
        removeFiles(draft)
        drafts.removeAll { $0.id == id }
        try? save()
    }

    /// Sends this account's drafts, oldest first. Stops at the first network
    /// failure; a draft the server refuses keeps its error and the rest go on.
    /// Returns how many were sent.
    @discardableResult
    func sync(using convex: ConvexClient, account: String?) async -> Int {
        guard let account, !syncing else { return 0 }
        syncing = true
        defer { syncing = false }
        var sent = 0
        for draft in drafts.filter({ $0.account == account }).sorted(by: { $0.createdAt < $1.createdAt }) {
            do {
                if let trip = draft.trip {
                    let saved = try await convex.createTrip(trip)
                    // The trip exists now: drop the draft before the photos, so a
                    // failed upload never creates the trip twice.
                    let photos = (0..<draft.photoCount).compactMap { try? Data(contentsOf: photoURL(draft.id, $0)) }
                    finish(draft)
                    for (index, jpeg) in photos.enumerated() {
                        try? await convex.uploadTripFile(jpeg, contentType: "image/jpeg", fileName: "trip-\(index + 1).jpg", kind: "photo", to: saved.tripId)
                    }
                } else if let time = draft.time {
                    try await convex.createTime(time)
                    finish(draft)
                }
                sent += 1
            } catch let error as NidusError where error == .network {
                break
            } catch {
                if let at = drafts.firstIndex(where: { $0.id == draft.id }) {
                    drafts[at].lastError = error.localizedDescription
                    try? save()
                }
            }
        }
        return sent
    }

    // MARK: Private

    private func finish(_ draft: Draft) {
        removeFiles(draft)
        drafts.removeAll { $0.id == draft.id }
        try? save()
    }

    private func photoURL(_ id: UUID, _ index: Int) -> URL {
        folder.appending(path: "\(id.uuidString)-\(index).jpg")
    }

    private func removeFiles(_ draft: Draft) {
        for index in 0..<draft.photoCount {
            try? FileManager.default.removeItem(at: photoURL(draft.id, index))
        }
    }

    private func save() throws {
        let data = try JSONEncoder().encode(drafts)
        try data.write(to: index, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
}
