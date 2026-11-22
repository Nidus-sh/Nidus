import Foundation

// MARK: Plan & billing (#100): `billing:*`, `appStore:*`, `stripe:*`, `signup:check`

/// `PLANS` in packages/shared/src/billing.ts, for labels and the web price shown beside the App Store's.
nonisolated enum PlanCatalog {
    static func label(_ key: String?) -> String {
        switch key {
        case "free": "Free"
        case "starter": "Starter"
        case "team": "Team"
        case "business": "Business"
        case "enterprise": "Enterprise / MSP"
        default: "No plan"
        }
    }

    static func summary(_ key: String) -> String {
        switch key {
        case "starter": "Up to 250 assets and 5 users, with reports and your own branding."
        case "team": "Up to 1,000 assets and unlimited users."
        case "business": "Up to 3,000 assets, every add-on included, plus audit export."
        default: ""
        }
    }

    /// `ASSET_OVERAGE_MONTHLY_MINOR`: cents a month per active asset over the plan's allotment, billed on the web only.
    static func overageMonthlyMinor(_ key: String?) -> Double? {
        switch key {
        case "starter": 25
        case "team": 15
        case "business": 10
        default: nil
        }
    }

    /// "$0.25", from cents.
    static func money(_ minor: Double) -> String {
        let dollars = minor / 100
        return dollars == dollars.rounded()
            ? "$\(Int(dollars).formatted())"
            : "$" + String(format: "%.2f", dollars)
    }

    static func count(_ value: Double) -> String {
        Int(value).formatted()
    }

    static func day(_ ms: Double) -> String {
        Date(timeIntervalSince1970: ms / 1000).formatted(date: .abbreviated, time: .omitted)
    }

    /// What pay-per-asset means for this company, for the iOS and Mac billing screens.
    static func overageExplanation(_ billing: BillingView) -> String? {
        guard let overage = billing.overage, let cap = billing.assetCap else {
            if billing.effectivePlan == "free", !billing.legacy {
                return "Free includes 50 assets and is not billed per extra asset. For more, choose a paid plan."
            }
            return nil
        }
        let plan = label(billing.plan)
        let included = "\(plan) includes \(count(cap)) active assets."
        let webPrice = "\(money(overage.monthlyPerAssetMinor)) a month"
        switch overage.reason {
        case "apple":
            return "\(included) Plans bought in the App Store are not billed per extra asset, so going over shows a reminder to choose a bigger plan. Plans paid on the web can go over for \(webPrice) per extra asset."
        case "trial":
            return "\(included) Paid on the web, each extra asset is \(webPrice). Nothing extra is billed during the trial."
        case "no_subscription":
            return "\(included) Paid on the web, each extra asset is \(webPrice), billed with the next invoice."
        case "grant":
            return "\(included) While Nidus grants a bigger plan, extra assets are not billed."
        default:
            let price = "\(money(overage.perAssetMinor)) a \(overage.interval)"
            let base = "\(included) Each one over that is \(price), billed with the next invoice on the highest count in the billing period."
            return overage.peak > 0 ? "\(base) So far: \(count(overage.peak)) extra, \(money(overage.estimateMinor))." : base
        }
    }

    static func addonLabel(_ key: String) -> String {
        switch key {
        case "entra": "Microsoft Entra"
        case "datto": "Device management"
        case "freshdesk": "Freshdesk"
        default: key.capitalized
        }
    }

    /// The plans the app sells (`APP_STORE_PLANS`).
    static let appStorePlans = ["starter", "team", "business"]

    /// The four products the app sells (`APP_STORE_PRODUCTS`). Team and Business yearly are sold on the web.
    static let appStoreProducts: [(plan: String, interval: String)] = [
        ("starter", "month"), ("starter", "year"), ("team", "month"), ("business", "month"),
    ]

    static func appStoreSells(_ plan: String, _ interval: String) -> Bool {
        appStoreProducts.contains { $0.plan == plan && $0.interval == interval }
    }
}

/// `billing:mine` (Administration → Billing), the parts the app shows.
nonisolated struct BillingView: Decodable {
    struct Assets: Decodable {
        let level: String
        let count: Double
        let cap: Double?
        let graceLimit: Double?
        let graceEndsAt: Double?
    }

    struct Payment: Decodable {
        /// Stripe is set up on this deployment.
        let available: Bool
        let subscribed: Bool
        let canManage: Bool
        let cancelAtPeriodEnd: Bool
        let incomplete: Bool
        /// "stripe", "apple", or nil while nobody bills the company.
        let source: String?
        let appStoreAvailable: Bool
        let apple: Apple?
    }

    struct Apple: Decodable {
        let live: Bool
        let autoRenew: Bool
        let productId: String?
        let status: Double?
    }

    struct Grant: Decodable {
        let id: String
        let label: String
        let endsAt: Double?
    }

    /// Pay-per-asset overage (`billing.overageView`). Nil on Free and Enterprise.
    struct Overage: Decodable {
        let billed: Bool
        /// Why it is not billed: "apple", "trial", "no_subscription", "grant".
        let reason: String?
        let interval: String
        let perAssetMinor: Double
        let monthlyPerAssetMinor: Double
        let current: Double
        let peak: Double
        let estimateMinor: Double
    }

    let legacy: Bool
    let plan: String?
    let effectivePlan: String?
    let interval: String?
    let status: String?
    let trialEndsAt: Double?
    let currentPeriodEnd: Double?
    let paidAddons: [String]
    let addons: [String]
    let assetCap: Double?
    let userCap: Double?
    let assetCount: Double?
    let assets: Assets?
    let userCount: Double
    let canInvite: Bool
    let payment: Payment
    let activeGrants: [Grant]
    let overage: Overage?

    var enterprise: Bool { plan == "enterprise" && status != "canceled" }
    var billedByApple: Bool { payment.source == "apple" }
    var billedByStripe: Bool { payment.source == "stripe" }
}

/// `billing:capNotice`
nonisolated struct CapNotice: Decodable, Equatable {
    let level: String
    let count: Double
    let cap: Double?
    let graceLimit: Double?
    let graceEndsAt: Double?
    let planLabel: String?
    let canManage: Bool
    /// Set when the company pays per extra asset (Stripe-billed paid plans); then being over is a bill, not a problem.
    let overage: Overage?

    struct Overage: Decodable, Equatable {
        let perAssetMinor: Double
        let interval: String
        let extra: Double
    }

    /// The banner text, or nil when this notice should not show.
    var text: String? {
        guard let limit = cap else { return nil }
        let count = PlanCatalog.count(self.count)
        let cap = PlanCatalog.count(limit)
        if let overage {
            let price = "\(PlanCatalog.money(overage.perAssetMinor)) a \(overage.interval)"
            if level == "near" { return "\(count) of \(cap) assets on the \(planLabel ?? "your") plan. Extra assets are \(price) each." }
            if level == "grace" || level == "over" {
                return "\(count) assets on \(cap) included: \(PlanCatalog.count(overage.extra)) extra at \(price) each, billed with your next invoice."
            }
            return nil
        }
        switch level {
        case "grace":
            return "\(count) assets on a \(cap) limit. You can go up to \(PlanCatalog.count(graceLimit ?? limit)) until \(graceEndsAt.map(PlanCatalog.day) ?? "the end of the allowance"); nothing stops working."
        case "over":
            return "\(count) assets on a \(cap) limit. Asset work carries on; please upgrade to stay within your plan."
        case "near":
            return "\(count) of \(cap) assets on the \(planLabel ?? "your") plan."
        default:
            return nil
        }
    }
}

/// `billing:trialNotice`
nonisolated struct TrialNotice: Decodable, Equatable {
    let planLabel: String
    let trialEndsAt: Double
}

/// `billing:paymentNotice`
nonisolated struct PaymentNotice: Decodable, Equatable {
    let status: String
    let canManage: Bool
    let source: String?
}

/// `signup:check`
nonisolated struct SlugCheck: Decodable, Equatable {
    let status: String
    let message: String
    let url: String?
    let signupEnabled: Bool

    var available: Bool { status == "available" }
}

/// `stripe:choosePlan`
nonisolated struct ChoosePlanResult: Decodable {
    let kind: String
    let url: String?
}

/// `appStore:claim`
nonisolated struct ClaimResult: Decodable {
    let status: String
    let plan: String?
    let message: String?
}

extension ConvexClient {
    func billing() async throws -> BillingView {
        try await query("billing:mine")
    }

    func capNotice() async throws -> CapNotice? {
        try await query("billing:capNotice")
    }

    func trialNotice() async throws -> TrialNotice? {
        try await query("billing:trialNotice")
    }

    func paymentNotice() async throws -> PaymentNotice? {
        try await query("billing:paymentNotice")
    }

    func checkSignupSlug(_ slug: String) async throws -> SlugCheck {
        try await query("signup:check", SlugArgs(slug: slug))
    }

    /// The company's StoreKit `appAccountToken`.
    func appStorePurchaseToken() async throws -> UUID {
        struct Reply: Decodable { let token: String }
        let reply: Reply = try await mutation("appStore:purchaseToken")
        guard let uuid = UUID(uuidString: reply.token) else {
            throw NidusError(message: "Nidus sent an unexpected purchase token.")
        }
        return uuid
    }

    /// Sends a finished App Store transaction; Convex confirms it with Apple.
    func claimAppStoreTransaction(_ jws: String) async throws -> ClaimResult {
        struct Args: Encodable { let signedTransaction: String }
        return try await action("appStore:claim", Args(signedTransaction: jws))
    }

    /// Stripe Checkout (no live subscription) or an in-place change.
    func chooseStripePlan(plan: String, interval: String, addons: [String]) async throws -> ChoosePlanResult {
        struct Args: Encodable { let plan: String; let interval: String; let addons: [String] }
        return try await action("stripe:choosePlan", Args(plan: plan, interval: interval, addons: addons))
    }

    /// Stripe's customer portal.
    func stripePortal() async throws -> URL {
        struct Reply: Decodable { let url: String }
        let reply: Reply = try await action("stripe:portal")
        guard let url = URL(string: reply.url) else { throw NidusError(message: "Stripe sent an unexpected link.") }
        return url
    }
}
