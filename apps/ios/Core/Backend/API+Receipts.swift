import Foundation

// Staff receipts (#74) and signing them in person on this device. Shapes mirror
// `packages/convex/convex/receipts.ts`. The person the receipt is for signs on
// this phone, tablet or Mac while the IT person is signed in; IT is recorded as
// the witness and the server emails the person a signed PDF.

nonisolated enum ReceiptStatus: String, Decodable, CaseIterable, Identifiable {
    var id: String { rawValue }

    /// Short name for filters.
    var filterLabel: String {
        switch self {
        case .pending: "Waiting"
        case .signed: "Signed"
        case .declined: "Declined"
        case .revoked: "Revoked"
        case .superseded: "Replaced"
        }
    }

    case pending, signed, declined, revoked, superseded

    var label: String {
        switch self {
        case .pending: "Waiting for signature"
        case .signed: "Signed"
        case .declined: "Declined"
        case .revoked: "Revoked"
        case .superseded: "Replaced"
        }
    }
}

nonisolated struct ReceiptSummary: Decodable, Identifiable, Hashable {
    let id: ConvexID
    let reference: String
    let status: ReceiptStatus
    let recipientName: String
    let lineCount: Double
    let requestedAt: Double
    let signedAt: Double?
    let itemsChanged: Bool?
}

nonisolated struct ReceiptList: Decodable {
    let receipts: [ReceiptSummary]
    /// Company list only: more receipts match than were returned.
    var capped: Bool?
}

/// One frozen line. Assets and stock share the fields the app shows.
nonisolated struct ReceiptLineView: Decodable, Hashable {
    let kind: String
    let name: String
    let assetTag: String?
    let serial: String?
    let sku: String?
    let unit: String?
    let quantity: Double

    var code: String { assetTag ?? sku ?? "" }
    var quantityText: String { kind == "stock" ? "\(quantity.whole) \(unit ?? "")" : quantity.whole }
}

nonisolated struct ReceiptDetail: Decodable {
    struct Change: Decodable, Hashable {
        let index: Double
        let reason: String
    }
    struct Email: Decodable {
        let to: String?
        let delivery: String?
    }
    struct SignedCopy: Decodable {
        let to: String?
        let delivery: String?
    }
    struct Verification: Decodable {
        let intact: Bool
    }

    let id: ConvexID
    let reference: String
    let status: ReceiptStatus
    let recipientName: String
    let lineCount: Double
    let requestedAt: Double
    let signedAt: Double?
    let lines: [ReceiptLineView]
    let note: String?
    let requestedByName: String?
    let signerName: String?
    let signedVia: String?
    let signedEmail: String?
    let witnessedByName: String?
    let declineReason: String?
    let email: Email
    let signedCopy: SignedCopy
    let verification: Verification
    let changes: [Change]
    struct ExtraCopy: Decodable, Hashable {
        let to: String
        let name: String?
        let requestedAt: Double
        let delivery: String
        let byName: String?
    }

    let canDownload: Bool
    let canSendCopy: Bool
    let extraCopies: [ExtraCopy]
    let viewerIsRecipient: Bool
    /// The signed-in person is the recipient and can sign for themselves.
    let canSign: Bool
    let canSignInPerson: Bool
    let canResendSignedCopy: Bool

    var howSigned: String? {
        switch signedVia {
        case "in_person": "In person on \(witnessedByName ?? "IT")'s device"
        case "email_link": "From the link emailed to \(signedEmail ?? "them")"
        case "session": "Signed in to Nidus"
        default: nil
        }
    }
}

nonisolated struct ReceiptCandidates: Decodable {
    struct Asset: Decodable, Identifiable, Hashable {
        struct OnReceipt: Decodable, Hashable {
            let reference: String
            let status: String
        }
        let assignmentId: ConvexID
        let assetTag: String
        let name: String
        let onReceipt: OnReceipt?
        var id: ConvexID { assignmentId }
    }
    struct Stock: Decodable, Identifiable, Hashable {
        let movementId: ConvexID
        let sku: String
        let name: String
        let unit: String
        let quantity: Double
        let onReceipt: Asset.OnReceipt?
        var id: ConvexID { movementId }
    }
    let recipientName: String?
    let reachable: Bool
    let reason: String?
    let emailTo: String?
    let assets: [Asset]
    let stock: [Stock]
}

nonisolated struct CreatedReceipt: Decodable {
    let receiptId: ConvexID
    let reference: String
    let emailed: Bool
    let inPerson: Bool
}

nonisolated struct InPersonSigned: Decodable {
    let copyEmailedTo: String?
}

/// Who a receipt is for: an account, a directory person, or both.
nonisolated struct ReceiptTarget: Encodable, Hashable {
    var userId: ConvexID?
    var personId: ConvexID?

    /// Just one id, for calls that take one person: the account when there is one.
    var single: ReceiptTarget {
        userId != nil ? ReceiptTarget(userId: userId) : ReceiptTarget(personId: personId)
    }
}

extension ConvexClient {
    func receipts(for target: ReceiptTarget) async throws -> ReceiptList {
        try await query("receipts:forPerson", target)
    }

    /// Every receipt in the company (people.read), newest first. `search` matches
    /// the person, their email, the reference, or an item's tag, serial, SKU or name.
    func companyReceipts(status: ReceiptStatus?, search: String) async throws -> ReceiptList {
        struct Args: Encodable {
            let status: String?
            let search: String?
        }
        let term = search.trimmingCharacters(in: .whitespacesAndNewlines)
        return try await query("receipts:list", Args(status: status?.rawValue, search: term.isEmpty ? nil : term))
    }

    /// The signed-in person's own receipts, newest first.
    func myReceipts() async throws -> ReceiptList {
        try await query("receipts:listMine")
    }

    func receipt(_ receiptId: ConvexID) async throws -> ReceiptDetail? {
        struct Args: Encodable { let receiptId: ConvexID }
        return try await query("receipts:get", Args(receiptId: receiptId))
    }

    func receiptCandidates(_ target: ReceiptTarget) async throws -> ReceiptCandidates {
        try await query("receipts:candidates", target.single)
    }

    func requestReceipt(
        _ target: ReceiptTarget,
        assignmentIds: [ConvexID],
        stockMovementIds: [ConvexID],
        note: String?,
        signInPerson: Bool
    ) async throws -> CreatedReceipt {
        struct Args: Encodable {
            let userId: ConvexID?
            let personId: ConvexID?
            let assignmentIds: [ConvexID]
            let stockMovementIds: [ConvexID]
            let note: String?
            let signInPerson: Bool
        }
        // The server takes one of the two ids: the account when there is one.
        return try await mutation("receipts:request", Args(
            userId: target.userId,
            personId: target.userId == nil ? target.personId : nil,
            assignmentIds: assignmentIds,
            stockMovementIds: stockMovementIds,
            note: note,
            signInPerson: signInPerson
        ))
    }

    /// The recipient signs on this device. `strokesJson` is the drawing in 0–1 coordinates.
    func signReceiptInPerson(_ receiptId: ConvexID, signerName: String, strokesJson: String?) async throws -> InPersonSigned {
        struct Args: Encodable {
            let receiptId: ConvexID
            let signerName: String
            let strokesJson: String?
            let confirmed: Bool
        }
        return try await mutation("receipts:signInPerson", Args(receiptId: receiptId, signerName: signerName, strokesJson: strokesJson, confirmed: true))
    }

    /// The signed-in recipient signs their own receipt.
    func signOwnReceipt(_ receiptId: ConvexID, signerName: String, strokesJson: String?) async throws {
        struct Args: Encodable {
            let receiptId: ConvexID
            let signerName: String
            let strokesJson: String?
            let confirmed: Bool
        }
        let _: Ignored = try await mutation("receipts:sign", Args(receiptId: receiptId, signerName: signerName, strokesJson: strokesJson, confirmed: true))
    }

    func declineOwnReceipt(_ receiptId: ConvexID, reason: String?) async throws {
        struct Args: Encodable { let receiptId: ConvexID; let reason: String? }
        let _: Ignored = try await mutation("receipts:decline", Args(receiptId: receiptId, reason: reason))
    }

    func declineReceiptInPerson(_ receiptId: ConvexID, reason: String?) async throws {
        struct Args: Encodable { let receiptId: ConvexID; let reason: String? }
        let _: Ignored = try await mutation("receipts:declineInPerson", Args(receiptId: receiptId, reason: reason))
    }

    /// The signed PDF, saved to a temporary file for Quick Look and sharing.
    func downloadSignedPdf(_ receiptId: ConvexID) async throws -> URL {
        struct Args: Encodable { let receiptId: ConvexID }
        struct File: Decodable { let filename: String; let base64: String }
        let file: File = try await action("receipts:downloadSignedPdf", Args(receiptId: receiptId))
        guard let data = Data(base64Encoded: file.base64) else { throw NidusError(message: "The PDF could not be read.") }
        let folder = FileManager.default.temporaryDirectory.appending(path: "receipts", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appending(path: file.filename)
        try data.write(to: url, options: .atomic)
        return url
    }

    /// Emails the signed PDF to a person from the people and directory list, or to a typed address.
    func sendSignedCopy(_ receiptId: ConvexID, to person: Recipient?, email: String?) async throws -> String {
        struct Args: Encodable {
            let receiptId: ConvexID
            let userId: ConvexID?
            let personId: ConvexID?
            let email: String?
        }
        struct Sent: Decodable { let to: String }
        let sent: Sent = try await mutation("receipts:sendSignedCopyTo", Args(
            receiptId: receiptId,
            userId: person?.userId,
            personId: person?.userId == nil ? person?.personId : nil,
            email: person == nil ? email : nil
        ))
        return sent.to
    }

    func resendSignedCopy(_ receiptId: ConvexID) async throws {
        struct Args: Encodable { let receiptId: ConvexID }
        let _: Ignored = try await mutation("receipts:resendSignedCopy", Args(receiptId: receiptId))
    }

    /// Assigns the asset and makes a receipt to sign on this device now. Returns the receipt.
    func assignForInPersonReceipt(_ assetId: ConvexID, to recipient: Recipient, notes: String?) async throws -> ConvexID? {
        struct Args: Encodable {
            let assetId: ConvexID
            let assigneeId: ConvexID?
            let assigneePersonId: ConvexID?
            let notes: String?
            let signReceiptInPerson: Bool
        }
        struct Result: Decodable { let receiptId: ConvexID? }
        let result: Result = try await mutation("custody:assign", Args(
            assetId: assetId,
            assigneeId: recipient.userId,
            assigneePersonId: recipient.userId == nil ? recipient.personId : nil,
            notes: notes,
            signReceiptInPerson: true
        ))
        return result.receiptId
    }
}
