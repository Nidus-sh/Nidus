import Foundation

// Models and calls for the modules beyond the field basics: catalog admin,
// stock admin, discovery, support, invoices, exports, imports, reports,
// security, and company admin. Shapes mirror `packages/convex/convex/*.ts`.

/// Encodes nil as JSON `null` (Convex `v.union(x, v.null())`) instead of omitting the key.
nonisolated struct Nullable<Value: Encodable>: Encodable {
    let value: Value?
    init(_ value: Value?) { self.value = value }
    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        if let value { try c.encode(value) } else { try c.encodeNil() }
    }
}

// MARK: - Categories

nonisolated enum FieldType: String, Codable, CaseIterable, Identifiable {
    case text, number, date, select, boolean
    var id: String { rawValue }
    var label: String {
        switch self {
        case .text: "Text"
        case .number: "Number"
        case .date: "Date"
        case .select: "Select"
        case .boolean: "Yes / no"
        }
    }
}

nonisolated struct CategoryField: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let key: String
    let label: String
    let fieldType: FieldType
    let required: Bool
    let allowedValues: [String]
    let defaultJson: String?
    let isArchived: Bool
}

nonisolated struct CategoryDetail: Decodable {
    let id: ConvexID
    let name: String
    let description: String?
    let kind: String
    let isArchived: Bool
    let fields: [CategoryField]
}

nonisolated enum CategoryKind: String, CaseIterable, Identifiable {
    case asset, stock, both
    var id: String { rawValue }
    var label: String {
        switch self {
        case .asset: "Tagged assets"
        case .stock: "Quantity stock"
        case .both: "Assets and stock"
        }
    }
}

// MARK: - Stock admin, counts, discrepancies, operations

nonisolated struct CountSessionRow: Decodable, Identifiable {
    let id: ConvexID
    let note: String?
    let openedAt: Double
    let syncedAt: Double?
    let startedByName: String
}

nonisolated struct Discrepancy: Decodable, Identifiable {
    let id: ConvexID
    let source: String
    let status: String
    let expectedJson: String
    let actualJson: String
    let note: String?
    let assetId: ConvexID?
    let stockItemId: ConvexID?
    let actorName: String
    let createdAt: Double
    let resolvedAt: Double?
    let resolvedByName: String?

    var sourceLabel: String {
        switch source {
        case "count": "Count"
        case "stock_transfer": "Stock transfer"
        case "asset_transfer": "Asset transfer"
        default: source
        }
    }
}

nonisolated struct OperationsLog: Decodable {
    struct Movement: Decodable, Identifiable {
        let id: ConvexID
        let movementType: String
        let sku: String?
        let quantity: Double
        let fromPath: String?
        let toPath: String?
        let reason: String?
        let actorName: String?
        let createdAt: Double
    }

    struct AssetTransfer: Decodable, Identifiable {
        let id: ConvexID
        let assetId: ConvexID
        let assetTag: String?
        let fromPath: String?
        let toPath: String?
        let assigneeName: String?
        let discrepancy: Bool
    }

    let stockTransfers: [Movement]
    let adjustments: [Movement]
    let assetTransfers: [AssetTransfer]
}

// MARK: - Asset extras

nonisolated enum DeviceLink: Decodable {
    case hidden
    case ready(URL)
    case unavailable(String)

    private enum CodingKeys: String, CodingKey { case state, url, reason }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        switch try c.decode(String.self, forKey: .state) {
        case "ready":
            let raw = try c.decode(String.self, forKey: .url)
            self = URL(string: raw).map(DeviceLink.ready) ?? .hidden
        case "unavailable": self = .unavailable(try c.decode(String.self, forKey: .reason))
        default: self = .hidden
        }
    }
}

nonisolated struct IntuneSuggestion: Decodable {
    struct Suggestion: Decodable {
        let userPrincipalName: String
        let userId: ConvexID?
        let personId: ConvexID?
        let displayName: String?
        let matched: Bool
    }
    let suggestion: Suggestion?
}

nonisolated struct Ticket: Decodable, Identifiable {
    struct External: Decodable {
        let freshdeskTicketId: String
        let subject: String
        let status: String
        let openedAt: Double
        let requesterEmail: String?
        let descriptionExcerpt: String?
    }

    struct Itam: Decodable {
        struct Link: Decodable, Identifiable {
            let id: ConvexID
            let assetId: ConvexID
            let assetTag: String
            let assetName: String
        }
        let classification: String
        let links: [Link]
    }

    let id: ConvexID
    let external: External
    let itam: Itam
    let href: String?
}

nonisolated struct ReliabilityReview: Decodable, Identifiable {
    let id: ConvexID
    let assetId: ConvexID
    let assetTag: String
    let assetName: String
    let status: String
    let qualifyingTicketCount: Double
    let liveQualifyingTicketCount: Double
    let openedAt: Double
}

nonisolated struct AssetTickets: Decodable {
    struct Connector: Decodable {
        let connected: Bool
        let newTicketUrl: String?
    }
    let tickets: [Ticket]
    let reviews: [ReliabilityReview]
    let connector: Connector
}

nonisolated struct SupportOverview: Decodable {
    struct Signal: Decodable, Identifiable {
        let assetId: ConvexID
        let assetTag: String
        let assetName: String
        let recurringClassification: String?
        let recurringIncidentCount: Double
        var id: ConvexID { assetId }
    }
    struct Connector: Decodable { let enabled: Bool }
    let tickets: [Ticket]
    let reviews: [ReliabilityReview]
    let recurringSignals: [Signal]
    let connector: Connector
}

nonisolated enum TicketClassification: String, CaseIterable, Identifiable {
    case unclassified, hardware, software, access, request, duplicate
    case notAsset = "not_asset"
    var id: String { rawValue }
    var label: String { self == .notAsset ? "Not an asset issue" : rawValue.capitalized }
}

// MARK: - Invoices

nonisolated struct Invoice: Decodable, Identifiable {
    struct LinkedAsset: Decodable, Identifiable { let id: ConvexID; let assetTag: String; let name: String }
    struct LinkedStock: Decodable, Identifiable { let id: ConvexID; let sku: String; let name: String }

    let id: ConvexID
    let invoiceNumber: String?
    let fileName: String
    let contentType: String
    let url: String?
    let createdAt: Double
    let assets: [LinkedAsset]
    let stock: [LinkedStock]
    /// Amount, date and vendor (#70); missing from older servers.
    var amountMinor: Double?
    var currency: String?
    var invoiceDate: Double?
    var vendor: String?
}

nonisolated struct InvoiceList: Decodable { let invoices: [Invoice] }

/// `invoiceImport:latest`: the newest read of an invoice. `enabled` is the company's cloud reader only.
nonisolated struct InvoiceReadState: Decodable {
    nonisolated struct Line: Decodable, Hashable {
        let description: String
        let kind: String
        let quantity: Double
        let unitPriceMinor: Double?
        let lineTotalMinor: Double?
        let manufacturer: String?
        let model: String?
        let partNumber: String?
        let serialNumbers: [String]
        let categoryName: String?
    }

    nonisolated struct Result: Decodable {
        let vendor: String?
        let invoiceNumber: String?
        let invoiceDate: Double?
        let currency: String?
        let totalMinor: Double?
        let lines: [Line]
    }

    nonisolated struct Match: Decodable {
        nonisolated struct ExistingAsset: Decodable, Hashable { let serial: String; let assetId: ConvexID; let assetTag: String; let name: String }
        nonisolated struct StockMatch: Decodable, Hashable { let id: ConvexID; let sku: String; let name: String; let exactSku: Bool }
        let existingAssets: [ExistingAsset]
        let stockItem: StockMatch?
        let categoryId: ConvexID?
    }

    nonisolated struct Summary: Decodable { let assets: Double?; let linked: Double?; let stockLines: Double? }

    nonisolated struct Extraction: Decodable {
        let id: ConvexID
        let status: String
        let readBy: String?
        let error: String?
        let createdAt: Double
        let result: Result?
        let matches: [Match]
        let appliedSummary: Summary?

        /// "Apple Intelligence on a device", "anthropic claude-opus-5-5", …
        var readByLabel: String? {
            guard let readBy else { return nil }
            return readBy.hasPrefix("apple:") ? "Apple Intelligence on a device" : readBy.replacingOccurrences(of: ":", with: " ")
        }
    }

    let enabled: Bool
    let extraction: Extraction?
}

// MARK: - Discovery

nonisolated struct DiscoveryCandidate: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let source: String
    let externalId: String
    let displayName: String
    let serialRaw: String?
    let manufacturer: String?
    let model: String?
    let status: String
    let conflictFlags: [String]?
    let proposedAssetId: ConvexID?
    let proposedAssetTag: String?
    let proposedAssetName: String?
    let absentSince: Double?
    let lastSeenAt: Double
    let linkedAssetId: ConvexID?
}

nonisolated struct DiscoveryQueue: Decodable {
    struct Counts: Decodable {
        let new, proposed, conflict, ignored, approved, absent: Double
    }
    struct ProviderHealth: Decodable {
        let enabled: Bool
        let configured: Bool
        let problem: String?
        let lastStatus: String?
        let lastStartedAt: Double?
        let lastFinishedAt: Double?
        let lastError: String?
    }
    struct Health: Decodable {
        let intune: ProviderHealth
        let datto: ProviderHealth
        let jamf: ProviderHealth?
        let kandji: ProviderHealth?
        let google: ProviderHealth?

        /// The device sources that are turned on and fully set up, in the order the web shows them.
        /// Sources that are not set up stay hidden.
        var sources: [(provider: String, name: String, health: ProviderHealth)] {
            let all: [(String, String, ProviderHealth?)] = [
                ("intune", "Intune", intune), ("datto", "Datto RMM", datto),
                ("jamf", "Jamf Pro", jamf), ("kandji", "Kandji", kandji), ("google", "Google Workspace", google),
            ]
            return all.compactMap { provider, name, health in
                guard let health, health.enabled, health.configured else { return nil }
                return (provider, name, health)
            }
        }

        func health(for provider: String) -> ProviderHealth? {
            sources.first { $0.provider == provider }?.health
        }
    }
    let candidates: [DiscoveryCandidate]
    let matching: Double
    let counts: Counts
    let health: Health?
    let sampleSyncAllowed: Bool?
}

/// Display names for a discovery source (`intune`, `datto`, `jamf`, `kandji`, `google`).
nonisolated enum DeviceSourceName {
    static func label(_ source: String) -> String {
        switch source {
        case "intune": "Intune"
        case "datto": "Datto RMM"
        case "jamf": "Jamf Pro"
        case "kandji": "Kandji"
        case "google": "Google Workspace"
        default: source.capitalized
        }
    }
}

nonisolated enum DiscoveryBucket: String, CaseIterable, Identifiable {
    case new, proposed, conflict, ignored, approved, absent
    var id: String { rawValue }
    var label: String {
        switch self {
        case .new: "New"
        case .proposed: "Proposed"
        case .conflict: "Conflicts"
        case .ignored: "Ignored"
        case .approved: "Approved"
        case .absent: "Missing"
        }
    }
}

// MARK: - Exports, imports, reports

nonisolated struct ExportJob: Decodable, Identifiable {
    let id: ConvexID
    let kind: String
    let status: String
    let error: String?
    let fileName: String
    let rowCount: Double?
    let truncated: Bool
    let createdAt: Double
    let expiresAt: Double
    let downloadUrl: String?
    /// Month-end reports: how many invoice files go with it (`dataExports:invoiceFiles`).
    let invoiceCount: Double?
}

nonisolated struct ExportJobs: Decodable { let jobs: [ExportJob] }

nonisolated struct ImportPreview: Decodable {
    struct Row: Decodable, Identifiable {
        let row: Double
        let key: String
        let action: String
        let changes: [String]
        var id: Double { row }
    }
    struct Issue: Decodable, Hashable {
        let row: Double?
        let column: String?
        let message: String
    }
    let ok: Bool
    let rowCount: Double
    let created: Double
    let updated: Double
    let unchanged: Double
    let rows: [Row]
    let issues: [Issue]
    let issuesCapped: Bool
}

nonisolated struct ImportRun: Decodable, Identifiable {
    let id: ConvexID
    let fileName: String?
    let actorName: String
    let rowCount: Double
    let created: Double
    let updated: Double
    let unchanged: Double
    let createdAt: Double
}

nonisolated struct ReportFilters: Codable, Hashable {
    var includeArchived: Bool?
    var assetStatus: AssetStatus?
    var warrantyWithinDays: Int?
    var locationId: ConvexID?
}

nonisolated enum ReportFamily: String, CaseIterable, Identifiable, Codable {
    case assets, custody, stock, discovery, reliability, financial
    var id: String { rawValue }
    var label: String {
        switch self {
        case .assets: "Asset inventory"
        case .custody: "Custody and acknowledgments"
        case .stock: "Stock balances"
        case .discovery: "Discovery queue"
        case .reliability: "Reliability reviews"
        case .financial: "Financial forecast"
        }
    }
}

nonisolated struct ReportResult: Decodable {
    let title: String
    let headers: [String]
    let rows: [[String]]
    let summary: [String]
    let capped: Bool
}

nonisolated struct SavedReport: Decodable, Identifiable {
    let id: ConvexID
    let name: String
    let family: ReportFamily
    let filters: ReportFilters
    let updatedAt: Double
}

nonisolated struct ExportedDocument: Decodable {
    let filename: String
    let contentType: String
    let body: String
}

// MARK: - Security

nonisolated struct MySecurity: Decodable {
    struct Passkey: Decodable, Identifiable {
        let id: ConvexID
        let nickname: String
        let createdAt: Double
        let lastUsedAt: Double?
        let backedUp: Bool
    }
    let passwordUser: Bool
    let email: String?
    /// When the sign-in email was confirmed; nil if never (or on older servers).
    let emailVerifiedAt: Double?
    let passwordSetAt: Double?
    let lastSignInAt: Double?
    let totpEnabledAt: Double?
    let recoveryCodesLeft: Double
    let passkeys: [Passkey]
}

nonisolated struct SecurityActivity: Decodable, Identifiable {
    let id: ConvexID
    let action: String
    let createdAt: Double
    let method: String?
    let byAdmin: Bool
}

nonisolated struct TotpStart: Decodable { let secret: String; let otpauthUrl: String }

nonisolated struct CodeResult: Decodable {
    let status: String
    let retryAt: Double?
    let recoveryCodes: [String]
}

// MARK: - Admin

nonisolated enum RoleKey: String, CaseIterable, Identifiable, Codable {
    case admin, manager, tech, inventory, viewer
    var id: String { rawValue }
    var label: String { rawValue.capitalized }
}

nonisolated struct CompanyUser: Decodable, Identifiable {
    struct Role: Decodable, Hashable { let key: String; let source: String }
    struct Place: Decodable, Hashable { let id: ConvexID; let name: String; let path: String }

    let id: ConvexID
    let displayName: String
    let email: String?
    let lifecycle: String
    let accountEnabled: Bool
    let isOwner: Bool
    let hasPassword: Bool
    let invitePending: Bool
    let fromDirectory: Bool
    let customName: Bool
    let directoryDisplayName: String?
    let roles: [Role]
    let locationScope: [Place]
}

nonisolated struct CompanyUsers: Decodable {
    let users: [CompanyUser]
    let passwordEnabled: Bool
    let emailReady: Bool
}

nonisolated struct CompanyUserDetail: Decodable {
    let user: CompanyUser
    let passwordEnabled: Bool
    let emailReady: Bool
}

nonisolated struct RoleInfo: Decodable, Identifiable {
    let key: String
    let name: String
    let description: String
    let permissions: [String]
    var id: String { key }
}

nonisolated struct GroupMapping: Decodable, Identifiable {
    let id: ConvexID
    let entraGroupObjectId: String
    let roleKey: String?
    let roleName: String
    let displayLabel: String?
}

nonisolated struct GroupMappings: Decodable { let mappings: [GroupMapping] }

nonisolated struct AlertRules: Decodable {
    struct Rule: Decodable, Identifiable {
        let key: String
        let label: String
        let description: String
        var enabled: Bool
        var severity: String
        var email: Bool
        var teams: Bool
        var push: Bool
        var id: String { key }
    }
    struct Teams: Decodable {
        let enabled: Bool
        let configured: Bool?
        let last4: String?
    }
    let teams: Teams?
    let defaultReorderPoint: Double?
    let rules: [Rule]
}

nonisolated struct AuditEvent: Decodable, Identifiable {
    let id: ConvexID
    let action: String
    let entityTable: String
    let actorName: String
    let createdAt: Double
    let detail: String
}

nonisolated struct EntraSettings: Decodable {
    let source: String
    let tenantId: String?
    let clientId: String?
    let authority: String
    let scopes: [String]
    let clientSecretConfigured: Bool
    let clientSecretLast4: String?
    let redirectUris: [String]
    let problem: String?
}

nonisolated struct DiscoverySettings: Decodable {
    struct Intune: Decodable {
        let enabled: Bool
        let credentialSource: String
        let directoryId: String?
        let clientId: String?
        let clientSecretConfigured: Bool
        let clientSecretLast4: String?
        let problem: String?
    }
    struct Datto: Decodable {
        let enabled: Bool
        let apiUrl: String?
        let apiKeyConfigured: Bool
        let apiKeyLast4: String?
        let apiSecretConfigured: Bool
        let apiSecretLast4: String?
        let problem: String?
    }
    let intune: Intune
    let datto: Datto
}

/// Jamf Pro, Kandji and Google Workspace settings (`deviceSources:getSettings`).
nonisolated struct DeviceSourceSettings: Decodable {
    struct Source: Decodable, Identifiable {
        let provider: String
        let label: String
        let enabled: Bool
        let entitled: Bool
        let fields: [String: String?]
        let secretConfigured: Bool
        let secretLast4: String?
        let problem: String?
        var id: String { provider }

        func field(_ key: String) -> String { (fields[key] ?? nil) ?? "" }

        /// The form fields for this provider: (key, label, placeholder).
        var formFields: [(key: String, label: String, placeholder: String)] {
            switch provider {
            case "jamf": [("baseUrl", "Jamf Pro URL", "https://yourco.jamfcloud.com"), ("clientId", "API client ID", "")]
            case "kandji": [("apiUrl", "API URL", "https://yourco.api.kandji.io")]
            default: [
                ("customerId", "Customer ID", "my_customer"),
                ("adminEmail", "Admin email to act as", "admin@yourco.com"),
                ("serviceAccountEmail", "Service account email", "nidus@project.iam.gserviceaccount.com"),
            ]
            }
        }

        var secretLabel: String {
            switch provider {
            case "jamf": "Client secret"
            case "kandji": "API token"
            default: "Service account JSON key"
            }
        }

        var help: String {
            switch provider {
            case "jamf": "In Jamf Pro, Settings → API roles and clients: a role with Read Computers and Read Mobile Devices, and a client using it."
            case "kandji": "In Kandji, Settings → Access → API token, with device list access."
            default: "A service account with domain-wide delegation for the scope admin.directory.device.chromeos.readonly. Chromebooks only."
            }
        }
    }
    let settings: [Source]
}

nonisolated struct FreshdeskSettings: Decodable {
    struct LastSync: Decodable { let status: String; let startedAt: Double; let error: String? }
    let enabled: Bool
    let domain: String?
    let assetTagField: String?
    let apiKeyConfigured: Bool
    let apiKeyLast4: String?
    let webhookSecretConfigured: Bool
    let webhookSecretLast4: String?
    let problem: String?
    let lastSync: LastSync?
}

nonisolated struct DirectoryStatus: Decodable {
    struct Settings: Decodable {
        let syncEnabled: Bool
        let includeGuests: Bool
        let syncCostCenter: Bool
        let allowEditing: Bool
        let hideUnlicensed: Bool
    }
    struct Counts: Decodable {
        let total, active, disabled, departed, guests, unlicensed: Double
    }
    let settings: Settings
    let blocker: String?
    let counts: Counts
}

nonisolated struct FeatureRequest: Decodable, Identifiable {
    let id: ConvexID
    let title: String
    let status: String
    let voteCount: Double
    let operatorNote: String?
    let votedByUs: Bool
    let ourNote: String?
    let createdByUs: Bool
}

nonisolated struct FeatureRequests: Decodable {
    let ours: [FeatureRequest]
    let popular: [FeatureRequest]
}

nonisolated struct OwnerRecoveryStatus: Decodable {
    struct Person: Decodable, Identifiable, Hashable { let id: ConvexID; let displayName: String; let email: String? }
    struct Recovery: Decodable {
        let passwordSet: Bool
        let totpEnrolled: Bool
        let ready: Bool
        let disabledAt: Double?
        let email: String?
    }
    let slug: String
    let isOwner: Bool
    let canClaim: Bool
    let owner: Person?
    let recovery: Recovery
    let transferCandidates: [Person]
}

nonisolated struct DirectoryPersonDetail: Decodable {
    struct Person: Decodable {
        struct Manager: Decodable { let id: ConvexID; let displayName: String }
        let id: ConvexID
        let displayName: String
        let mail: String?
        let userPrincipalName: String?
        let jobTitle: String?
        let department: String?
        let officeLocation: String?
        let costCenter: String?
        let status: String
        let employeeId: String?
        let city: String?
        let country: String?
        let accountEnabled: Bool
        let manager: Manager?
        let unlicensed: Bool
    }
    struct Override: Decodable {
        let value: String
        let displayValue: String?
        let editedAt: Double
        let editedBy: String?
        let directoryValue: String?
    }
    struct Report: Decodable, Identifiable { let id: ConvexID; let displayName: String }

    let person: Person
    let directReports: [Report]
    let overrides: [String: Override]
    let canEdit: Bool
    let syncCostCenter: Bool
}

nonisolated struct PeopleStats: Decodable {
    let total, active, offboarding, offboarded, holding: Double
}

// MARK: - Calls

private struct Empty: Encodable {}

extension ConvexClient {
    // Categories
    func category(_ id: ConvexID) async throws -> CategoryDetail {
        struct A: Encodable { let categoryId: ConvexID }
        return try await query("categories:get", A(categoryId: id))
    }

    func allCategories() async throws -> [Category] {
        struct A: Encodable { let includeArchived = true }
        let r: CategoryList = try await query("categories:list", A())
        return r.categories
    }

    func saveCategory(id: ConvexID?, name: String, kind: CategoryKind, description: String?) async throws {
        struct A: Encodable { let categoryId: ConvexID?; let name: String; let kind: String; let description: String? }
        let args = A(categoryId: id, name: name, kind: kind.rawValue, description: description)
        let _: Ignored = try await mutation(id == nil ? "categories:create" : "categories:update", args)
    }

    func archiveCategory(_ id: ConvexID) async throws {
        struct A: Encodable { let categoryId: ConvexID }
        let _: Ignored = try await mutation("categories:archive", A(categoryId: id))
    }

    func createField(categoryId: ConvexID, key: String, label: String, type: FieldType, required: Bool, allowedValues: [String]?) async throws {
        struct A: Encodable { let categoryId: ConvexID; let key: String; let label: String; let fieldType: String; let required: Bool; let allowedValues: [String]? }
        let _: Ignored = try await mutation("categories:createField", A(categoryId: categoryId, key: key, label: label, fieldType: type.rawValue, required: required, allowedValues: allowedValues))
    }

    func archiveField(_ id: ConvexID) async throws {
        struct A: Encodable { let fieldId: ConvexID }
        let _: Ignored = try await mutation("categories:archiveField", A(fieldId: id))
    }

    // Locations
    func allLocations() async throws -> [Location] {
        struct A: Encodable { let includeArchived = true }
        let r: LocationList = try await query("locations:list", A())
        return r.locations
    }

    /// `address`: nil keeps it, "" clears it.
    func saveLocation(id: ConvexID?, name: String, kind: String, kindLabel: String?, parentId: ConvexID?, code: String?, extraFields: [ExtraField], address: String?) async throws {
        struct A: Encodable { let locationId: ConvexID?; let name: String; let kind: String; let kindLabel: String?; let parentId: ConvexID?; let code: String?; let extraFields: [ExtraField]; let address: String? }
        let args = A(locationId: id, name: name, kind: kind, kindLabel: kindLabel, parentId: parentId, code: code, extraFields: extraFields, address: address)
        let _: Ignored = try await mutation(id == nil ? "locations:create" : "locations:update", args)
    }

    func archiveLocation(_ id: ConvexID) async throws {
        struct A: Encodable { let locationId: ConvexID }
        let _: Ignored = try await mutation("locations:archive", A(locationId: id))
    }

    // Stock admin
    func createStockItem(
        sku: String,
        name: String,
        unit: String?,
        description: String?,
        categoryId: ConvexID?,
        reorderPoint: Int?,
        condition: AssetCondition?,
        unitCostMinor: Double? = nil,
        unitCurrency: String? = nil
    ) async throws -> ConvexID {
        struct A: Encodable {
            let sku: String
            let name: String
            let unit: String?
            let description: String?
            let categoryId: ConvexID?
            let reorderPoint: Int?
            let condition: AssetCondition?
            let unitCostMinor: Double?
            let unitCurrency: String?
        }
        struct R: Decodable { let stockItemId: ConvexID }
        let r: R = try await mutation(
            "stock:create",
            A(
                sku: sku,
                name: name,
                unit: unit,
                description: description,
                categoryId: categoryId,
                reorderPoint: reorderPoint,
                condition: condition,
                unitCostMinor: unitCostMinor,
                unitCurrency: unitCurrency
            )
        )
        return r.stockItemId
    }

    func updateStockItem(_ id: ConvexID, name: String, unit: String?, description: String?, categoryId: ConvexID?, condition: AssetCondition?, extraFields: [ExtraField]) async throws {
        struct A: Encodable { let stockItemId: ConvexID; let name: String; let unit: String?; let description: String?; let categoryId: ConvexID?; let condition: AssetCondition?; let extraFields: [ExtraField] }
        let _: Ignored = try await mutation("stock:update", A(stockItemId: id, name: name, unit: unit, description: description, categoryId: categoryId, condition: condition, extraFields: extraFields))
    }

    func setReorderPoint(_ id: ConvexID, _ value: Int?) async throws {
        struct A: Encodable { let stockItemId: ConvexID; let reorderPoint: Nullable<Int> }
        let _: Ignored = try await mutation("stock:setReorderPoint", A(stockItemId: id, reorderPoint: Nullable(value)))
    }

    func setDefaultReorderPoint(_ value: Int?) async throws {
        struct A: Encodable { let reorderPoint: Nullable<Int> }
        let _: Ignored = try await mutation("stock:setDefaultReorderPoint", A(reorderPoint: Nullable(value)))
    }

    func archiveStock(_ id: ConvexID, writeOff: Bool) async throws {
        struct A: Encodable { let stockItemId: ConvexID; let writeOffRemaining: Bool }
        let _: Ignored = try await mutation("stock:archive", A(stockItemId: id, writeOffRemaining: writeOff))
    }

    func restoreStock(_ id: ConvexID) async throws {
        struct A: Encodable { let stockItemId: ConvexID }
        let _: Ignored = try await mutation("stock:restore", A(stockItemId: id))
    }

    func countSessions() async throws -> [CountSessionRow] {
        struct R: Decodable { let sessions: [CountSessionRow] }
        let r: R = try await query("counts:list")
        return r.sessions
    }

    func discrepancies(status: String) async throws -> [Discrepancy] {
        struct A: Encodable { let status: String }
        struct R: Decodable { let discrepancies: [Discrepancy] }
        let r: R = try await query("discrepancies:list", A(status: status))
        return r.discrepancies
    }

    func resolveDiscrepancy(_ id: ConvexID, adjust: Bool) async throws {
        struct A: Encodable { let discrepancyId: ConvexID; let decision: String }
        let _: Ignored = try await mutation("discrepancies:resolve", A(discrepancyId: id, decision: adjust ? "adjust" : "dismiss"))
    }

    func operations() async throws -> OperationsLog { try await query("operations:list") }

    // Asset extras
    func deviceLink(_ kind: String, assetId: ConvexID) async throws -> DeviceLink {
        struct A: Encodable { let assetId: ConvexID }
        return try await query("discovery:\(kind)", A(assetId: assetId))
    }

    func intuneSuggestion(_ assetId: ConvexID) async throws -> IntuneSuggestion {
        struct A: Encodable { let assetId: ConvexID }
        return try await query("custody:intuneSuggestion", A(assetId: assetId))
    }

    func assignFromIntune(_ assetId: ConvexID, userId: ConvexID?, personId: ConvexID?) async throws {
        struct A: Encodable { let assetId: ConvexID; let assigneeId: ConvexID?; let assigneePersonId: ConvexID?; let acceptIntuneSuggestion = true }
        let _: Ignored = try await mutation("custody:assign", A(assetId: assetId, assigneeId: userId, assigneePersonId: userId == nil ? personId : nil))
    }

    func purgeAsset(_ id: ConvexID) async throws {
        struct A: Encodable { let assetId: ConvexID }
        let _: Ignored = try await mutation("assets:purge", A(assetId: id))
    }

    func assetTickets(_ id: ConvexID) async throws -> AssetTickets {
        struct A: Encodable { let assetId: ConvexID }
        return try await query("support:forAsset", A(assetId: id))
    }

    func restoreNotification(_ id: ConvexID) async throws {
        struct A: Encodable { let notificationId: ConvexID }
        let _: Ignored = try await mutation("notifications:restore", A(notificationId: id))
    }

    // Support
    func supportOverview() async throws -> SupportOverview { try await query("support:overview") }

    func classify(_ ticketId: ConvexID, _ classification: TicketClassification) async throws {
        struct A: Encodable { let ticketId: ConvexID; let classification: String }
        let _: Ignored = try await mutation("support:classify", A(ticketId: ticketId, classification: classification.rawValue))
    }

    func decideReview(_ id: ConvexID, recommend: Bool) async throws {
        struct A: Encodable { let reviewId: ConvexID }
        let _: Ignored = try await mutation(recommend ? "support:recommendReplacement" : "support:dismissReview", A(reviewId: id))
    }

    func linkTicket(ticket: String, subject: String?, assetTag: String) async throws {
        struct A: Encodable { let freshdeskTicketId: String; let subject: String?; let assetTag: String }
        let _: Ignored = try await action("support:linkManual", A(freshdeskTicketId: ticket, subject: subject, assetTag: assetTag))
    }

    // Invoices
    func invoices(_ term: String) async throws -> [Invoice] {
        struct A: Encodable { let query: String }
        let r: InvoiceList = try await query("invoices:search", A(query: term))
        return r.invoices
    }

    func invoice(_ id: ConvexID) async throws -> Invoice? {
        struct A: Encodable { let invoiceId: ConvexID }
        return try await query("invoices:get", A(invoiceId: id))
    }

    func invoicesFor(assetId: ConvexID) async throws -> [Invoice] {
        struct A: Encodable { let assetId: ConvexID }
        let r: InvoiceList = try await query("invoices:listForAsset", A(assetId: assetId))
        return r.invoices
    }

    func invoicesFor(stockItemId: ConvexID) async throws -> [Invoice] {
        struct A: Encodable { let stockItemId: ConvexID }
        let r: InvoiceList = try await query("invoices:listForStock", A(stockItemId: stockItemId))
        return r.invoices
    }

    /// Swaps the stored file of an invoice, keeping its links and details.
    func replaceInvoiceFile(_ invoiceId: ConvexID, data: Data, fileName: String, contentType: String) async throws {
        struct Upload: Decodable { let uploadUrl: String }
        struct A: Encodable { let invoiceId: ConvexID; let storageId: String; let fileName: String; let contentType: String }
        struct Result: Decodable { let ok: Bool; let message: String? }
        let upload: Upload = try await mutation("invoices:generateUploadUrl")
        let storageId = try await uploadToStorage(upload.uploadUrl, data: data, contentType: contentType)
        let result: Result = try await mutation("invoices:replaceFile", A(invoiceId: invoiceId, storageId: storageId, fileName: fileName, contentType: contentType))
        guard result.ok else { throw NidusError(message: result.message ?? "The file could not be replaced.") }
    }

    /// Uploads an invoice and links it. Throws the server's message when it refuses
    /// (for example, the file and the number are already on file as different invoices).
    /// Returns what happened, worded like the web (`invoiceSaveMessage`).
    @discardableResult
    func uploadInvoice(_ data: Data, fileName: String, contentType: String, number: String?, assetId: ConvexID?, stockItemId: ConvexID?) async throws -> String {
        struct Upload: Decodable { let uploadUrl: String }
        struct A: Encodable { let storageId: String; let fileName: String; let contentType: String; let invoiceNumber: String?; let assetId: ConvexID?; let stockItemId: ConvexID? }
        struct Saved: Decodable {
            let ok: Bool
            let message: String?
            let reused: Bool?
            let linked: Bool?
            let alreadyLinked: Bool?
            let invoiceNumber: String?
        }
        let upload: Upload = try await mutation("invoices:generateUploadUrl")
        let storageId = try await uploadToStorage(upload.uploadUrl, data: data, contentType: contentType)
        let saved: Saved = try await mutation("invoices:save", A(storageId: storageId, fileName: fileName, contentType: contentType, invoiceNumber: number, assetId: assetId, stockItemId: stockItemId))
        guard saved.ok else { throw NidusError(message: saved.message ?? "The invoice could not be saved.") }
        let label = saved.invoiceNumber.map { "Invoice \($0)" } ?? "That invoice"
        let subject = stockItemId != nil ? "stock item" : "asset"
        if saved.alreadyLinked == true { return "\(label) is already linked to this \(subject)." }
        if saved.reused == true {
            return saved.linked == true ? "\(label) was already on file, so it was linked instead of stored again." : "\(label) was already on file."
        }
        return saved.linked == true ? "\(label) was saved and linked." : "\(label) was saved."
    }

    /// The newest read of an invoice (cloud or on-device) with matches against what the company already has.
    func invoiceRead(_ invoiceId: ConvexID) async throws -> InvoiceReadState? {
        struct A: Encodable { let invoiceId: ConvexID }
        return try await query("invoiceImport:latest", A(invoiceId: invoiceId))
    }

    /// Starts a read with the company's own AI key (Administration → AI). The result lands on `invoiceRead`.
    func startInvoiceRead(_ invoiceId: ConvexID) async throws {
        struct A: Encodable { let invoiceId: ConvexID }
        let _: Ignored = try await mutation("invoiceImport:start", A(invoiceId: invoiceId))
    }

    /// Saves a read done on this device with Apple's on-device model, for review.
    func saveDeviceInvoiceRead(_ invoiceId: ConvexID, read: DeviceInvoiceRead) async throws {
        struct A: Encodable { let invoiceId: ConvexID; let readBy: String; let read: DeviceInvoiceRead }
        let _: Ignored = try await mutation("invoiceImport:saveDeviceRead", A(invoiceId: invoiceId, readBy: OnDeviceInvoiceReader.readBy, read: read))
    }

    func markInvoiceReadApplied(_ extractionId: ConvexID, assets: Int, linked: Int, stockLines: Int) async throws {
        struct Summary: Encodable { let assets: Int; let linked: Int; let stockLines: Int }
        struct A: Encodable { let extractionId: ConvexID; let summaryJson: String }
        let json = String(decoding: try JSONEncoder().encode(Summary(assets: assets, linked: linked, stockLines: stockLines)), as: UTF8.self)
        let _: Ignored = try await mutation("invoiceImport:markApplied", A(extractionId: extractionId, summaryJson: json))
    }

    /// Sets the invoice's amount, date and vendor; nil clears a field (all four are sent).
    func setInvoiceDetails(_ invoiceId: ConvexID, amountMinor: Double?, currency: String?, invoiceDate: Double?, vendor: String?) async throws {
        struct A: Encodable {
            let invoiceId: ConvexID; let amountMinor: Double?; let currency: String?; let invoiceDate: Double?; let vendor: String?
            func encode(to encoder: Encoder) throws {
                enum K: String, CodingKey { case invoiceId, amountMinor, currency, invoiceDate, vendor }
                var c = encoder.container(keyedBy: K.self)
                try c.encode(invoiceId, forKey: .invoiceId)
                try c.encode(amountMinor, forKey: .amountMinor)
                try c.encode(currency, forKey: .currency)
                try c.encode(invoiceDate, forKey: .invoiceDate)
                try c.encode(vendor, forKey: .vendor)
            }
        }
        let _: Ignored = try await mutation("invoices:setDetails", A(invoiceId: invoiceId, amountMinor: amountMinor, currency: currency, invoiceDate: invoiceDate, vendor: vendor))
    }

    /// A new stock item from an invoice line, with its unit cost when known.
    func createStockItem(sku: String, name: String, categoryId: ConvexID?, unitCostMinor: Double?, unitCurrency: String?) async throws -> ConvexID {
        struct A: Encodable { let sku: String; let name: String; let categoryId: ConvexID?; let unitCostMinor: Double?; let unitCurrency: String? }
        struct R: Decodable { let stockItemId: ConvexID }
        let r: R = try await mutation("stock:create", A(sku: sku, name: name, categoryId: categoryId, unitCostMinor: unitCostMinor, unitCurrency: unitCurrency))
        return r.stockItemId
    }

    func setStockUnitCost(_ stockItemId: ConvexID, unitCostMinor: Double, unitCurrency: String) async throws {
        struct A: Encodable { let stockItemId: ConvexID; let unitCostMinor: Double; let unitCurrency: String }
        let _: Ignored = try await mutation("stock:setUnitCost", A(stockItemId: stockItemId, unitCostMinor: unitCostMinor, unitCurrency: unitCurrency))
    }

    func linkInvoice(_ id: ConvexID, assetId: ConvexID? = nil, stockItemId: ConvexID? = nil, unlink: Bool = false) async throws {
        struct A: Encodable { let invoiceId: ConvexID; let assetId: ConvexID?; let stockItemId: ConvexID? }
        let _: Ignored = try await mutation(unlink ? "invoices:unlink" : "invoices:link", A(invoiceId: id, assetId: assetId, stockItemId: stockItemId))
    }

    /// POSTs bytes to a Convex upload URL and returns the storage id.
    func uploadToStorage(_ uploadUrl: String, data: Data, contentType: String) async throws -> String {
        struct Stored: Decodable { let storageId: String }
        guard let url = URL(string: uploadUrl) else { throw NidusError(message: "Upload failed.") }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue(contentType, forHTTPHeaderField: "content-type")
        let body: Data
        let response: URLResponse
        do {
            (body, response) = try await AuthClient.session.upload(for: request, from: data)
        } catch {
            throw NidusError.network
        }
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              let stored = try? JSONDecoder().decode(Stored.self, from: body)
        else { throw NidusError(message: "The file did not upload. Try again.") }
        return stored.storageId
    }

    // Discovery
    func discoveryQueue(_ bucket: DiscoveryBucket, search: String) async throws -> DiscoveryQueue {
        struct A: Encodable { let bucket: String; let search: String? }
        return try await query("discovery:queue", A(bucket: bucket.rawValue, search: search.nilIfBlank))
    }

    func decide(_ candidateId: ConvexID, decision: String, categoryId: ConvexID? = nil, assetTag: String? = nil, assetId: ConvexID? = nil) async throws {
        struct A: Encodable { let candidateId: ConvexID; let decision: String; let categoryId: ConvexID?; let assetTag: String?; let assetId: ConvexID? }
        let _: Ignored = try await mutation("discovery:decide", A(candidateId: candidateId, decision: decision, categoryId: categoryId, assetTag: assetTag, assetId: assetId))
    }

    func reopenCandidate(_ id: ConvexID) async throws {
        struct A: Encodable { let candidateId: ConvexID }
        let _: Ignored = try await mutation("discovery:reopen", A(candidateId: id))
    }

    func loadDiscoverySample() async throws {
        let _: Ignored = try await mutation("discovery:loadSample")
    }

    func syncDiscovery(_ provider: String) async throws {
        struct A: Encodable { let provider: String }
        let _: Ignored = try await mutation("discovery:syncNow", A(provider: provider))
    }

    // Exports and imports
    func exportJobs() async throws -> [ExportJob] {
        let r: ExportJobs = try await query("dataExports:listMine")
        return r.jobs
    }

    func startExport(kind: String, includeArchived: Bool, status: AssetStatus?) async throws {
        struct A: Encodable { let kind: String; let includeArchived: Bool; let assetStatus: AssetStatus? }
        let _: Ignored = try await mutation("dataExports:start", A(kind: kind, includeArchived: includeArchived, assetStatus: status))
    }

    func previewImport(stock: Bool, csv: String, fileName: String) async throws -> ImportPreview {
        struct A: Encodable { let csv: String; let fileName: String }
        return try await query(stock ? "imports:previewStock" : "imports:previewAssets", A(csv: csv, fileName: fileName))
    }

    func commitImport(stock: Bool, csv: String, fileName: String) async throws -> ImportPreview {
        struct A: Encodable { let csv: String; let fileName: String }
        return try await mutation(stock ? "imports:commitStock" : "imports:commitAssets", A(csv: csv, fileName: fileName))
    }

    func recentImports(stock: Bool) async throws -> [ImportRun] {
        struct A: Encodable { let kind: String }
        struct R: Decodable { let runs: [ImportRun] }
        let r: R = try await query("imports:recent", A(kind: stock ? "stock" : "assets"))
        return r.runs
    }

    // Reports
    func runReport(_ family: ReportFamily, _ filters: ReportFilters) async throws -> ReportResult {
        struct A: Encodable { let family: ReportFamily; let filters: ReportFilters }
        return try await query("reporting:run", A(family: family, filters: filters))
    }

    func exportReport(_ family: ReportFamily, _ filters: ReportFilters, pdf: Bool) async throws -> ExportedDocument {
        struct A: Encodable { let family: ReportFamily; let filters: ReportFilters; let format: String }
        return try await query("reporting:exportDocument", A(family: family, filters: filters, format: pdf ? "pdf" : "excel"))
    }

    func savedReports() async throws -> [SavedReport] {
        struct R: Decodable { let saved: [SavedReport] }
        let r: R = try await query("reporting:listSaved")
        return r.saved
    }

    func saveReport(id: ConvexID?, name: String, family: ReportFamily, filters: ReportFilters) async throws {
        struct A: Encodable { let savedId: ConvexID?; let name: String; let family: ReportFamily; let filters: ReportFilters }
        let _: Ignored = try await mutation("reporting:save", A(savedId: id, name: name, family: family, filters: filters))
    }

    func removeSavedReport(_ id: ConvexID) async throws {
        struct A: Encodable { let savedId: ConvexID }
        let _: Ignored = try await mutation("reporting:removeSaved", A(savedId: id))
    }

    // Security
    func mySecurity() async throws -> MySecurity { try await query("account:getMySecurity") }
    func myActivity() async throws -> [SecurityActivity] { try await query("account:myRecentActivity") }
    func beginTotp() async throws -> TotpStart { try await mutation("account:beginTotpEnrollment") }

    func totpCode(_ name: String, code: String) async throws -> CodeResult {
        struct A: Encodable { let code: String }
        return try await mutation("account:\(name)", A(code: code))
    }

    func renamePasskey(_ id: ConvexID, _ nickname: String) async throws {
        struct A: Encodable { let passkeyId: ConvexID; let nickname: String }
        let _: Ignored = try await mutation("account:renamePasskey", A(passkeyId: id, nickname: nickname))
    }

    func removePasskey(_ id: ConvexID) async throws {
        struct A: Encodable { let passkeyId: ConvexID }
        let _: Ignored = try await mutation("account:removePasskey", A(passkeyId: id))
    }

    // People and directory
    func peopleStats() async throws -> PeopleStats { try await query("people:stats") }

    func directoryPerson(_ id: ConvexID) async throws -> DirectoryPersonDetail {
        struct A: Encodable { let personId: ConvexID }
        return try await query("directory:getPerson", A(personId: id))
    }

    func editDirectoryField(_ personId: ConvexID, field: String, value: String?) async throws {
        if let value {
            struct A: Encodable { let personId: ConvexID; let field: String; let value: String }
            let _: Ignored = try await mutation("directory:editPerson", A(personId: personId, field: field, value: value))
        } else {
            struct A: Encodable { let personId: ConvexID; let field: String }
            let _: Ignored = try await mutation("directory:resetField", A(personId: personId, field: field))
        }
    }

    func searchDirectory(_ term: String) async throws -> [DirectoryPersonDetail.Report] {
        struct A: Encodable { let search: String }
        return try await query("directory:searchPeople", A(search: term))
    }

    func setLifecycle(_ userId: ConvexID, _ lifecycle: String) async throws {
        struct A: Encodable { let userId: ConvexID; let lifecycle: String }
        let _: Ignored = try await mutation("people:setLifecycle", A(userId: userId, lifecycle: lifecycle))
    }

    // Admin: users, roles, groups
    func companyUsers() async throws -> CompanyUsers { try await query("companyUsers:listUsers") }

    func companyUser(_ id: ConvexID) async throws -> CompanyUserDetail {
        struct A: Encodable { let userId: ConvexID }
        return try await query("companyUsers:getUser", A(userId: id))
    }

    func createUser(name: String, email: String, password: String?, role: RoleKey) async throws {
        struct A: Encodable { let displayName: String; let email: String; let password: String?; let roleKey: String }
        let _: Ignored = try await mutation("companyUsers:createUser", A(displayName: name, email: email, password: password, roleKey: role.rawValue))
    }

    func setUserRole(_ id: ConvexID, _ role: RoleKey) async throws {
        struct A: Encodable { let userId: ConvexID; let roleKey: String }
        let _: Ignored = try await mutation("companyUsers:setUserRole", A(userId: id, roleKey: role.rawValue))
    }

    func setUserName(_ id: ConvexID, _ name: String?) async throws {
        struct A: Encodable { let userId: ConvexID; let displayName: Nullable<String> }
        let _: Ignored = try await mutation("companyUsers:setUserDisplayName", A(userId: id, displayName: Nullable(name)))
    }

    func setUserScope(_ id: ConvexID, _ locationIds: [ConvexID]) async throws {
        struct A: Encodable { let userId: ConvexID; let locationIds: [ConvexID] }
        let _: Ignored = try await mutation("companyUsers:setLocationScope", A(userId: id, locationIds: locationIds))
    }

    func resetUserPassword(_ id: ConvexID, _ password: String) async throws {
        struct A: Encodable { let userId: ConvexID; let password: String }
        let _: Ignored = try await mutation("companyUsers:resetUserPassword", A(userId: id, password: password))
    }

    func sendResetLink(_ id: ConvexID) async throws -> String {
        struct A: Encodable { let userId: ConvexID }
        struct R: Decodable { let email: String; let kind: String }
        let r: R = try await mutation("passwordReset:sendCompanyResetLink", A(userId: id))
        return r.kind == "invite" ? "Invite sent to \(r.email)." : "Reset link sent to \(r.email)."
    }

    func roleCatalog() async throws -> [RoleInfo] { try await query("authz:listRoleCatalog") }

    func groupMappings() async throws -> [GroupMapping] {
        let r: GroupMappings = try await query("authz:listGroupMappings")
        return r.mappings
    }

    func saveGroupMapping(groupId: String, role: RoleKey, label: String?) async throws {
        struct A: Encodable { let entraGroupObjectId: String; let roleKey: String; let displayLabel: String? }
        let _: Ignored = try await mutation("authz:upsertGroupMapping", A(entraGroupObjectId: groupId, roleKey: role.rawValue, displayLabel: label))
    }

    func removeGroupMapping(_ id: ConvexID) async throws {
        struct A: Encodable { let mappingId: ConvexID }
        let _: Ignored = try await mutation("authz:removeGroupMapping", A(mappingId: id))
    }

    // Admin: alerts, audit
    func alertRules() async throws -> AlertRules { try await query("alerts:listRules") }

    func updateAlertRule(_ rule: AlertRules.Rule) async throws {
        struct A: Encodable { let key: String; let enabled: Bool; let severity: String; let email: Bool; let teams: Bool; let push: Bool }
        let _: Ignored = try await mutation("alerts:updateRule", A(key: rule.key, enabled: rule.enabled, severity: rule.severity, email: rule.email, teams: rule.teams, push: rule.push))
    }

    func updateTeams(enabled: Bool, webhookUrl: String) async throws {
        struct A: Encodable { let enabled: Bool; let webhookUrl: String }
        let _: Ignored = try await mutation("alerts:updateTeams", A(enabled: enabled, webhookUrl: webhookUrl))
    }

    func evaluateAlerts() async throws { let _: Ignored = try await mutation("alerts:evaluateNow") }

    func auditLog() async throws -> [AuditEvent] {
        struct R: Decodable { let events: [AuditEvent] }
        let r: R = try await query("reporting:listAudit")
        return r.events
    }

    // Admin: branding
    func updateBranding(name: String, brandName: String, primary: String, accent: String) async throws {
        struct A: Encodable { let name: String; let brandName: String; let primaryColor: String; let accentColor: String }
        let _: Ignored = try await mutation("tenants:updateBranding", A(name: name, brandName: brandName, primaryColor: primary, accentColor: accent))
    }

    func uploadLogo(_ data: Data, contentType: String) async throws {
        struct Upload: Decodable { let uploadUrl: String }
        struct A: Encodable { let storageId: String }
        let upload: Upload = try await mutation("tenants:generateLogoUploadUrl")
        let id = try await uploadToStorage(upload.uploadUrl, data: data, contentType: contentType)
        let _: Ignored = try await mutation("tenants:setLogo", A(storageId: id))
    }

    func removeLogo() async throws { let _: Ignored = try await mutation("tenants:removeLogo") }

    func setLogoBackground(_ hex: String?) async throws {
        struct A: Encodable { let color: Nullable<String> }
        let _: Ignored = try await mutation("tenants:setLogoBackground", A(color: Nullable(hex)))
    }

    // Admin: Entra, integrations, directory
    func entraSettings() async throws -> EntraSettings { try await query("entraConfig:getSettings") }

    func saveEntra(tenantId: String, clientId: String, clientSecret: String?) async throws {
        struct A: Encodable { let tenantId: String; let clientId: String; let clientSecret: String? }
        let _: Ignored = try await mutation("entraConfig:updateSettings", A(tenantId: tenantId, clientId: clientId, clientSecret: clientSecret))
    }

    func discoverySettings() async throws -> DiscoverySettings { try await query("discovery:getSettings") }

    func saveIntune(enabled: Bool, custom: Bool, directoryId: String?, clientId: String?, clientSecret: String?) async throws {
        struct A: Encodable { let enabled: Bool; let credentialSource: String; let directoryId: String?; let clientId: String?; let clientSecret: String? }
        let _: Ignored = try await mutation("discovery:updateIntune", A(enabled: enabled, credentialSource: custom ? "custom" : "entra", directoryId: directoryId, clientId: clientId, clientSecret: clientSecret))
    }

    /// Datto RMM needs only the API URL, API key and API secret key.
    func saveDatto(enabled: Bool, apiUrl: String, apiKey: String?, apiSecret: String?) async throws {
        struct A: Encodable { let enabled: Bool; let apiUrl: String; let apiKey: String?; let apiSecret: String? }
        let _: Ignored = try await mutation("discovery:updateDatto", A(enabled: enabled, apiUrl: apiUrl, apiKey: apiKey, apiSecret: apiSecret))
    }

    func deviceSourceSettings() async throws -> DeviceSourceSettings { try await query("deviceSources:getSettings") }

    /// Jamf Pro, Kandji or Google Workspace. A nil secret keeps the saved one.
    func saveDeviceSource(provider: String, enabled: Bool, fields: [String: String], secret: String?) async throws {
        struct A: Encodable { let provider: String; let enabled: Bool; let fields: [String: String]; let secret: String? }
        let _: Ignored = try await mutation("deviceSources:saveSettings", A(provider: provider, enabled: enabled, fields: fields, secret: secret))
    }

    func freshdeskSettings() async throws -> FreshdeskSettings { try await query("support:getSettings") }

    func saveFreshdesk(enabled: Bool, domain: String, assetTagField: String?, apiKey: String?, webhookSecret: String?) async throws {
        struct A: Encodable { let enabled: Bool; let domain: String; let assetTagField: String?; let apiKey: String?; let webhookSecret: String? }
        let _: Ignored = try await mutation("support:updateSettings", A(enabled: enabled, domain: domain, assetTagField: assetTagField, apiKey: apiKey, webhookSecret: webhookSecret))
    }

    func testFreshdesk() async throws -> String {
        struct R: Decodable { let ok: Bool; let message: String }
        let r: R = try await action("support:testConnection")
        return r.message
    }

    func syncFreshdesk() async throws { let _: Ignored = try await mutation("support:syncNow") }

    func directoryStatus() async throws -> DirectoryStatus { try await query("directory:status") }
    func syncDirectory() async throws { let _: Ignored = try await mutation("directory:syncNow") }

    func updateDirectorySetting(_ key: String, _ value: Bool) async throws {
        let _: Ignored = try await mutation("directory:updateSettings", [key: value])
    }

    // Admin: feature requests, owner recovery
    func featureRequests() async throws -> FeatureRequests { try await query("featureRequests:listForCompany") }

    func submitFeatureRequest(title: String, description: String?) async throws -> String {
        struct A: Encodable { let title: String; let description: String? }
        struct R: Decodable { let outcome: String }
        let r: R = try await mutation("featureRequests:submit", A(title: title, description: description))
        switch r.outcome {
        case "upvoted": return "That request already existed, so we added your vote."
        case "already_voted": return "You already voted for that request."
        default: return "Request sent."
        }
    }

    func vote(_ id: ConvexID, on: Bool) async throws {
        struct A: Encodable { let requestId: ConvexID }
        let _: Ignored = try await mutation(on ? "featureRequests:upvote" : "featureRequests:removeVote", A(requestId: id))
    }

    func ownerRecovery() async throws -> OwnerRecoveryStatus { try await query("ownerRecovery:getStatus") }
    func claimOwnership() async throws { let _: Ignored = try await mutation("ownerRecovery:claim") }

    func transferOwnership(_ userId: ConvexID) async throws {
        struct A: Encodable { let userId: ConvexID }
        let _: Ignored = try await mutation("ownerRecovery:transfer", A(userId: userId))
    }

    func disableOwnerRecovery() async throws { let _: Ignored = try await mutation("ownerRecovery:disable") }
    func beginOwnerTotp() async throws -> TotpStart { try await mutation("ownerRecovery:beginTotpEnrollment") }
}
