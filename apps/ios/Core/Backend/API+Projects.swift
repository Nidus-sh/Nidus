import Foundation

// Projects, mileage, time and vehicles (#86–#96). Shapes mirror
// `packages/convex/convex/{companyModules,projects,mileage,timeEntries,vehicles}.ts`.
// Every module is opt-in per company; `CompanyModules.features` says which are on.

// MARK: - Company modules

nonisolated struct CompanyModules: Decodable, Equatable {
    let features: [String]
    let distanceUnit: String
    let entriesNeedProject: Bool

    func has(_ feature: String) -> Bool { features.contains(feature) }
    var unitShort: String { distanceUnit == "km" ? "km" : "mi" }
}

// MARK: - Projects

nonisolated enum ProjectStatus: String, Codable, CaseIterable, Identifiable {
    case planned, active, onHold = "on_hold", done, cancelled
    var id: String { rawValue }
    var label: String {
        switch self {
        case .planned: "Planned"
        case .active: "Active"
        case .onHold: "On hold"
        case .done: "Done"
        case .cancelled: "Cancelled"
        }
    }
}

nonisolated struct ProjectRow: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let name: String
    let code: String?
    let status: ProjectStatus
    let ownerName: String?
    let startDay: String?
    let dueDay: String?
    let openTasks: Double?
    let isArchived: Bool
}

nonisolated struct ProjectList: Decodable {
    let projects: [ProjectRow]
    let canCreate: Bool
}

nonisolated struct ProjectOption: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let name: String
    let code: String?
    var label: String { code.map { "\(name) (\($0))" } ?? name }
}

nonisolated struct ProjectDetail: Decodable {
    struct Project: Decodable {
        let id: ConvexID
        let name: String
        let code: String?
        let description: String?
        let status: ProjectStatus
        let ownerName: String?
        let startDay: String?
        let dueDay: String?
        let costCenter: String?
        let budgetMinor: Double?
        let budgetCurrency: String?
        let isArchived: Bool
    }
    struct Member: Decodable, Hashable {
        let name: String
    }
    struct Place: Decodable, Identifiable, Hashable {
        let id: ConvexID
        let name: String
        let path: String
    }
    let project: Project
    let members: [Member]
    let locations: [Place]
    let canEdit: Bool
    let features: [String]
}

nonisolated struct ProjectTask: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let title: String
    let notes: String?
    let assigneeName: String?
    let dueDay: String?
    let done: Bool
    let mine: Bool
}

nonisolated struct ProjectTasks: Decodable {
    let tasks: [ProjectTask]
    let canEdit: Bool
}

nonisolated struct MyTask: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let title: String
    let dueDay: String?
    let projectId: ConvexID
    let projectName: String
}

nonisolated struct ProjectLinks: Decodable {
    struct Asset: Decodable, Identifiable {
        var id: ConvexID { linkId }
        let linkId: ConvexID
        let assetId: ConvexID
        let assetTag: String
        let name: String
        let role: String
    }
    struct Stock: Decodable, Identifiable {
        var id: ConvexID { movementId }
        let movementId: ConvexID
        let sku: String
        let name: String
        let quantity: Double
        let unit: String
    }
    struct LinkedInvoice: Decodable, Identifiable {
        var id: ConvexID { linkId }
        let linkId: ConvexID
        let invoiceId: ConvexID
        let invoiceNumber: String?
        let vendor: String?
        let amountMinor: Double?
        let currency: String?
        let fileName: String
    }
    struct LinkedTicket: Decodable, Identifiable {
        var id: ConvexID { linkId }
        let linkId: ConvexID
        let ticketId: ConvexID
        let freshdeskTicketId: String
        let subject: String
        let status: String
        let url: String?
    }
    struct Can: Decodable { let assets: Bool; let invoices: Bool; let tickets: Bool; let stock: Bool }
    let assets: [Asset]
    let stock: [Stock]
    let invoices: [LinkedInvoice]
    let tickets: [LinkedTicket]
    /// What this person may see and link here. Missing on older servers.
    let can: Can?

    private enum CodingKeys: String, CodingKey { case assets, stock, invoices, tickets, can }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        assets = try c.decodeIfPresent([Asset].self, forKey: .assets) ?? []
        stock = try c.decodeIfPresent([Stock].self, forKey: .stock) ?? []
        invoices = try c.decodeIfPresent([LinkedInvoice].self, forKey: .invoices) ?? []
        tickets = try c.decodeIfPresent([LinkedTicket].self, forKey: .tickets) ?? []
        can = try c.decodeIfPresent(Can.self, forKey: .can)
    }
}

// MARK: - Entries (mileage and time)

nonisolated enum EntryStatus: String, Codable {
    case draft, submitted, approved, rejected, paid
    var label: String {
        switch self {
        case .draft: "Draft"
        case .submitted: "Submitted"
        case .approved: "Approved"
        case .rejected: "Rejected"
        case .paid: "Paid"
        }
    }
}

nonisolated struct MileageConfig: Decodable {
    struct Me: Decodable { let userId: ConvexID; let name: String }
    let unit: String
    let entriesNeedProject: Bool
    let approvals: Bool
    let vehicles: Bool
    let projects: Bool
    let canManage: Bool
    let me: Me
}

nonisolated struct Trip: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let day: String
    let driverName: String
    let projectId: ConvexID?
    let projectName: String?
    let vehicleId: ConvexID?
    let vehicleName: String?
    let from: String?
    /// Places between `from` and `to`, in order (missing from older servers).
    let stops: [Stop]?
    /// Distance of each leg when typed per leg: start → each stop → end.
    let legDistances: [Double]?
    let to: String?
    let odometerStart: Double?
    let odometerEnd: Double?
    let roundTrip: Bool
    let distance: Double
    let unit: String
    let purpose: String
    let notes: String?
    let rateMinor: Double?
    let currency: String?
    let reimbursementMinor: Double?
    let expenseMinor: Double?
    let expenseCurrency: String?
    let status: EntryStatus
    let rejectReason: String?

    struct Stop: Decodable, Hashable {
        let locationId: ConvexID?
        let name: String
    }

    /// "Office → Branch → Client": every place in order.
    var route: String {
        ([from] + (stops ?? []).map { Optional($0.name) } + [to])
            .compactMap { $0?.nilIfBlank }
            .joined(separator: " → ")
    }
}

nonisolated struct TripTotals: Decodable {
    struct Money: Decodable, Hashable {
        let currency: String
        let reimbursementMinor: Double
        let expenseMinor: Double
        let countedMinor: Double
    }
    let unit: String
    let trips: Double
    let distance: Double
    let countedDistance: Double
    let money: [Money]
}

nonisolated struct TripList: Decodable {
    let trips: [Trip]
    let totals: TripTotals
}

nonisolated struct TripDetail: Decodable {
    struct File: Decodable, Identifiable {
        let id: ConvexID
        let kind: String
        let fileName: String
        let contentType: String
        let url: String?
    }
    struct Can: Decodable {
        let edit: Bool
        let submit: Bool
        let decide: Bool
        let pay: Bool
    }
    let trip: Trip
    let attachments: [File]
    let can: Can
}

nonisolated struct TripSaved: Decodable {
    let tripId: ConvexID
    let status: EntryStatus
    let warning: String?
    let rateMissing: Bool
}

nonisolated struct TripInput: Codable {
    var day: String
    var projectId: ConvexID?
    var vehicleId: ConvexID?
    var fromLocationId: ConvexID?
    var fromText: String?
    var toLocationId: ConvexID?
    var toText: String?
    /// Places between from and to, in order.
    var stops: [StopInput]?
    /// One distance per leg (stops + 1), instead of `distance`.
    var legDistances: [Double]?
    var distance: Double?
    var odometerStart: Double?
    var odometerEnd: Double?
    var roundTrip: Bool
    var purpose: String
    var notes: String?
    var expenseMinor: Int?
    var expenseCurrency: String?
    var submit: Bool?

    struct StopInput: Codable {
        var locationId: ConvexID?
        var text: String?
    }
}

/// A company location to pick as a trip place (#103).
nonisolated struct TripPlace: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let name: String
    let path: String
    let address: String?
}

nonisolated struct TimeConfig: Decodable {
    let entriesNeedProject: Bool
    let approvals: Bool
    let projects: Bool
    let tasks: Bool
    let canManage: Bool
}

nonisolated struct TimeEntry: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let day: String
    let personName: String
    let projectName: String?
    let taskTitle: String?
    let minutes: Double
    let billable: Bool
    let notes: String?
    let status: EntryStatus
    let editable: Bool
    /// Who it's for and what it's on; sent back unchanged when editing so a manager's edit keeps the owner.
    let userId: ConvexID?
    let personId: ConvexID?
    let projectId: ConvexID?
    let taskId: ConvexID?
}

nonisolated struct TimeList: Decodable {
    struct Totals: Decodable {
        let minutes: Double
        let countedMinutes: Double
        let billableMinutes: Double
    }
    let entries: [TimeEntry]
    let totals: Totals
}

nonisolated struct TimeInput: Codable {
    /// Set to update an entry (`timeEntries:update`); nil creates one.
    var entryId: ConvexID?
    var userId: ConvexID?
    var personId: ConvexID?
    var day: String
    var projectId: ConvexID?
    var taskId: ConvexID?
    var minutes: Int
    var billable: Bool
    var notes: String?
    var submit: Bool?
}

nonisolated struct VehicleRow: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let name: String
    let plate: String?
    let odometer: Double?
    let unit: String
    let serviceDue: Bool
    let isArchived: Bool
}

// MARK: - Formatting

enum Day {
    static let formatter: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = .current
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    static func string(_ date: Date) -> String { formatter.string(from: date) }
    static func date(_ day: String) -> Date? { formatter.date(from: day) }
    static func label(_ day: String?) -> String? {
        guard let day, let date = date(day) else { return nil }
        return date.formatted(date: .abbreviated, time: .omitted)
    }
}

func formatMinor(_ minor: Double, _ currency: String) -> String {
    (minor / 100).formatted(.currency(code: currency))
}

func formatMinutes(_ minutes: Double) -> String {
    let total = Int(minutes.rounded())
    return "\(total / 60):\(String(format: "%02d", total % 60))"
}

/// "1:30", "1.5", "90m", "2h 15m" → minutes, like the web form.
func parseDuration(_ text: String) -> Int? {
    let value = text.trimmingCharacters(in: .whitespaces).lowercased()
    guard !value.isEmpty else { return nil }
    var minutes: Int?
    let parts = value.split(separator: ":")
    if parts.count == 2, let h = Int(parts[0]), let m = Int(parts[1]), m < 60 {
        minutes = h * 60 + m
    } else if value.hasSuffix("m"), !value.contains("h"), let m = Int(value.dropLast().trimmingCharacters(in: .whitespaces)) {
        minutes = m
    } else if value.contains("h") {
        let pieces = value.replacingOccurrences(of: "m", with: "").split(separator: "h").map { $0.trimmingCharacters(in: .whitespaces) }
        if let h = Double(pieces.first ?? "") {
            minutes = Int((h * 60).rounded()) + (pieces.count > 1 ? Int(pieces[1]) ?? 0 : 0)
        }
    } else if let h = Double(value) {
        minutes = Int((h * 60).rounded())
    }
    guard let minutes, minutes > 0, minutes <= 24 * 60 else { return nil }
    return minutes
}

// MARK: - Calls

extension ConvexClient {
    func companyModules() async throws -> CompanyModules {
        try await query("companyModules:mine")
    }

    // Projects
    func projects(search: String?, openOnly: Bool, mine: Bool) async throws -> ProjectList {
        struct A: Encodable { let search: String?; let status: String?; let mine: Bool? }
        return try await query("projects:list", A(search: search?.nilIfBlank, status: openOnly ? "open" : nil, mine: mine ? true : nil))
    }

    func projectOptions() async throws -> [ProjectOption] {
        struct R: Decodable { let options: [ProjectOption] }
        let r: R = try await query("projects:options")
        return r.options
    }

    func project(_ id: ConvexID) async throws -> ProjectDetail {
        struct A: Encodable { let projectId: ConvexID }
        return try await query("projects:get", A(projectId: id))
    }

    func projectLinks(_ id: ConvexID) async throws -> ProjectLinks {
        struct A: Encodable { let projectId: ConvexID }
        return try await query("projects:links", A(projectId: id))
    }

    /// Links an asset to a project (#96: from the asset's page or when handing it out).
    func linkAssetToProject(_ projectId: ConvexID, assetId: ConvexID, role: String = "deployed") async throws {
        struct A: Encodable { let projectId: ConvexID; let kind: String; let targetId: ConvexID; let assetRole: String }
        let _: Ignored = try await mutation("projects:link", A(projectId: projectId, kind: "asset", targetId: assetId, assetRole: role))
    }

    func setProjectStatus(_ id: ConvexID, _ status: ProjectStatus) async throws {
        struct A: Encodable { let projectId: ConvexID; let status: String }
        let _: Ignored = try await mutation("projects:setStatus", A(projectId: id, status: status.rawValue))
    }

    func projectTasks(_ id: ConvexID) async throws -> ProjectTasks {
        struct A: Encodable { let projectId: ConvexID }
        return try await query("projects:tasks", A(projectId: id))
    }

    func addTask(projectId: ConvexID, title: String) async throws {
        struct A: Encodable { let projectId: ConvexID; let title: String }
        let _: Ignored = try await mutation("projects:addTask", A(projectId: projectId, title: title))
    }

    func setTaskDone(_ id: ConvexID, done: Bool) async throws {
        struct A: Encodable { let taskId: ConvexID; let done: Bool }
        let _: Ignored = try await mutation("projects:setTaskDone", A(taskId: id, done: done))
    }

    func myTasks() async throws -> [MyTask] {
        struct R: Decodable { let tasks: [MyTask] }
        let r: R = try await query("projects:myTasks")
        return r.tasks
    }

    // Mileage
    func mileageConfig() async throws -> MileageConfig {
        try await query("mileage:config")
    }

    /// Company locations for trip places, with addresses (#103).
    func tripPlaces() async throws -> [TripPlace] {
        struct R: Decodable { let places: [TripPlace] }
        let r: R = try await query("mileage:places")
        return r.places
    }

    func myTrips(from: String?, to: String?, projectId: ConvexID? = nil) async throws -> TripList {
        struct A: Encodable { let from: String?; let to: String?; let projectId: ConvexID? }
        return try await query("mileage:list", A(from: from, to: to, projectId: projectId))
    }

    func trip(_ id: ConvexID) async throws -> TripDetail {
        struct A: Encodable { let tripId: ConvexID }
        return try await query("mileage:get", A(tripId: id))
    }

    func createTrip(_ input: TripInput) async throws -> TripSaved {
        try await mutation("mileage:create", input)
    }

    func decideTrip(_ id: ConvexID, decision: String) async throws {
        struct A: Encodable { let tripIds: [ConvexID]; let decision: String }
        let _: Ignored = try await mutation("mileage:decide", A(tripIds: [id], decision: decision))
    }

    func deleteTrip(_ id: ConvexID) async throws {
        struct A: Encodable { let tripId: ConvexID }
        let _: Ignored = try await mutation("mileage:remove", A(tripId: id))
    }

    /// Odometer photo (JPEG) or receipt, stored in R2 through the Worker.
    func uploadTripFile(_ data: Data, contentType: String, fileName: String, kind: String, to tripId: ConvexID) async throws {
        struct Upload: Decodable { let uploadUrl: String }
        struct A: Encodable { let tripId: ConvexID; let kind: String }
        struct Record: Encodable { let tripId: ConvexID; let kind: String; let storageId: String; let fileName: String; let contentType: String }
        let upload: Upload = try await mutation("mileage:uploadUrl", A(tripId: tripId, kind: kind))
        let storageId = try await uploadToStorage(upload.uploadUrl, data: data, contentType: contentType)
        let _: Ignored = try await mutation("mileage:recordFile", Record(tripId: tripId, kind: kind, storageId: storageId, fileName: fileName, contentType: contentType))
    }

    func vehicles() async throws -> [VehicleRow] {
        struct R: Decodable { let vehicles: [VehicleRow] }
        let r: R = try await query("vehicles:list")
        return r.vehicles.filter { !$0.isArchived }
    }

    // Time
    func timeConfig() async throws -> TimeConfig {
        try await query("timeEntries:config")
    }

    func myTime(from: String, to: String) async throws -> TimeList {
        struct A: Encodable { let from: String; let to: String }
        return try await query("timeEntries:list", A(from: from, to: to))
    }

    func createTime(_ input: TimeInput) async throws {
        let _: Ignored = try await mutation("timeEntries:create", input)
    }

    func updateTime(_ input: TimeInput) async throws {
        let _: Ignored = try await mutation("timeEntries:update", input)
    }

    func submitTime(_ ids: [ConvexID]) async throws {
        struct A: Encodable { let entryIds: [ConvexID]; let decision = "submit" }
        let _: Ignored = try await mutation("timeEntries:decide", A(entryIds: ids))
    }

    func deleteTime(_ id: ConvexID) async throws {
        struct A: Encodable { let entryId: ConvexID }
        let _: Ignored = try await mutation("timeEntries:remove", A(entryId: id))
    }
}
