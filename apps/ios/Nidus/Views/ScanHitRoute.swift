extension ScanHit {
    var route: Route {
        switch self {
        case let .asset(id, _, _): .asset(id)
        case let .stock(id, _, _): .stock(id)
        case let .location(id, _, _): .location(id)
        }
    }
}
