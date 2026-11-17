import Foundation
import Observation
import StoreKit

/// Apple in-app purchase (#100), the default way to pay in the app. Mirrors
/// `packages/shared/src/appStore.ts`:
///
/// - One auto-renewing subscription group, four products:
///   `<bundle id>.plan.<starter>.<month|year>`, `<bundle id>.plan.<team|business>.month`.
///   Team and Business yearly are above Apple's price ceiling, so they are bought on
///   the web, and add-ons are bought on the web too.
/// - Every purchase carries the company's `appAccountToken` (`appStore:purchaseToken`),
///   and the finished transaction goes to `appStore:claim`, which confirms it with
///   Apple before changing the plan. Apple's server notifications do the rest.
@MainActor
@Observable
final class AppStorePurchases {
    static let shared = AppStorePurchases()

    private(set) var products: [Product] = []
    private(set) var loadError: String?
    /// True on the US storefront, where Apple allows a link to pay on the web (guideline 3.1.1(a)).
    private(set) var allowsWebPaymentLink = false

    private var listener: Task<Void, Never>?
    /// Set by the session while someone who can manage billing is signed in.
    private var claimer: ((String) async throws -> ClaimResult)?

    static var bundleId: String { Bundle.main.bundleIdentifier ?? "sh.nidus.app.prod" }

    static func productId(plan: String, interval: String) -> String {
        "\(bundleId).plan.\(plan).\(interval)"
    }

    /// (plan, interval) for one of this app's products.
    static func plan(of productId: String) -> (plan: String, interval: String)? {
        let prefix = "\(bundleId).plan."
        guard productId.hasPrefix(prefix) else { return nil }
        let parts = productId.dropFirst(prefix.count).split(separator: ".")
        guard parts.count == 2, PlanCatalog.appStoreSells(String(parts[0]), String(parts[1])) else { return nil }
        return (String(parts[0]), String(parts[1]))
    }

    func product(plan: String, interval: String) -> Product? {
        products.first { $0.id == Self.productId(plan: plan, interval: interval) }
    }

    // MARK: Lifecycle

    /// Listens for transactions finished outside a purchase sheet: renewals, Ask to Buy,
    /// a purchase on another device, or one whose claim failed last time.
    func start() {
        guard listener == nil else { return }
        listener = Task { [weak self] in
            for await result in Transaction.updates {
                await self?.handle(result)
            }
        }
    }

    /// Who sends transactions to Convex. Nil while signed out or without billing access;
    /// the transaction then stays unfinished, and Apple's notification updates the company.
    func setClaimer(_ claimer: ((String) async throws -> ClaimResult)?) {
        self.claimer = claimer
        guard claimer != nil else { return }
        Task { await claimUnfinished() }
    }

    func loadProducts() async {
        loadError = nil
        allowsWebPaymentLink = await Storefront.current?.countryCode == "USA"
        guard products.isEmpty else { return }
        let ids = PlanCatalog.appStoreProducts.map { Self.productId(plan: $0.plan, interval: $0.interval) }
        do {
            let loaded = try await Product.products(for: ids)
            products = loaded.sorted { ids.firstIndex(of: $0.id) ?? 0 < ids.firstIndex(of: $1.id) ?? 0 }
            if products.isEmpty { loadError = "Plans are not available in the App Store right now." }
        } catch {
            loadError = "Could not load plans from the App Store. Check your connection and try again."
        }
    }

    // MARK: Buying

    enum Outcome: Equatable {
        case applied
        /// Ask to Buy, or a payment that needs action outside the app.
        case pending
        case cancelled
    }

    func purchase(_ product: Product, accountToken: UUID) async throws -> Outcome {
        let result: Product.PurchaseResult
        do {
            result = try await product.purchase(options: [.appAccountToken(accountToken)])
        } catch {
            throw NidusError(message: "The App Store could not complete the purchase: \(error.localizedDescription)")
        }
        switch result {
        case let .success(verification):
            guard case let .verified(transaction) = verification else {
                throw NidusError(message: "The App Store could not verify that purchase. Nothing was changed.")
            }
            try await claim(verification.jwsRepresentation, transaction: transaction)
            return .applied
        case .pending:
            return .pending
        case .userCancelled:
            return .cancelled
        @unknown default:
            return .cancelled
        }
    }

    /// Restore purchases: syncs with the App Store and sends every active plan to Convex.
    func restore() async throws -> Int {
        do {
            try await AppStore.sync()
        } catch {
            throw NidusError(message: "Could not reach the App Store to restore purchases.")
        }
        var count = 0
        for await result in Transaction.currentEntitlements {
            guard case let .verified(transaction) = result, Self.plan(of: transaction.productID) != nil else { continue }
            try await claim(result.jwsRepresentation, transaction: transaction)
            count += 1
        }
        return count
    }

    // MARK: Private

    private func handle(_ result: VerificationResult<Transaction>) async {
        guard case let .verified(transaction) = result, Self.plan(of: transaction.productID) != nil else { return }
        try? await claim(result.jwsRepresentation, transaction: transaction)
    }

    private func claimUnfinished() async {
        for await result in Transaction.unfinished {
            await handle(result)
        }
    }

    /// Finishes the transaction once Convex has it. A refused claim (another company's
    /// purchase, another build) is finished too, so it is not offered again.
    private func claim(_ jws: String, transaction: Transaction) async throws {
        guard let claimer else {
            throw NidusError(message: "Sign in as an owner or admin to apply this purchase.")
        }
        let reply = try await claimer(jws)
        await transaction.finish()
        if reply.status != "applied" {
            throw NidusError(message: reply.message ?? "Nidus could not apply that purchase.")
        }
    }
}
