import Foundation

extension Double {
    /// Convex timestamps are milliseconds since 1970.
    var date: Date { Date(timeIntervalSince1970: self / 1000) }
    var millisDate: Date { date }
    var whole: String { Int(self).formatted() }
}

extension Date {
    var millis: Double { (timeIntervalSince1970 * 1000).rounded() }
}

extension String {
    var nilIfBlank: String? {
        let trimmed = trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }
}


extension SessionStore {
    func can(_ permission: String) -> Bool {
        access?.permissions.contains(permission) ?? false
    }
}
