import Foundation

// Typed wrappers around the Convex functions the app uses. Shapes mirror the
// return values in `packages/convex/convex/*.ts`. Numbers arrive as JSON
// numbers and are decoded as `Double`; ids are Convex id strings.

typealias ConvexID = String

// MARK: - Shared

nonisolated struct Page<Item: Decodable>: Decodable {
    let page: [Item]
    let isDone: Bool
    let continueCursor: String
}

/// `paginationOpts`. `cursor` must be sent as `null` on the first page.
nonisolated struct PageOptions: Encodable {
    let numItems: Int
    let cursor: String?

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(numItems, forKey: .numItems)
        try container.encode(cursor, forKey: .cursor)
    }

    private enum CodingKeys: String, CodingKey { case numItems, cursor }
}

nonisolated struct CustomFieldValue: Codable, Hashable {
    let key: String
    let valueJson: String
}

nonisolated struct ExtraField: Codable, Hashable {
    let label: String
    let value: String
}

nonisolated enum AssetStatus: String, Codable, CaseIterable, Identifiable {
    case inStock = "in_stock"
    case assigned
    case inRepair = "in_repair"
    case retired
    case lost
    case pending

    var id: String { rawValue }

    var label: String {
        switch self {
        case .inStock: "In stock"
        case .assigned: "Assigned"
        case .inRepair: "In repair"
        case .retired: "Retired"
        case .lost: "Lost"
        case .pending: "Pending"
        }
    }

    /// Statuses a person may set by hand. Assigned comes only from a custody handoff.
    static let editable: [AssetStatus] = [.inStock, .inRepair, .retired, .lost, .pending]
}

/// Who owns an asset. Only owned assets depreciate; lease terms live on a lease contract.
nonisolated enum AssetOwnership: String, Codable, CaseIterable, Identifiable {
    case owned
    case leased
    case rented
    case vendorManaged = "vendor_managed"

    var id: String { rawValue }

    var label: String {
        switch self {
        case .owned: "Owned"
        case .leased: "Leased"
        case .rented: "Rented"
        case .vendorManaged: "Vendor-managed"
        }
    }

    /// Purchase cost reads as a buyout value for gear the company doesn't own.
    var costLabel: String { self == .owned ? "Purchase cost" : "Buyout value" }
}

nonisolated enum AssetCondition: String, Codable, CaseIterable, Identifiable {
    case new, good, fair, poor, damaged, unknown

    var id: String { rawValue }
    var label: String { rawValue.prefix(1).uppercased() + rawValue.dropFirst() }
}

// MARK: - Assets

/// `assets:listPage` row and the base of `assets:get`.
nonisolated struct AssetSummary: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let assetTag: String
    let name: String
    let make: String?
    let model: String?
    let status: AssetStatus
    let statusLabel: String
    let condition: AssetCondition
    let conditionLabel: String
    /// Unset on servers from before ownership; treat as owned.
    let ownership: AssetOwnership?
    let categoryName: String
    let locationName: String?
    let locationId: ConvexID?
    let assigneeName: String?
    /// "account", "directory" (no Nidus sign-in) or "location" (assigned to a place).
    let assigneeKind: String?
    let assigneeId: ConvexID?
    let assigneePersonId: ConvexID?
    let assigneeLocationId: ConvexID?
    let isArchived: Bool

    var ownershipOrOwned: AssetOwnership { ownership ?? .owned }
}

nonisolated struct AssetSerial: Codable, Hashable {
    var serialRaw: String
    var isPrimary: Bool
}

nonisolated struct AssetHistoryEvent: Decodable, Hashable {
    let action: String
    let createdAt: Double
}

/// A tag the asset used before; its printed labels still scan to the asset.
nonisolated struct PreviousTag: Decodable, Hashable {
    let tag: String
    let retiredAt: Double
}

/// Linked inventory item on an asset (`assets:get`).
nonisolated struct AssetStockItemRef: Decodable, Hashable {
    let id: ConvexID
    let sku: String
    let name: String
}

/// `assets:get` / `assets:getByTag`.
nonisolated struct AssetDetail: Decodable, Identifiable {
    let id: ConvexID
    let assetTag: String
    let name: String
    let stockItem: AssetStockItemRef?
    let make: String?
    let model: String?
    let status: AssetStatus
    let statusLabel: String
    let condition: AssetCondition
    let conditionLabel: String
    let categoryId: ConvexID
    let categoryName: String
    let locationName: String?
    let locationId: ConvexID?
    let assigneeName: String?
    /// "account", "directory" (no Nidus sign-in) or "location" (assigned to a place).
    let assigneeKind: String?
    let assigneeId: ConvexID?
    let assigneePersonId: ConvexID?
    let assigneeLocationId: ConvexID?
    let isArchived: Bool
    let hardDeleteEnabled: Bool
    let discoverySources: [String]
    let notes: String?
    let purchaseDate: Double?
    let purchaseCostMinor: Double?
    let purchaseCurrency: String?
    let vendor: String?
    let warrantyExpiresAt: Double?
    /// Unset on servers from before ownership; treat as owned.
    let ownership: AssetOwnership?
    /// Straight-line book value; nil when unknown or not owned.
    let bookValueMinor: Double?
    let costCenter: String?
    /// The cost center the asset is charged to: its own, else its holder's.
    let chargedCostCenter: String?
    let customFields: [CustomFieldValue]
    let extraFields: [ExtraField]
    let sourceAbsentSince: Double?
    let previewPhotoUrl: String?
    let serials: [AssetSerial]
    /// Retired tags, newest first. The server sends `{ tag, retiredAt }`.
    let previousTags: [PreviousTag]
    let history: [AssetHistoryEvent]

    var primarySerial: String? {
        (serials.first(where: \.isPrimary) ?? serials.first)?.serialRaw
    }

    var ownershipOrOwned: AssetOwnership { ownership ?? .owned }
}

nonisolated struct AssetStatusCounts: Decodable {
    let counts: [String: Double]
    let capped: Bool
}

/// Arguments for `assets:create` and `assets:update`.
nonisolated struct AssetInput: Encodable {
    var assetId: ConvexID?
    var assetTag: String
    var categoryId: ConvexID
    var name: String
    var make: String?
    var model: String?
    var condition: AssetCondition
    var status: AssetStatus
    var locationId: ConvexID?
    var purchaseDate: Double?
    var purchaseCostMinor: Double?
    var purchaseCurrency: String?
    var vendor: String?
    var warrantyExpiresAt: Double?
    /// nil keeps what the record has (and means owned on create).
    var ownership: AssetOwnership? = nil
    var notes: String?
    var serials: [AssetSerial]
    var customFields: [CustomFieldValue]
    /// Free-form fields. nil keeps what the record has.
    var extraFields: [ExtraField]?
    /// nil leaves it alone; `Nullable(nil)` clears it (update only).
    var costCenter: Nullable<String>? = nil
    /// Inventory item to pull from on create; deducts 1 unit at `locationId` when on hand.
    var stockItemId: ConvexID? = nil
}

nonisolated struct AssetAssignment: Decodable, Identifiable {
    let id: ConvexID
    let status: String
    let assigneeName: String
    let assigneeKind: String?
    let assignedAt: Double
    let returnedAt: Double?
    let returnCondition: AssetCondition?
    let notes: String?
    let acknowledgmentStatus: String?
    let handoffComplete: Bool
    let signerName: String?
}

nonisolated struct AssetAssignments: Decodable {
    let assignments: [AssetAssignment]
}

nonisolated struct Attachment: Decodable, Identifiable {
    let id: ConvexID
    let kind: String
    let fileName: String
    let contentType: String
    let url: String?
    let createdAt: Double
    let isPreview: Bool
}

nonisolated struct AttachmentList: Decodable {
    let attachments: [Attachment]
}

// MARK: - Custody

nonisolated struct MyAssignment: Decodable, Identifiable {
    let assignmentId: ConvexID
    let assetId: ConvexID
    let assetTag: String
    let name: String
    let acknowledgmentId: ConvexID?
    let acknowledgmentStatus: String?
    let handoffComplete: Bool
    let assignedAt: Double

    var id: ConvexID { assignmentId }
}

nonisolated struct MyAssignments: Decodable { let assignments: [MyAssignment] }

nonisolated struct PendingAcknowledgment: Decodable, Identifiable {
    let acknowledgmentId: ConvexID
    let assetId: ConvexID
    let assetTag: String
    let name: String
    let requestedAt: Double

    var id: ConvexID { acknowledgmentId }
}

nonisolated struct PendingAcknowledgments: Decodable { let acknowledgments: [PendingAcknowledgment] }

// MARK: - People

/// `people:searchRecipients` row: an account holder or a directory-only person.
nonisolated struct Recipient: Decodable, Identifiable, Hashable {
    let key: String
    let kind: String
    let userId: ConvexID?
    let personId: ConvexID?
    let displayName: String
    let email: String?
    let detail: String?
    let unlicensed: Bool

    var id: String { key }
    var isDirectoryOnly: Bool { kind == "directory" }
}

nonisolated struct RecipientSearch: Decodable {
    let recipients: [Recipient]
    let more: Bool
    let hidingUnlicensed: Bool
}

nonisolated struct HeldAsset: Decodable, Identifiable {
    let assignmentId: ConvexID
    let assetId: ConvexID
    let assetTag: String
    let assetName: String
    let status: String
    let assignedAt: Double
    let returnedAt: Double?
    let handoffComplete: Bool
    let assetArchived: Bool

    var id: ConvexID { assignmentId }
}

nonisolated struct IssuedStock: Decodable, Identifiable {
    let movementId: ConvexID
    let stockItemId: ConvexID
    let sku: String
    let name: String
    let unit: String
    let quantity: Double
    let reason: String?
    let createdAt: Double

    var id: ConvexID { movementId }
}

nonisolated struct AccountPerson: Decodable {
    let id: ConvexID
    let displayName: String
    let email: String?
    let userPrincipalName: String?
    let department: String?
    let jobTitle: String?
    let lifecycle: String
    let accountEnabled: Bool
}

/// `people:get` (account holder).
nonisolated struct AccountHoldings: Decodable {
    let person: AccountPerson
    let currentAssets: [HeldAsset]
    let history: [HeldAsset]
    let stockIssued: [IssuedStock]
}

/// `people:directoryHoldings` (directory person, with or without an account).
nonisolated struct DirectoryHoldings: Decodable {
    let currentAssets: [HeldAsset]
    let history: [HeldAsset]
    let stockIssued: [IssuedStock]
    let hasAccount: Bool
}

// MARK: - Stock

nonisolated struct StockItem: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let sku: String
    let name: String
    let unit: String
    let description: String?
    let categoryId: ConvexID?
    let categoryName: String?
    let conditionLabel: String?
    let isArchived: Bool
    let effectiveReorderPoint: Double
    let onHand: Double?
    let locationCount: Double?

    var isLow: Bool { (onHand ?? .infinity) <= effectiveReorderPoint }
}

nonisolated struct StockList: Decodable {
    let items: [StockItem]
    let capped: Bool
}

nonisolated struct StockBalance: Decodable, Hashable {
    let locationId: ConvexID
    let locationName: String?
    let quantity: Double
}

nonisolated struct StockMovement: Decodable, Identifiable {
    struct Holder: Decodable { let name: String }

    let id: ConvexID
    let movementType: String
    let quantity: Double
    let fromLocationName: String?
    let toLocationName: String?
    let actorName: String?
    let recipient: Holder?
    /// Issues made as assets: the asset made for each unit.
    let assets: [IssuedAsset]?
    let reason: String?
    let createdAt: Double
}

nonisolated struct IssuedAsset: Decodable, Hashable, Identifiable {
    let id: ConvexID
    let assetTag: String
}

nonisolated struct StockDetail: Decodable {
    let id: ConvexID
    let sku: String
    let name: String
    let unit: String
    let description: String?
    let categoryId: ConvexID?
    let condition: AssetCondition?
    let conditionLabel: String?
    let extraFields: [ExtraField]
    let isArchived: Bool
    let reorderPoint: Double?
    let effectiveReorderPoint: Double
    let unitCostMinor: Double?
    let unitCurrency: String?
    let balances: [StockBalance]
    let movements: [StockMovement]
    /// The category is "Assets and stock", so an issue can make assets.
    let tracksAsAssets: Bool?
    /// The viewer may create and assign assets too.
    let canIssueAsAssets: Bool?

    var onHand: Double { balances.reduce(0) { $0 + $1.quantity } }
    /// Show "Create an asset for each unit" when issuing.
    var offersIssueAsAssets: Bool { tracksAsAssets == true && canIssueAsAssets == true }
}

nonisolated enum StockMovementType: String, Codable, CaseIterable, Identifiable {
    case receipt, issue, `return`, transfer, adjustment

    var id: String { rawValue }

    var label: String {
        switch self {
        case .receipt: "Receive"
        case .issue: "Issue"
        case .return: "Return"
        case .transfer: "Transfer"
        case .adjustment: "Adjust"
        }
    }

    var systemImage: String {
        switch self {
        case .receipt: "tray.and.arrow.down"
        case .issue: "person.badge.plus"
        case .return: "arrow.uturn.backward"
        case .transfer: "arrow.left.arrow.right"
        case .adjustment: "plusminus"
        }
    }

    var needsFrom: Bool { self == .issue || self == .transfer }
    var needsTo: Bool { self != .issue }
}

nonisolated struct StockMoveInput: Encodable {
    let stockItemId: ConvexID
    let movementType: String
    let quantity: Int
    var fromLocationId: ConvexID?
    var toLocationId: ConvexID?
    var reason: String?
    let idempotencyKey: String
    var recipientUserId: ConvexID?
    var recipientPersonId: ConvexID?
    /// Issue only (#88): the project the stock is used on.
    var projectId: ConvexID?
    /// Receipt only: the invoice the stock arrived on.
    var invoiceId: ConvexID?
    /// Issue only: ask the recipient to sign a staff receipt.
    var requestReceipt: Bool?
    /// Issue only: one asset per unit, assigned to the recipient. Count must equal `quantity`.
    var asAssets: [IssueAsAssetUnit]?
}

nonisolated struct IssueAsAssetUnit: Encodable, Hashable {
    /// Most units one issue can turn into assets (stock.ts ISSUE_AS_ASSETS_MAX).
    static let max = 25

    let assetTag: String
    var serial: String?
}

// MARK: - Locations and categories

nonisolated struct Location: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let name: String
    let code: String?
    let kindName: String
    let extraFields: [ExtraField]
    /// Street address (#103); missing from older servers.
    let address: String?
    let parentId: ConvexID?
    let path: String
    let isArchived: Bool

    /// Depth in the tree, from the slash-separated path.
    var depth: Int { max(0, path.split(separator: "/").count - 1) }
}

nonisolated struct LocationList: Decodable { let locations: [Location] }

/// One stock balance at a location, from `locations:contents` (#118).
nonisolated struct LocationStockRow: Decodable, Identifiable, Hashable {
    let stockItemId: ConvexID
    let sku: String
    let name: String
    let unit: String
    let quantity: Double
    let locationId: ConvexID
    let locationName: String

    var id: String { "\(stockItemId)-\(locationId)" }
}

/// `locations:contents`: what is at a location and everything under it.
nonisolated struct LocationContents: Decodable {
    let canAssets: Bool
    let canStock: Bool
    let assets: [AssetSummary]
    let stock: [LocationStockRow]
    let capped: Bool
}

/// `assets:moveToLocation` result.
nonisolated struct MoveToLocationResult: Decodable {
    let moved: Double
    let alreadyThere: Double
}

nonisolated struct Category: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let name: String
    let kind: String
    let isArchived: Bool

    var holdsAssets: Bool { kind == "asset" || kind == "both" }
    var holdsStock: Bool { kind == "stock" || kind == "both" }
}

nonisolated struct CategoryList: Decodable { let categories: [Category] }

// MARK: - Scan

nonisolated enum ScanHit: Decodable, Identifiable, Hashable {
    case asset(id: ConvexID, tag: String, name: String)
    case stock(id: ConvexID, sku: String, name: String)
    case location(id: ConvexID, code: String, name: String)

    var id: String {
        switch self {
        case let .asset(id, _, _), let .stock(id, _, _), let .location(id, _, _): id
        }
    }

    private enum CodingKeys: String, CodingKey {
        case kind, assetId, assetTag, stockItemId, sku, locationId, code, name
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let name = try c.decode(String.self, forKey: .name)
        switch try c.decode(String.self, forKey: .kind) {
        case "asset":
            self = .asset(id: try c.decode(String.self, forKey: .assetId), tag: try c.decode(String.self, forKey: .assetTag), name: name)
        case "stock":
            self = .stock(id: try c.decode(String.self, forKey: .stockItemId), sku: try c.decode(String.self, forKey: .sku), name: name)
        default:
            self = .location(id: try c.decode(String.self, forKey: .locationId), code: try c.decode(String.self, forKey: .code), name: name)
        }
    }
}

nonisolated struct ScanResult: Decodable { let matches: [ScanHit] }

// MARK: - Inbox

nonisolated struct InboxNotification: Decodable, Identifiable {
    let id: ConvexID
    let title: String
    let body: String
    let href: String?
    let severity: String
    let isRead: Bool
    let createdAt: Double
}

/// Profile → Notifications (`notifications:myPreferences`).
nonisolated struct NotificationPreferences: Decodable {
    struct Rule: Decodable, Identifiable {
        let key: String
        let label: String
        let description: String
        let severity: String
        let companyEnabled: Bool
        let muted: Bool
        var id: String { key }
    }
    let digest: Bool
    let email: Bool
    let push: Bool
    let rules: [Rule]
    let digestTimeUtc: String
}

nonisolated struct NotificationPreferencesUpdate: Encodable, Equatable {
    var digest: Bool
    var email: Bool
    var push: Bool
    var mutedRules: [String]
}

nonisolated struct UnreadCount: Decodable {
    let count: Double
    let capped: Bool
}

// MARK: - Dashboard

nonisolated struct Dashboard: Decodable {
    struct Task: Decodable, Identifiable {
        let key: String
        let title: String
        let count: Double
        var id: String { key }
    }

    struct AssetKpis: Decodable {
        let active: Double
        let assigned: Double
        let inStock: Double
        let sourceAbsent: Double
        let capped: Bool
    }

    struct AlertSummary: Decodable {
        let unread: Double
        let urgentUnread: Double
    }

    /// Last sync of each device source and Freshdesk (`integrations` dashboard card).
    struct Integration: Decodable, Identifiable {
        let provider: String
        let label: String?
        let enabled: Bool
        let configured: Bool?
        let lastStatus: String?
        let lastError: String?
        var id: String { provider }
        var name: String { label ?? (provider == "freshdesk" ? "Freshdesk" : DeviceSourceName.label(provider)) }
        var statusText: String {
            switch lastStatus {
            case nil: "No run yet"
            case "succeeded": "Synced"
            case let status?: status.capitalized
            }
        }
    }

    let tasks: [Task]
    let assetKpis: AssetKpis?
    let alertSummary: AlertSummary?
    let integrations: [Integration]?

    private enum CodingKeys: String, CodingKey { case tasks, assetKpis, alertSummary, integrations }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        // `tasks` is null when the person hid the Tasks card (web Profile → Dashboard).
        tasks = try c.decodeIfPresent([Task].self, forKey: .tasks) ?? []
        assetKpis = try c.decodeIfPresent(AssetKpis.self, forKey: .assetKpis)
        alertSummary = try c.decodeIfPresent(AlertSummary.self, forKey: .alertSummary)
        integrations = try c.decodeIfPresent([Integration].self, forKey: .integrations)
    }

    /// Turned-on integrations, as the web dashboard lists them.
    var openIntegrations: [Integration] { (integrations ?? []).filter { $0.enabled && $0.configured != false } }
}

// MARK: - Counts

nonisolated struct CountLineInput: Codable, Hashable, Identifiable {
    var clientLineKey: String
    var scannedCode: String
    var countedQuantity: Int

    var id: String { clientLineKey }
}

nonisolated struct CountSyncResult: Decodable {
    let sessionId: ConvexID?
    let applied: Double?
    let skipped: Double?
    let unresolved: Double?
}

// MARK: - Calls

private struct IDArgs: Encodable {
    var assetId: ConvexID?
    var stockItemId: ConvexID?
    var userId: ConvexID?
    var personId: ConvexID?
    var notificationId: ConvexID?
    var acknowledgmentId: ConvexID?
}

extension ConvexClient {
    // Dashboard and inbox
    func dashboard() async throws -> Dashboard { try await query("reporting:dashboard") }
    func unreadCount() async throws -> UnreadCount { try await query("notifications:unreadCount") }

    func inbox(unreadOnly: Bool, cursor: String?) async throws -> Page<InboxNotification> {
        struct Args: Encodable { let paginationOpts: PageOptions; let view: String }
        return try await query("notifications:inbox", Args(paginationOpts: .init(numItems: 30, cursor: cursor), view: unreadOnly ? "unread" : "all"))
    }

    func notificationPreferences() async throws -> NotificationPreferences {
        try await query("notifications:myPreferences")
    }
    func updateNotificationPreferences(_ prefs: NotificationPreferencesUpdate) async throws {
        let _: Ignored = try await mutation("notifications:updateMyPreferences", prefs)
    }
    /// Pushes a test alert to the signed-in person's devices; `status` is sent, failed, not_configured or skipped.
    func sendTestPush() async throws -> PushTestResult { try await action("pushNode:sendTest") }

    func markRead(_ id: ConvexID) async throws { let _: Ignored = try await mutation("notifications:markRead", IDArgs(notificationId: id)) }
    func markUnread(_ id: ConvexID) async throws { let _: Ignored = try await mutation("notifications:markUnread", IDArgs(notificationId: id)) }
    func dismissNotification(_ id: ConvexID) async throws { let _: Ignored = try await mutation("notifications:dismiss", IDArgs(notificationId: id)) }

    func markAllRead() async throws {
        struct Result: Decodable { let remaining: Bool }
        var remaining = true
        var rounds = 0
        while remaining, rounds < 20 {
            let result: Result = try await mutation("notifications:markAllRead")
            remaining = result.remaining
            rounds += 1
        }
    }

    // Assets
    func assets(query term: String, status: AssetStatus?, includeArchived: Bool, cursor: String?) async throws -> Page<AssetSummary> {
        struct Args: Encodable {
            let paginationOpts: PageOptions
            let query: String?
            let includeArchived: Bool
            let status: AssetStatus?
        }
        let trimmed = term.trimmingCharacters(in: .whitespacesAndNewlines)
        return try await query("assets:listPage", Args(
            paginationOpts: .init(numItems: 40, cursor: cursor),
            query: trimmed.isEmpty ? nil : trimmed,
            includeArchived: includeArchived,
            status: status
        ))
    }

    func assetStatusCounts() async throws -> AssetStatusCounts { try await query("assets:statusCounts") }
    func asset(_ id: ConvexID) async throws -> AssetDetail { try await query("assets:get", IDArgs(assetId: id)) }
    func assetAssignments(_ id: ConvexID) async throws -> AssetAssignments { try await query("custody:assignmentsForAsset", IDArgs(assetId: id)) }

    func createAsset(_ input: AssetInput) async throws -> ConvexID {
        struct Result: Decodable { let assetId: ConvexID }
        var input = input
        input.assetId = nil
        let result: Result = try await mutation("assets:create", input)
        return result.assetId
    }

    func updateAsset(_ input: AssetInput) async throws { let _: Ignored = try await mutation("assets:update", input) }
    func archiveAsset(_ id: ConvexID) async throws { let _: Ignored = try await mutation("assets:archive", IDArgs(assetId: id)) }
    func restoreAsset(_ id: ConvexID) async throws { let _: Ignored = try await mutation("assets:restore", IDArgs(assetId: id)) }

    func linkAssetInventory(
        assetId: ConvexID,
        stockItemId: ConvexID?,
        stockAction: String = "none",
        locationId: ConvexID? = nil,
        markOwned: Bool = false
    ) async throws {
        struct Args: Encodable {
            let assetId: ConvexID
            let stockItemId: Nullable<ConvexID>
            let stockAction: String?
            let locationId: ConvexID?
            let markOwned: Bool?
        }
        let _: Ignored = try await mutation("assets:linkInventory", Args(
            assetId: assetId,
            stockItemId: Nullable(stockItemId),
            stockAction: stockItemId == nil ? nil : stockAction,
            locationId: stockItemId == nil || stockAction == "none" ? nil : locationId,
            markOwned: stockItemId != nil && markOwned ? true : nil
        ))
    }

    func moveAsset(_ id: ConvexID, to locationId: ConvexID, from current: ConvexID?, note: String?) async throws {
        struct Args: Encodable {
            let assetId: ConvexID
            let toLocationId: ConvexID
            let expectedFromLocationId: ConvexID?
            let note: String?
            let idempotencyKey: String
        }
        let _: Ignored = try await mutation("assets:transferLocation", Args(
            assetId: id, toLocationId: locationId, expectedFromLocationId: current,
            note: note, idempotencyKey: "ios-\(UUID().uuidString)"
        ))
    }

    func assign(_ assetId: ConvexID, to recipient: Recipient, notes: String?) async throws {
        struct Args: Encodable {
            let assetId: ConvexID
            let assigneeId: ConvexID?
            let assigneePersonId: ConvexID?
            let notes: String?
        }
        // An account holder goes by user id; a directory-only person by directory id.
        let _: Ignored = try await mutation("custody:assign", Args(
            assetId: assetId,
            assigneeId: recipient.userId,
            assigneePersonId: recipient.userId == nil ? recipient.personId : nil,
            notes: notes
        ))
    }

    /// Assign an asset to a place (a room display, a shared printer). It moves there, and nobody signs.
    func assignToLocation(_ assetId: ConvexID, locationId: ConvexID, notes: String?) async throws {
        struct Args: Encodable {
            let assetId: ConvexID
            let locationId: ConvexID
            let notes: String?
        }
        let _: Ignored = try await mutation("custody:assignToLocation", Args(assetId: assetId, locationId: locationId, notes: notes))
    }

    func returnToStock(_ assetId: ConvexID, condition: AssetCondition?, locationId: ConvexID?, notes: String?) async throws {
        struct Args: Encodable {
            let assetId: ConvexID
            let returnCondition: AssetCondition?
            let locationId: ConvexID?
            let notes: String?
        }
        let _: Ignored = try await mutation("custody:returnToStock", Args(assetId: assetId, returnCondition: condition, locationId: locationId, notes: notes))
    }

    func photos(for assetId: ConvexID) async throws -> [Attachment] {
        struct Args: Encodable { let ownerTable = "assets"; let assetId: ConvexID }
        let list: AttachmentList = try await query("attachments:listForOwner", Args(assetId: assetId))
        return list.attachments.filter { $0.kind == "photo" }
    }

    func uploadPhoto(_ data: Data, contentType: String, to assetId: ConvexID) async throws {
        struct Upload: Decodable { let uploadUrl: String }
        struct Stored: Decodable { let storageId: String }
        struct Record: Encodable {
            let ownerTable = "assets"
            let assetId: ConvexID
            let storageId: String
            let kind = "photo"
            let fileName: String
            let contentType: String
        }
        let upload: Upload = try await mutation("attachments:generateUploadUrl")
        guard let url = URL(string: upload.uploadUrl) else { throw NidusError(message: "Upload failed.") }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue(contentType, forHTTPHeaderField: "content-type")
        let (body, response): (Data, URLResponse)
        do {
            (body, response) = try await AuthClient.session.upload(for: request, from: data)
        } catch {
            throw NidusError.network
        }
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              let stored = try? JSONDecoder().decode(Stored.self, from: body)
        else { throw NidusError(message: "The photo did not upload. Try again.") }
        let ext = contentType == "image/png" ? "png" : "jpg"
        let _: Ignored = try await mutation("attachments:record", Record(
            assetId: assetId, storageId: stored.storageId,
            fileName: "photo-\(Int(Date().timeIntervalSince1970)).\(ext)", contentType: contentType
        ))
    }

    /// Deletes one of an asset's photos and its stored file.
    func removePhoto(_ attachmentId: ConvexID, from assetId: ConvexID) async throws {
        struct Args: Encodable { let assetId: ConvexID; let attachmentId: ConvexID }
        let _: Ignored = try await mutation("attachments:remove", Args(assetId: assetId, attachmentId: attachmentId))
    }

    // Custody for the signed-in person
    func myAssignments() async throws -> [MyAssignment] {
        let result: MyAssignments = try await query("custody:myAssignments")
        return result.assignments
    }

    func pendingAcknowledgments() async throws -> [PendingAcknowledgment] {
        let result: PendingAcknowledgments = try await query("custody:pendingAcknowledgments")
        return result.acknowledgments
    }

    func signAcknowledgment(_ id: ConvexID, signerName: String) async throws {
        struct Args: Encodable { let acknowledgmentId: ConvexID; let signerName: String }
        let _: Ignored = try await mutation("custody:signAcknowledgment", Args(acknowledgmentId: id, signerName: signerName))
    }

    func declineAcknowledgment(_ id: ConvexID) async throws {
        let _: Ignored = try await mutation("custody:declineAcknowledgment", IDArgs(acknowledgmentId: id))
    }

    // People
    func recipients(_ search: String, limit: Int = 50, showHidden: Bool = false) async throws -> RecipientSearch {
        struct Args: Encodable { let search: String; let limit: Int; let showHidden: Bool }
        return try await query("people:searchRecipients", Args(search: search, limit: limit, showHidden: showHidden))
    }

    func accountHoldings(_ userId: ConvexID) async throws -> AccountHoldings { try await query("people:get", IDArgs(userId: userId)) }
    func directoryHoldings(_ personId: ConvexID) async throws -> DirectoryHoldings { try await query("people:directoryHoldings", IDArgs(personId: personId)) }

    // Stock
    func stockItems() async throws -> StockList { try await query("stock:list") }

    func searchStock(_ term: String) async throws -> StockList {
        struct Args: Encodable { let query: String }
        return try await query("stock:search", Args(query: term))
    }

    func stockItem(_ id: ConvexID) async throws -> StockDetail { try await query("stock:get", IDArgs(stockItemId: id)) }
    func moveStock(_ input: StockMoveInput) async throws { let _: Ignored = try await mutation("stock:move", input) }

    /// Issue a stock item and return the assets it made (empty unless `asAssets` was sent).
    func issueStock(_ input: StockMoveInput) async throws -> [ConvexID] {
        struct Result: Decodable { let assetIds: [ConvexID]? }
        let result: Result = try await mutation("stock:move", input)
        return result.assetIds ?? []
    }

    /// Free asset tags to prefill when issuing as assets, e.g. LT-14-0001.
    func suggestAssetTags(stockItemId: ConvexID, count: Int) async throws -> [String] {
        struct Args: Encodable { let stockItemId: ConvexID; let count: Double }
        return try await query("stock:suggestAssetTags", Args(stockItemId: stockItemId, count: Double(count)))
    }

    // Locations and categories
    func locations() async throws -> [Location] {
        let result: LocationList = try await query("locations:list")
        return result.locations
    }

    func locationContents(_ id: ConvexID) async throws -> LocationContents {
        struct Args: Encodable { let locationId: ConvexID }
        return try await query("locations:contents", Args(locationId: id))
    }

    /// Moves several assets to one location (#118); assets already there are skipped.
    func moveAssets(_ ids: [ConvexID], to locationId: ConvexID, note: String?) async throws -> MoveToLocationResult {
        struct Args: Encodable { let assetIds: [ConvexID]; let toLocationId: ConvexID; let note: String? }
        return try await mutation("assets:moveToLocation", Args(assetIds: ids, toLocationId: locationId, note: note))
    }

    func categories() async throws -> [Category] {
        let result: CategoryList = try await query("categories:list")
        return result.categories
    }

    // Scan and counts
    func identify(_ code: String) async throws -> [ScanHit] {
        struct Args: Encodable { let code: String }
        let result: ScanResult = try await query("scan:identify", Args(code: code))
        return result.matches
    }

    func syncCount(sessionKey: String, locationCode: String?, lines: [CountLineInput]) async throws -> CountSyncResult {
        struct Args: Encodable { let clientSessionKey: String; let locationCode: String?; let lines: [CountLineInput] }
        return try await mutation("counts:sync", Args(clientSessionKey: sessionKey, locationCode: locationCode, lines: lines))
    }

    // Profile
    func updateDisplayName(_ name: String?) async throws {
        struct Args: Encodable {
            let displayName: String?
            func encode(to encoder: Encoder) throws {
                var c = encoder.container(keyedBy: CodingKeys.self)
                try c.encode(displayName, forKey: .displayName)
            }
            enum CodingKeys: String, CodingKey { case displayName }
        }
        let _: Ignored = try await mutation("profile:updateMyDisplayName", Args(displayName: name))
    }
}

nonisolated struct PushTestResult: Decodable { let status: String; let detail: String }
