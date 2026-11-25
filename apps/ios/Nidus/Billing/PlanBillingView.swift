import StoreKit
import SwiftUI

/// Account → Plan & billing (#100), for owners and admins: the plan, trial,
/// usage against the caps and add-ons (`billing:mine`), and how to pay.
///
/// - The App Store is the default: plans are bought here with in-app purchase.
/// - On the US storefront only, "Pay on the web" opens Stripe Checkout in Safari,
///   and a company Stripe bills gets "Manage billing" (the Stripe portal).
///   Elsewhere the app names nidus.sh without a link (App Store guideline 3.1.1).
/// - One payer at a time: a company Stripe bills changes its plan on the web, and
///   one the App Store bills changes it here or in its Apple account.
struct PlanBillingView: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase
    @State private var purchases = AppStorePurchases.shared
    @State private var billing: BillingView?
    @State private var loadError: String?
    @State private var interval = "month"
    @State private var working: String?
    @State private var message: String?
    @State private var error: String?
    @State private var managingSubscription = false
    @State private var confirmWeb: String?

    var body: some View {
        Form {
            if let billing {
                content(billing)
            } else if let loadError {
                Section {
                    Label(loadError, systemImage: "exclamationmark.triangle.fill").foregroundStyle(.orange)
                    Button("Try again") { Task { await load() } }
                }
            } else {
                Section { HStack { Spacer(); ProgressView(); Spacer() } }
            }
        }
        .navigationTitle("Plan & billing")
        .navigationBarTitleDisplayMode(.inline)
        .readableWidth()
        .refreshable { await load() }
        .task {
            await load()
            await purchases.loadProducts()
        }
        // Back from Safari (Stripe Checkout or the portal) or the App Store: show what changed.
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { Task { await load() } }
        }
        #if !targetEnvironment(macCatalyst)
        .manageSubscriptionsSheet(isPresented: $managingSubscription)
        .onChange(of: managingSubscription) { _, open in
            if !open { Task { await load() } }
        }
        #endif
        .confirmationDialog(
            "Pay on the web?",
            isPresented: Binding(get: { confirmWeb != nil }, set: { if !$0 { confirmWeb = nil } }),
            titleVisibility: .visible
        ) {
            if let plan = confirmWeb {
                Button("Continue to nidus.sh") { Task { await payOnWeb(plan) } }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("You're leaving the app to pay Nidus on the web, through Stripe. Apple is not responsible for the privacy or security of purchases made on the web.")
        }
    }

    // MARK: Content

    @ViewBuilder private func content(_ billing: BillingView) -> some View {
        notices(billing)

        Section("Plan") {
            LabeledContent("Plan", value: PlanCatalog.label(billing.effectivePlan ?? billing.plan))
            if let status = statusText(billing) {
                LabeledContent("Status", value: status)
            }
            if !billing.legacy, let interval = billing.interval, billing.status != "trialing" {
                LabeledContent("Billing", value: interval == "year" ? "Yearly" : "Monthly")
            }
            if let payer = payerText(billing) {
                LabeledContent("Paid through", value: payer)
            }
            if let end = billing.currentPeriodEnd, billing.status == "active" || billing.status == "past_due" {
                LabeledContent(billing.payment.cancelAtPeriodEnd ? "Ends" : "Renews", value: Self.date(end))
            }
            ForEach(billing.activeGrants, id: \.id) { grant in
                LabeledContent(grant.label, value: grant.endsAt.map { "Granted until \(Self.date($0))" } ?? "Granted by Nidus")
            }
        }

        Section {
            usageRow("Assets", count: billing.assetCount, cap: billing.assetCap, warn: billing.overage?.billed != true && ["grace", "over"].contains(billing.assets?.level ?? ""))
            usageRow("Users", count: billing.userCount, cap: billing.userCap, warn: !billing.canInvite)
        } header: {
            Text("Usage")
        } footer: {
            if let text = PlanCatalog.overageExplanation(billing) {
                Text(text)
            }
        }

        Section {
            if billing.addons.isEmpty {
                Text("No add-ons").foregroundStyle(.secondary)
            }
            ForEach(billing.addons, id: \.self) { addon in
                Label(PlanCatalog.addonLabel(addon), systemImage: "checkmark.circle.fill")
            }
        } header: {
            Text("Add-ons")
        } footer: {
            if billing.effectivePlan == "business" || billing.effectivePlan == "enterprise" {
                Text("Your plan includes every add-on.")
            } else if !billing.legacy {
                Text("Business includes every add-on. On Starter and Team, add-ons are bought on the web at \(webBillingHost).")
            }
        }

        if billing.legacy {
            Section {
                Text("This company is on early access terms. Contact Nidus to move it onto a plan.")
            }
        } else if billing.enterprise {
            Section {
                Text("Enterprise terms are set by contract. Contact Nidus to change them.")
            }
        } else if billing.billedByStripe {
            stripeSection(billing)
        } else {
            appStoreSection(billing)
        }

        if let message {
            Section { Label(message, systemImage: "checkmark.circle.fill").foregroundStyle(.green) }
        }
        if let error {
            Section { Label(error, systemImage: "exclamationmark.triangle.fill").foregroundStyle(.red) }
        }
    }

    @ViewBuilder private func notices(_ billing: BillingView) -> some View {
        if billing.status == "past_due" {
            Section {
                Label(
                    billing.billedByApple
                        ? "Your last App Store renewal did not go through. Everything keeps working while Apple retries; update the payment method in the Apple account that bought the plan."
                        : "Your last payment did not go through. Everything keeps working while Stripe retries; update your card to keep your plan.",
                    systemImage: "creditcard.trianglebadge.exclamationmark"
                )
                .foregroundStyle(.red)
            }
        }
        if let assets = billing.assets, ["grace", "over"].contains(assets.level), let cap = billing.assetCap, let overage = billing.overage, overage.billed {
            Section {
                Label(
                    "You have \(Self.number(assets.count)) assets and \(PlanCatalog.label(billing.plan)) includes \(Self.number(cap)). The highest count over that this period is \(Self.number(overage.peak)), at \(PlanCatalog.money(overage.perAssetMinor)) each (\(PlanCatalog.money(overage.estimateMinor)) so far), added to your next invoice. Nothing stops working.",
                    systemImage: "plus.square.on.square"
                )
            }
        } else if let assets = billing.assets, ["grace", "over"].contains(assets.level), let cap = billing.assetCap {
            Section {
                Label(
                    assets.level == "grace"
                        ? "You have \(Self.number(assets.count)) assets on a \(Self.number(cap)) limit. You can go up to \(Self.number(assets.graceLimit ?? cap)) until \(assets.graceEndsAt.map(Self.date) ?? "the end of the allowance"). Nothing stops working."
                        : "You have \(Self.number(assets.count)) assets on a \(Self.number(cap)) limit. Asset work carries on; upgrade to keep within your plan.",
                    systemImage: "exclamationmark.triangle.fill"
                )
                .foregroundStyle(.orange)
                if billing.overage?.reason == "apple" {
                    Text("App Store plans are not billed per extra asset. Choose a bigger plan below, or pay on the web to pay per extra asset.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
        }
        if billing.status == "trialing", let ends = billing.trialEndsAt {
            Section {
                Label(
                    "\(PlanCatalog.label(billing.plan)) trial, \(Self.daysLeft(ends)). After \(Self.date(ends)) this company moves to Free limits unless you choose a plan. Nothing is deleted.",
                    systemImage: "sparkles"
                )
            }
        }
        if billing.payment.cancelAtPeriodEnd, let end = billing.currentPeriodEnd {
            Section {
                Label("Your subscription ends on \(Self.date(end)). After that this company moves to the Free plan's limits. Nothing is deleted.", systemImage: "calendar.badge.exclamationmark")
            }
        }
    }

    // MARK: App Store (default)

    @ViewBuilder private func appStoreSection(_ billing: BillingView) -> some View {
        let currentProduct = billing.billedByApple ? billing.payment.apple?.productId : nil
        // In-app purchase is off until an operator turns it on; a plan already bought here still shows.
        if billing.payment.appStoreAvailable || billing.billedByApple {
            appStorePlans(billing, currentProduct: currentProduct)
        }
        webSection(billing)
    }

    @ViewBuilder private func appStorePlans(_ billing: BillingView, currentProduct: String?) -> some View {
        Section {
            Picker("Billing", selection: $interval) {
                Text("Monthly").tag("month")
                Text("Yearly").tag("year")
            }
            .pickerStyle(.segmented)
            if !billing.payment.appStoreAvailable {
                Text("Plan changes in the app are paused. Manage subscription still works.").foregroundStyle(.secondary)
            } else if let loadError = purchases.loadError {
                Label(loadError, systemImage: "exclamationmark.triangle").foregroundStyle(.orange)
                Button("Try again") { Task { await purchases.loadProducts() } }
            } else if purchases.products.isEmpty {
                HStack { Spacer(); ProgressView(); Spacer() }
            } else {
                ForEach(PlanCatalog.appStorePlans, id: \.self) { plan in
                    if let product = purchases.product(plan: plan, interval: interval) {
                        planRow(plan: plan, product: product, current: product.id == currentProduct)
                    } else if !PlanCatalog.appStoreSells(plan, interval) {
                        // Team and Business yearly are bought on the web (Apple's price ceiling).
                        Text("\(PlanCatalog.label(plan)) yearly is on the web, at \(webBillingHost).")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                }
            }
        } header: {
            Text(billing.billedByApple ? "Change plan" : "Choose a plan")
        } footer: {
            VStack(alignment: .leading, spacing: 8) {
                Text(billing.billedByApple
                    ? "Billed to the Apple account that bought it. Changes apply through the App Store; an upgrade starts now, a downgrade at the next renewal."
                    : "Starter yearly is ten months for twelve.")
                // Guideline 3.1.2: auto-renew terms and working Terms of Use / Privacy Policy links next to the purchase.
                Text("Nidus plans are auto-renewing subscriptions, monthly or yearly as shown, at the price shown. Payment is charged to your Apple account when you confirm the purchase. The subscription renews automatically at the same price unless it is canceled at least 24 hours before the end of the current period, and your account is charged for the renewal within 24 hours before the period ends. Manage or cancel it in your Apple account settings.")
                HStack(spacing: 16) {
                    Link("Terms of Use (EULA)", destination: URL(string: "https://www.apple.com/legal/internet-services/itunes/dev/stdeula/")!)
                    Link("Privacy Policy", destination: URL(string: "https://nidus.sh/privacy")!)
                    Link("Nidus Terms", destination: URL(string: "https://nidus.sh/terms")!)
                }
                .font(.footnote.weight(.medium))
            }
        }

        Section {
            if billing.billedByApple {
                Button {
                    manageAppleSubscription()
                } label: {
                    Label("Manage subscription", systemImage: "gearshape")
                }
            }
            Button {
                Task { await restore() }
            } label: {
                Label(working == "restore" ? "Restoring…" : "Restore purchases", systemImage: "arrow.clockwise")
            }
            .disabled(working != nil)
        }
    }

    @ViewBuilder private func webSection(_ billing: BillingView) -> some View {
        if !billing.billedByApple, billing.payment.available {
            Section {
                if purchases.allowsWebPaymentLink {
                    ForEach(PlanCatalog.appStorePlans, id: \.self) { plan in
                        Button {
                            confirmWeb = plan
                        } label: {
                            LabeledContent {
                                if working == "web-\(plan)" { ProgressView() } else { Image(systemName: "arrow.up.forward.square") }
                            } label: {
                                Text("\(PlanCatalog.label(plan)) on the web")
                            }
                        }
                        .disabled(working != nil)
                    }
                } else {
                    Text(billing.payment.appStoreAvailable ? "You can also choose a plan and add-ons on the web at \(webBillingHost)." : "Choose a plan and add-ons on the web at \(webBillingHost).")
                        .foregroundStyle(.secondary)
                }
            } header: {
                Text("Pay on the web")
            } footer: {
                if purchases.allowsWebPaymentLink {
                    Text("Opens Stripe Checkout in Safari, billed by card at the web price, with add-ons for Starter and Team.")
                }
            }
        }
    }

    private func planRow(plan: String, product: Product, current: Bool) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(PlanCatalog.label(plan)).font(.headline)
                Text(PlanCatalog.summary(plan)).font(.caption).foregroundStyle(.secondary)
                Text("\(product.displayPrice) / \(interval == "year" ? "year" : "month")")
                    .font(.subheadline.monospacedDigit())
            }
            Spacer(minLength: 8)
            if current {
                Text("Current").font(.subheadline.weight(.semibold)).foregroundStyle(.secondary)
            } else {
                Button {
                    Task { await buy(product) }
                } label: {
                    if working == product.id { ProgressView() } else { Text(billingIsApple ? "Switch" : "Subscribe").bold() }
                }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.capsule)
                .disabled(working != nil)
                .accessibilityLabel("\(billingIsApple ? "Switch to" : "Subscribe to") \(PlanCatalog.label(plan)), \(product.displayPrice) a \(interval == "year" ? "year" : "month")")
            }
        }
        .padding(.vertical, 2)
    }

    private var billingIsApple: Bool { billing?.billedByApple ?? false }

    // MARK: Stripe

    @ViewBuilder private func stripeSection(_ billing: BillingView) -> some View {
        Section {
            if purchases.allowsWebPaymentLink {
                if billing.payment.canManage, billing.payment.available {
                    Button {
                        Task { await openPortal() }
                    } label: {
                        LabeledContent {
                            if working == "portal" { ProgressView() } else { Image(systemName: "arrow.up.forward.square") }
                        } label: {
                            Text("Manage billing")
                        }
                    }
                    .disabled(working != nil)
                }
                if let url = webBillingURL {
                    Link(destination: url) {
                        LabeledContent("Change plan or add-ons") { Image(systemName: "arrow.up.forward.square") }
                    }
                }
            } else {
                Text("Change the plan, add-ons or card on the web at \(webBillingHost).")
                    .foregroundStyle(.secondary)
            }
        } header: {
            Text("Billed through Stripe")
        } footer: {
            Text("This company pays on the web, so in-app purchase is off. Cancel there first to pay through the App Store instead.")
        }
    }

    // MARK: Actions

    private func load() async {
        do {
            let loaded = try await store.convex.billing()
            billing = loaded
            loadError = nil
            if let product = loaded.payment.apple?.productId, let plan = AppStorePurchases.plan(of: product), working == nil {
                interval = plan.interval
            } else if let current = loaded.interval, loaded.payment.source != nil {
                interval = current
            }
        } catch {
            if billing == nil { loadError = error.localizedDescription }
        }
    }

    private func buy(_ product: Product) async {
        guard working == nil else { return }
        working = product.id
        error = nil
        message = nil
        defer { working = nil }
        do {
            let token = try await store.convex.appStorePurchaseToken()
            switch try await purchases.purchase(product, accountToken: token) {
            case .applied:
                await load()
                message = "You're on \(PlanCatalog.label(AppStorePurchases.plan(of: product.id)?.plan)). Thanks!"
            case .pending:
                message = "The purchase is waiting for approval. Your plan changes as soon as the App Store confirms it."
            case .cancelled:
                break
            }
            await store.loadAccess()
        } catch {
            self.error = error.localizedDescription
            await load()
        }
    }

    private func restore() async {
        guard working == nil else { return }
        working = "restore"
        error = nil
        message = nil
        defer { working = nil }
        do {
            let count = try await purchases.restore()
            await load()
            message = count == 0 ? "No App Store plan to restore on this Apple account." : "Restored your App Store plan."
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func manageAppleSubscription() {
        #if targetEnvironment(macCatalyst)
        openURL(URL(string: "https://apps.apple.com/account/subscriptions")!)
        #else
        managingSubscription = true
        #endif
    }

    private func payOnWeb(_ plan: String) async {
        guard working == nil else { return }
        working = "web-\(plan)"
        error = nil
        defer { working = nil }
        do {
            let result = try await store.convex.chooseStripePlan(plan: plan, interval: interval, addons: [])
            if let link = result.url, let url = URL(string: link) {
                openURL(url)
            } else {
                await load()
            }
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func openPortal() async {
        guard working == nil else { return }
        working = "portal"
        error = nil
        defer { working = nil }
        do {
            openURL(try await store.convex.stripePortal())
        } catch {
            self.error = error.localizedDescription
        }
    }

    // MARK: Formatting

    private var webBillingHost: String {
        "\(store.access?.company?.slug ?? "your-company").nidus.sh"
    }

    private var webBillingURL: URL? {
        store.backend.isProduction ? URL(string: "https://\(webBillingHost)/admin/billing") : nil
    }

    private func statusText(_ billing: BillingView) -> String? {
        if billing.legacy { return "Early access" }
        switch billing.status {
        case "trialing": return billing.trialEndsAt.map { "Trial, \(Self.daysLeft($0))" } ?? "Trial"
        case "active": return "Active"
        case "past_due": return "Payment due"
        case "canceled": return "Canceled (Free limits)"
        default: return nil
        }
    }

    private func payerText(_ billing: BillingView) -> String? {
        if billing.billedByApple { return "App Store" }
        if billing.billedByStripe { return "Stripe (web)" }
        return nil
    }

    private func usageRow(_ title: String, count: Double?, cap: Double?, warn: Bool) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            LabeledContent(title) {
                Text(count.map { c in cap.map { "\(Self.number(c)) of \(Self.number($0))" } ?? "\(Self.number(c)), no limit" } ?? "—")
                    .foregroundStyle(warn ? .orange : .secondary)
                    .monospacedDigit()
            }
            if let count, let cap, cap > 0 {
                ProgressView(value: min(count, cap), total: cap)
                    .tint(warn ? .orange : nil)
                    .accessibilityHidden(true)
            }
        }
    }

    static func date(_ ms: Double) -> String {
        Date(timeIntervalSince1970: ms / 1000).formatted(date: .abbreviated, time: .omitted)
    }

    static func number(_ value: Double) -> String {
        Int(value).formatted()
    }

    static func daysLeft(_ ms: Double) -> String {
        let days = max(0, Int(ceil((ms / 1000 - Date().timeIntervalSince1970) / 86_400)))
        return days == 0 ? "ends today" : days == 1 ? "1 day left" : "\(days) days left"
    }
}
