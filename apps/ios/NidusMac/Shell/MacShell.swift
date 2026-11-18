import SwiftUI

struct MacShell: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.openWindow) private var openWindow
    @Environment(Reloader.self) private var reloader
    @State private var navigator = Navigator()
    @State private var columns: NavigationSplitViewVisibility = .all
    @State private var searching = false
    private let taps = PushTaps.shared

    var body: some View {
        @Bindable var navigator = navigator
        NavigationSplitView(columnVisibility: $columns) {
            MacSidebar()
                .navigationSplitViewColumnWidth(min: 200, ideal: 230, max: 320)
        } detail: {
            NavigationStack(path: $navigator.path) {
                SectionRoot(section: navigator.section ?? .dashboard)
                    .navigationDestination(for: MacRoute.self) { RouteView(route: $0) }
            }
            .id(navigator.section)
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            VStack(spacing: 0) {
                MacUpdateBanner()
                MacBillingBanner()
            }
        }
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { searching = true } label: { Label("Find", systemImage: "magnifyingglass") }
                    .keyboardShortcut("k", modifiers: .command)
                    .help("Find an asset, stock item, location or person (⌘K)")
            }
            ToolbarItem(placement: .primaryAction) {
                Button { reloader.reload() } label: { Label("Reload", systemImage: "arrow.clockwise") }
                    .help("Reload (⌘R)")
            }
            ToolbarItem(placement: .primaryAction) { AccountMenu() }
        }
        .sheet(isPresented: $searching) { QuickFind() }
        .environment(navigator)
        .focusedSceneValue(\.navigator, navigator)
        .task(id: reloader.tick) {
            if let count = try? await store.convex.unreadCount() { navigator.unread = Int(count.count) }
        }
        .task(id: store.access?.user?.id) {
            // Look for a new version in the background: now, then every three hours while signed in.
            while !Task.isCancelled {
                await MacUpdater.shared.check(store, quiet: true)
                try? await Task.sleep(for: .seconds(3 * 3600))
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            // Also when the app comes back to the front (at most every 30 minutes).
            Task { await MacUpdater.shared.check(store, quiet: true) }
        }
        .onChange(of: MacUpdater.shared.openRequested) { _, requested in
            guard requested else { return }
            MacUpdater.shared.openRequested = false
            openWindow(id: "updates")
        }
        .task(id: taps.pending) {
            guard let tap = taps.pending else { return }
            taps.pending = nil
            if let id = tap.notificationId { try? await store.convex.markRead(id) }
            navigator.open(href: tap.href)
        }
        .onChange(of: store.modules) { _, _ in
            if let section = navigator.section, !store.visible(section), section != .bugReports, section != .imports {
                navigator.go(.dashboard)
            }
        }
    }
}

struct MacSidebar: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator

    var body: some View {
        @Bindable var navigator = navigator
        let sections = store.visibleSections.filter { !$0.ssoOnly || (ssoAddon ?? true) }
        List(selection: $navigator.section) {
            CompanyHeader()
            ForEach(MacSectionGroup.allCases) { group in
                let items = sections.filter { $0.group == group }
                if !items.isEmpty {
                    Section(group.label, isExpanded: expanded(group)) {
                        ForEach(items) { section in
                            Label(section.label, systemImage: section.systemImage)
                                .badge(section == .inbox && navigator.unread > 0 ? navigator.unread : 0)
                                .tag(section)
                        }
                    }
                }
            }
        }
        .listStyle(.sidebar)
        .task(id: store.access?.company?.slug) {
            guard store.can("admin.access"), let billing = try? await store.convex.billing() else { return }
            ssoAddon = billing.legacy || billing.addons.contains("entra")
        }
    }

    /// The Entra SSO add-on; nil until billing loads (nothing hidden yet), like the web.
    @State private var ssoAddon: Bool?

    /// Sidebar groups the person collapsed, remembered between launches.
    @AppStorage("nidus.sidebar.collapsed") private var collapsed = ""

    private func expanded(_ group: MacSectionGroup) -> Binding<Bool> {
        Binding(
            get: { !collapsed.split(separator: ",").contains(Substring(group.rawValue)) },
            set: { open in
                var set = Set(collapsed.split(separator: ",").map(String.init))
                if open { set.remove(group.rawValue) } else { set.insert(group.rawValue) }
                collapsed = set.sorted().joined(separator: ",")
            }
        )
    }
}

private struct CompanyHeader: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.brand) private var brand

    var body: some View {
        HStack(spacing: 10) {
            BrandMark(company: store.access?.company, theme: brand, size: 30)
            VStack(alignment: .leading, spacing: 0) {
                Text(store.access?.company?.brandName ?? "Nidus").font(.headline).lineLimit(1)
                Text(store.access?.user?.displayName ?? "").font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            if store.isDemo {
                Spacer()
                StatusBadge(text: "Demo", tone: .warn)
            }
        }
        .padding(.vertical, 6)
        .selectionDisabled()
    }
}

struct AccountMenu: View {
    @Environment(SessionStore.self) private var store
    @Environment(Navigator.self) private var navigator
    @Environment(\.openSettings) private var openSettings

    var body: some View {
        Menu {
            Text(store.access?.user?.displayName ?? "")
            if let email = store.access?.user?.email { Text(email) }
            Divider()
            Button("Account Settings…") { openSettings() }
            Button("Report a Bug…") { navigator.go(.bugReports) }
            if store.can("assets.write") || store.can("inventory.write"), store.has("imports") {
                Button("Import CSV…") { navigator.go(.imports) }
            }
            Divider()
            if store.isDemo {
                Button("Leave Demo") { Task { await store.exitDemo() } }
            } else {
                Button("Sign Out") { Task { await store.signOut() } }
            }
        } label: {
            Label("Account", systemImage: "person.crop.circle")
        }
    }
}

// MARK: - Focused values and commands

extension FocusedValues {
    @Entry var navigator: Navigator?
}

struct NidusCommands: Commands {
    let store: SessionStore
    let reloader: Reloader
    @FocusedValue(\.navigator) private var navigator
    @Environment(\.openWindow) private var openWindow

    var body: some Commands {
        CommandGroup(after: .appInfo) {
            Button("Check for Updates…") { openWindow(id: "updates") }
        }
        CommandGroup(after: .toolbar) {
            Button("Reload") { reloader.reload() }
                .keyboardShortcut("r", modifiers: .command)
        }
        CommandMenu("Go") {
            ForEach(MacSection.allCases.filter { $0.shortcut != nil }) { section in
                Button(section.label) { navigator?.go(section) }
                    .keyboardShortcut(section.shortcut!, modifiers: .command)
                    .disabled(navigator == nil || !store.visible(section))
            }
            Divider()
            Button("Back") { if navigator?.path.isEmpty == false { navigator?.path.removeLast() } }
                .keyboardShortcut("[", modifiers: .command)
                .disabled(navigator?.path.isEmpty ?? true)
        }
        CommandGroup(replacing: .help) {
            Link("Nidus User Guide", destination: URL(string: "https://nidus.sh/doc")!)
            Button("Report a Bug…") { navigator?.go(.bugReports) }.disabled(navigator == nil)
        }
    }
}

/// A record in its own window (File → Open in New Window).
struct RecordWindow: View {
    @Environment(SessionStore.self) private var store
    let route: MacRoute?
    @State private var navigator = Navigator()

    var body: some View {
        @Bindable var navigator = navigator
        Group {
            if store.phase == .signedIn, let route {
                NavigationStack(path: $navigator.path) {
                    RouteView(route: route)
                        .navigationDestination(for: MacRoute.self) { RouteView(route: $0) }
                }
            } else {
                MacSplash()
            }
        }
        .environment(navigator)
        .focusedSceneValue(\.navigator, navigator)
        .tint(store.theme.tint)
        .environment(\.brand, store.theme)
        .task { if store.phase == .restoring { await store.restore() } }
    }
}
