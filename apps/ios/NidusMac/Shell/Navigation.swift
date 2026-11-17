import SwiftUI

/// A record or sub-page pushed onto the detail column (or opened in its own window).
nonisolated enum MacRoute: Hashable, Codable {
    case asset(ConvexID)
    case stock(ConvexID)
    case location(ConvexID)
    case category(ConvexID)
    case invoice(ConvexID)
    /// An account holder (`people:get`); `personId` links their directory record.
    case account(userId: ConvexID, personId: ConvexID?)
    case directoryPerson(ConvexID)
    case project(ConvexID)
    case trip(ConvexID)
    case receipt(ConvexID)
    case user(ConvexID)
    case license(ConvexID)
    case contract(ConvexID)
    case checklist(ConvexID)
    case vehicle(ConvexID)
    case mileageStatement
    case inventoryActivity
    case loanerDesk
    case section(MacSection)
}

/// Sidebar destinations. Mirrors `NAV_ITEMS` in apps/web/src/lib/navigation.ts (platform-operator pages are web only).
nonisolated enum MacSection: String, Hashable, Codable, CaseIterable, Identifiable {
    case dashboard, inbox, scan
    case assets, inventory, invoices, licenses, contracts, repairs, locations, categories
    case projects, mileage, time, vehicles, approvals
    case discovery, people, receipts, lifecycle, loaners, support, reports, budgets, exports, imports
    case users, groups, entra, integrations, alerts, features, billing, finance, ai, api, audit, branding, ownerRecovery, featureRequests
    case bugReports

    var id: String { rawValue }

    var label: String {
        switch self {
        case .dashboard: "Dashboard"
        case .inbox: "Inbox"
        case .scan: "Scan"
        case .assets: "Assets"
        case .inventory: "Inventory"
        case .invoices: "Invoices"
        case .licenses: "Licenses"
        case .contracts: "Contracts"
        case .repairs: "Repairs"
        case .locations: "Locations"
        case .categories: "Categories"
        case .projects: "Projects"
        case .mileage: "Mileage"
        case .time: "Time"
        case .vehicles: "Vehicles"
        case .approvals: "Approvals"
        case .discovery: "Discovery"
        case .people: "People"
        case .receipts: "Receipts"
        case .lifecycle: "Onboarding"
        case .loaners: "Loaners"
        case .support: "Support"
        case .reports: "Reports"
        case .budgets: "Budgets"
        case .exports: "Exports"
        case .imports: "Import"
        case .users: "Users"
        case .groups: "Groups"
        case .entra: "Entra"
        case .integrations: "Integrations"
        case .alerts: "Alerts"
        case .features: "Features"
        case .billing: "Billing"
        case .finance: "Finance"
        case .ai: "AI"
        case .api: "API and webhooks"
        case .audit: "Audit"
        case .branding: "Branding"
        case .ownerRecovery: "Owner recovery"
        case .featureRequests: "Feature requests"
        case .bugReports: "Bug reports"
        }
    }

    var systemImage: String {
        switch self {
        case .dashboard: "square.grid.2x2"
        case .inbox: "tray"
        case .scan: "barcode.viewfinder"
        case .assets: "shippingbox"
        case .inventory: "archivebox"
        case .invoices: "doc.text"
        case .licenses: "key"
        case .contracts: "signature"
        case .repairs: "wrench.and.screwdriver"
        case .locations: "mappin.and.ellipse"
        case .categories: "tag"
        case .projects: "folder"
        case .mileage: "gauge.with.dots.needle.67percent"
        case .time: "clock"
        case .vehicles: "car"
        case .approvals: "checkmark.seal"
        case .discovery: "dot.radiowaves.left.and.right"
        case .people: "person.2"
        case .receipts: "doc.badge.ellipsis"
        case .lifecycle: "checklist"
        case .loaners: "laptopcomputer"
        case .support: "lifepreserver"
        case .reports: "chart.bar"
        case .budgets: "banknote"
        case .exports: "square.and.arrow.down"
        case .imports: "square.and.arrow.up"
        case .users: "person.crop.circle"
        case .groups: "person.3"
        case .entra: "key.horizontal"
        case .integrations: "puzzlepiece.extension"
        case .alerts: "bell"
        case .features: "switch.2"
        case .billing: "creditcard"
        case .finance: "building.columns"
        case .ai: "sparkles"
        case .api: "network"
        case .audit: "scroll"
        case .branding: "paintpalette"
        case .ownerRecovery: "lock.shield"
        case .featureRequests: "lightbulb"
        case .bugReports: "ladybug"
        }
    }

    /// Permission the web requires (`permission` / `anyPermission` in navigation.ts).
    var permissions: [String] {
        switch self {
        case .inbox: ["notifications.read"]
        case .scan, .invoices, .categories, .locations: ["assets.read", "inventory.read"]
        case .assets, .licenses, .contracts, .repairs: ["assets.read"]
        case .imports: ["assets.write", "inventory.write"]
        case .inventory: ["inventory.read"]
        case .discovery: ["discovery.read"]
        case .people, .lifecycle: ["people.read"]
        case .receipts: ["acknowledgments.respond"]
        case .projects: ["projects.read"]
        case .approvals: ["timesheets.approve"]
        case .support: ["support.read"]
        case .reports, .budgets: ["reports.read"]
        case .exports: ["assets.read", "inventory.read", "support.read"]
        case .users, .groups, .entra, .integrations, .alerts, .features, .billing, .finance, .ai, .api, .audit,
             .branding, .ownerRecovery, .featureRequests: ["admin.access"]
        case .dashboard, .mileage, .time, .vehicles, .loaners, .bugReports: []
        }
    }

    /// Company module (#86) the section needs.
    var feature: String? {
        switch self {
        case .invoices: "invoices"
        case .licenses: "licenses"
        case .contracts: "contracts"
        case .repairs: "maintenance"
        case .inventory: "inventory"
        case .discovery: "discovery"
        case .loaners: "loaners"
        case .lifecycle: "lifecycle"
        case .receipts: "receipts"
        case .projects: "projects"
        case .mileage: "mileage"
        case .time: "timeLog"
        case .vehicles: "vehicles"
        case .approvals: "approvals"
        case .support: "support"
        case .reports, .budgets: "reports"
        case .exports: "exports"
        case .imports: "imports"
        default: nil
        }
    }

    /// Company-wide pages a location-scoped person cannot use (#66).
    var companyWide: Bool { self == .reports || self == .budgets || self == .exports }

    var ssoOnly: Bool { self == .groups || self == .entra }

    var group: MacSectionGroup {
        switch self {
        case .dashboard, .inbox, .scan: .overview
        case .assets, .inventory, .invoices, .licenses, .contracts, .repairs, .locations, .categories: .catalog
        case .projects, .mileage, .time, .vehicles, .approvals: .work
        case .discovery, .people, .receipts, .lifecycle, .loaners, .support, .reports, .budgets, .exports, .imports, .bugReports: .operations
        default: .admin
        }
    }

    /// Keyboard shortcut in the Go menu (⌘1…⌘9).
    var shortcut: KeyEquivalent? {
        switch self {
        case .dashboard: "1"
        case .inbox: "2"
        case .assets: "3"
        case .inventory: "4"
        case .people: "5"
        case .locations: "6"
        case .reports: "7"
        case .projects: "8"
        case .scan: "9"
        default: nil
        }
    }
}

nonisolated enum MacSectionGroup: String, CaseIterable, Identifiable {
    case overview, catalog, work, operations, admin
    var id: String { rawValue }
    var label: String {
        switch self {
        case .overview: "Overview"
        case .catalog: "Catalog"
        case .work: "Projects & field"
        case .operations: "Operations"
        case .admin: "Administration"
        }
    }
}

extension SessionStore {
    func can(_ permission: String) -> Bool { access?.permissions.contains(permission) ?? false }
    func canAny(_ permissions: [String]) -> Bool { permissions.isEmpty || permissions.contains(where: can) }

    var isLocationScoped: Bool { access?.locationScope != nil }

    /// Sidebar sections this person can open, like `visibleNavItems` on the web.
    func visible(_ section: MacSection) -> Bool {
        if isLocationScoped && section.companyWide { return false }
        if let feature = section.feature, !has(feature) { return false }
        // Owner recovery is for the owner too; the server decides what they can do there.
        return canAny(section.permissions)
    }

    var visibleSections: [MacSection] { MacSection.allCases.filter { visible($0) && $0 != .bugReports && $0 != .imports } }
}

/// Where the detail column is: the sidebar section and the records pushed on it.
@Observable
final class Navigator {
    var section: MacSection? = .dashboard {
        didSet { if oldValue != section { path = [] } }
    }
    var path: [MacRoute] = []
    /// A global search typed in the toolbar; Assets and People read it.
    var searchText = ""
    var unread = 0

    func go(_ section: MacSection) {
        self.section = section
        path = []
    }

    func open(_ route: MacRoute) {
        if case let .section(section) = route {
            go(section)
        } else {
            path.append(route)
        }
    }

    /// A web path from an alert or a push (`/assets/<id>`, `/inventory/<id>`, …).
    func open(href: String?) {
        guard let href, let route = Self.route(for: href) else {
            go(.inbox)
            return
        }
        open(route)
    }

    static func route(for href: String) -> MacRoute? {
        let path = href.split(separator: "?").first.map(String.init) ?? href
        let parts = path.split(separator: "/").map(String.init)
        guard let head = parts.first else { return nil }
        let id = parts.count > 1 ? parts[1] : nil
        switch (head, id) {
        case ("assets", let id?) where id != "new": return .asset(id)
        case ("inventory", let id?): return .stock(id)
        case ("locations", let id?): return .location(id)
        case ("categories", let id?): return .category(id)
        case ("invoices", let id?): return .invoice(id)
        case ("projects", let id?): return .project(id)
        case ("mileage", "statement"): return .mileageStatement
        case ("mileage", let id?): return .trip(id)
        case ("receipts", let id?): return .receipt(id)
        case ("licenses", let id?): return .license(id)
        case ("contracts", let id?): return .contract(id)
        case ("lifecycle", let id?): return .checklist(id)
        case ("vehicles", let id?): return .vehicle(id)
        case ("people", "directory"): return parts.count > 2 ? .directoryPerson(parts[2]) : .section(.people)
        case ("people", let id?): return .account(userId: id, personId: nil)
        case ("admin", "users"): return parts.count > 2 ? .user(parts[2]) : .section(.users)
        case ("admin", let id?): return MacSection.allCases.first { $0.rawValue.lowercased() == id.replacingOccurrences(of: "-", with: "").lowercased() }.map(MacRoute.section)
        default:
            return MacSection(rawValue: head).map(MacRoute.section)
        }
    }
}
