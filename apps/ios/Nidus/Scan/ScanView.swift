import SwiftUI

/// Scan any Nidus label (asset tag, serial, `SKU:`, `LOC:`) and open it.
/// One match opens straight away; several are listed in the panel.
struct ScanView: View {
    @Environment(SessionStore.self) private var store
    var open: (Route) -> Void

    @State private var code: String?
    @State private var matches: [ScanHit] = []
    @State private var looking = false
    @State private var message: String?

    var body: some View {
        CodeCaptureView(title: "Scan", hint: "Asset tags, serials, SKU and location labels") { scanned in
            Task { await lookUp(scanned) }
        } panel: {
            if looking {
                HStack(spacing: 10) {
                    ProgressView().tint(.white)
                    Text("Looking up \(code ?? "")…").monospaced()
                }
                .font(.subheadline.weight(.medium))
                .frame(maxWidth: .infinity, alignment: .leading)
            } else if let message {
                Label(message, systemImage: "questionmark.circle")
                    .font(.subheadline.weight(.medium))
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else if !matches.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    Text("\(matches.count) matches for \(code ?? "")").font(.caption).foregroundStyle(.white.opacity(0.7))
                    ForEach(matches) { hit in
                        Button { open(hit.route) } label: {
                            HStack {
                                ScanHitRow(hit: hit)
                                Spacer()
                                Image(systemName: "chevron.right").font(.caption.weight(.semibold))
                            }
                            .padding(.horizontal, 14).padding(.vertical, 10)
                            .contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                        .glassEffect(.regular.interactive(), in: .rect(cornerRadius: 16))
                    }
                }
            }
        }
    }

    private func lookUp(_ scanned: String) async {
        guard !looking else { return }
        code = scanned
        looking = true
        message = nil
        matches = []
        defer { looking = false }
        do {
            let hits = try await store.convex.identify(scanned)
            switch hits.count {
            case 1:
                open(hits[0].route)
            case 0:
                message = "Nothing in Nidus matches \(scanned)."
            default:
                matches = hits
            }
        } catch {
            message = error.localizedDescription
        }
    }
}

struct ScanHitRow: View {
    let hit: ScanHit

    var body: some View {
        switch hit {
        case let .asset(_, tag, name):
            Label { Text(name); Text(tag).monospaced() } icon: { Image(systemName: "laptopcomputer") }
        case let .stock(_, sku, name):
            Label { Text(name); Text(sku).monospaced() } icon: { Image(systemName: "shippingbox") }
        case let .location(_, code, name):
            Label { Text(name); Text(code).monospaced() } icon: { Image(systemName: "mappin") }
        }
    }
}
