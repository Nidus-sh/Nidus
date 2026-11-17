import SwiftUI

/// The web's cap, trial and payment banners (#97–#99, `components/cap-banner.tsx`)
/// above the app: a failed renewal, the asset cap, or trial days left. One at a
/// time, most urgent first. "See plans" opens Plan & billing for admins.
struct BillingBanner: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    @State private var payment: PaymentNotice?
    @State private var cap: CapNotice?
    @State private var trial: TrialNotice?
    @State private var showingBilling = false
    /// Hidden for this launch (the 90% notice and an early trial), like the web's session dismiss.
    @State private var dismissed: String?

    private struct Notice {
        let key: String
        let symbol: String
        let text: String
        let urgent: Bool
        let dismissable: Bool
        let action: String?
    }

    private var notice: Notice? {
        let canManage = store.can("admin.access")
        if let payment {
            return Notice(
                key: "payment",
                symbol: "creditcard.trianglebadge.exclamationmark",
                text: payment.source == "apple"
                    ? "Your last App Store renewal did not go through. Everything keeps working while Apple retries."
                    : "Your last payment did not go through. Everything keeps working while Stripe retries.",
                urgent: true, dismissable: false, action: "Open billing"
            )
        }
        if let cap, let limit = cap.cap, cap.level == "grace" || cap.level == "over" {
            let text = cap.level == "grace"
                ? "\(PlanBillingView.number(cap.count)) assets on a \(PlanBillingView.number(limit)) limit. You can go up to \(PlanBillingView.number(cap.graceLimit ?? limit)) until \(cap.graceEndsAt.map(PlanBillingView.date) ?? "the end of the allowance"); nothing stops working."
                : "\(PlanBillingView.number(cap.count)) assets on a \(PlanBillingView.number(limit)) limit. Asset work carries on; please upgrade to stay within your plan."
            return Notice(key: "cap:\(cap.level)", symbol: "exclamationmark.triangle.fill", text: canManage ? text : "\(text) An admin can upgrade.", urgent: true, dismissable: false, action: cap.canManage ? "See plans" : nil)
        }
        if let trial {
            let urgent = trial.trialEndsAt - Date().timeIntervalSince1970 * 1000 <= 3 * 86_400_000
            let text = urgent
                ? "\(trial.planLabel) trial, \(PlanBillingView.daysLeft(trial.trialEndsAt)). After \(PlanBillingView.date(trial.trialEndsAt)) this company moves to Free limits unless you choose a plan."
                : "\(trial.planLabel) trial, \(PlanBillingView.daysLeft(trial.trialEndsAt))."
            return Notice(key: "trial:\(trial.trialEndsAt)", symbol: "sparkles", text: text, urgent: urgent, dismissable: !urgent, action: "Choose a plan")
        }
        if let cap, let limit = cap.cap, cap.level == "near" {
            let text = "\(PlanBillingView.number(cap.count)) of \(PlanBillingView.number(limit)) assets on the \(cap.planLabel ?? "your") plan."
            return Notice(key: "cap:near:\(limit)", symbol: "exclamationmark.triangle", text: canManage ? text : "\(text) An admin can upgrade.", urgent: false, dismissable: true, action: cap.canManage ? "See plans" : nil)
        }
        return nil
    }

    var body: some View {
        Group {
            if let notice, notice.key != dismissed {
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: notice.symbol)
                        .foregroundStyle(notice.urgent ? .orange : Color.accentColor)
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(notice.text)
                            .font(.footnote)
                            .fixedSize(horizontal: false, vertical: true)
                        if let action = notice.action, store.can("admin.access") {
                            Button(action) { showingBilling = true }
                                .font(.footnote.weight(.semibold))
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    if notice.dismissable {
                        Button {
                            dismissed = notice.key
                        } label: {
                            Image(systemName: "xmark").font(.caption.weight(.semibold))
                        }
                        .buttonStyle(.plain)
                        .foregroundStyle(.secondary)
                        .accessibilityLabel("Hide for now")
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 8)
                .background(notice.urgent ? AnyShapeStyle(Color.orange.opacity(0.12)) : AnyShapeStyle(.bar), ignoresSafeAreaEdges: .top)
                .overlay(alignment: .bottom) { Divider() }
                .accessibilityElement(children: .contain)
            }
        }
        .task(id: store.access?.company?.slug) { await load() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { Task { await load() } }
        }
        .sheet(isPresented: $showingBilling, onDismiss: { Task { await load() } }) {
            NavigationStack {
                PlanBillingView()
                    .toolbar {
                        ToolbarItem(placement: .confirmationAction) {
                            Button("Done", role: .close) { showingBilling = false }
                        }
                    }
            }
        }
    }

    private func load() async {
        guard !store.isDemo else { return }
        async let payment = try? store.convex.paymentNotice()
        async let cap = try? store.convex.capNotice()
        async let trial = try? store.convex.trialNotice()
        let (p, c, t) = await (payment, cap, trial)
        self.payment = p ?? nil
        self.cap = c ?? nil
        self.trial = t ?? nil
    }
}
