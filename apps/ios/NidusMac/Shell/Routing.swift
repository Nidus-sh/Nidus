import SwiftUI

/// The root page of a sidebar section.
struct SectionRoot: View {
    let section: MacSection

    var body: some View {
        content
            .navigationTitle(section.label)
    }

    @ViewBuilder private var content: some View {
        switch section {
        case .dashboard: DashboardView()
        case .inbox: InboxView()
        case .scan: ScanView()
        case .assets: AssetsView()
        case .inventory: InventoryView()
        case .invoices: InvoicesView()
        case .locations: LocationsView()
        case .categories: CategoriesView()
        case .people: PeopleView()
        case .receipts: ReceiptsView()
        case .licenses: LicensesView()
        case .contracts: ContractsView()
        case .repairs: RepairsView()
        case .loaners: LoanersView()
        case .lifecycle: LifecycleView()
        case .projects: ProjectsView()
        case .mileage: MileageView()
        case .time: TimeView()
        case .vehicles: VehiclesView()
        case .approvals: ApprovalsView()
        case .discovery: DiscoveryView()
        case .support: SupportView()
        case .reports: ReportsView()
        case .budgets: BudgetsView()
        case .exports: ExportsView()
        case .imports: ImportView()
        case .bugReports: BugReportsView()
        case .users: UsersAdminView()
        case .groups: GroupsAdminView()
        case .entra: EntraAdminView()
        case .integrations: IntegrationsAdminView()
        case .alerts: AlertsAdminView()
        case .features: FeaturesAdminView()
        case .billing: BillingAdminView()
        case .finance: FinanceAdminView()
        case .ai: AIAdminView()
        case .api: APIAdminView()
        case .audit: AuditLogView()
        case .branding: BrandingAdminView()
        case .ownerRecovery: OwnerRecoveryAdminView()
        case .featureRequests: FeatureRequestsAdminView()
        }
    }
}

/// A pushed record or sub-page.
struct RouteView: View {
    let route: MacRoute

    var body: some View {
        switch route {
        case let .section(section): SectionRoot(section: section)
        case let .asset(id): AssetDetailPage(id: id)
        case let .stock(id): StockDetailPage(id: id)
        case let .location(id): LocationDetailPage(id: id)
        case let .category(id): CategoryDetailPage(id: id)
        case let .invoice(id): InvoiceDetailPage(id: id)
        case let .account(userId, personId): AccountPersonPage(userId: userId, personId: personId)
        case let .directoryPerson(id): DirectoryPersonPage(personId: id)
        case let .receipt(id): ReceiptDetailPage(id: id)
        case .inventoryActivity: InventoryActivityView()
        case let .license(id): LicenseDetailPage(id: id)
        case let .contract(id): ContractDetailPage(id: id)
        case let .checklist(id): ChecklistDetailPage(id: id)
        case .loanerDesk: LoanerDeskView()
        case .categoryTemplates: CategoryTemplatesView()
        case let .project(id): ProjectDetailPage(id: id)
        case let .trip(id): TripDetailPage(id: id)
        case let .vehicle(id): VehicleDetailPage(id: id)
        case .mileageStatement: MileageStatementView()
        case let .user(id): UserAdminPage(id: id)
        }
    }
}
