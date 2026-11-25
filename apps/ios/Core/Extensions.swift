import Foundation

extension Double {
    /// Convex timestamps are milliseconds since 1970.
    var date: Date { Date(timeIntervalSince1970: self / 1000) }
    var millisDate: Date { date }
    var whole: String { Int(self).formatted() }
}

extension Date {
    var millis: Double { (timeIntervalSince1970 * 1000).rounded() }

    /// UTC midnight of the calendar day this date shows here, the way the web stores a
    /// picked day (purchase date, warranty end, invoice date). Saving local time instead
    /// shifts the day for anyone west of UTC.
    var utcMidnightMillis: Double {
        let parts = Calendar.current.dateComponents([.year, .month, .day], from: self)
        return (DayMath.utc.date(from: parts) ?? self).millis
    }
}

extension Double {
    /// For a day stored as UTC midnight: the same calendar day here, for a date picker.
    var localDayFromUTC: Date {
        let parts = DayMath.utc.dateComponents([.year, .month, .day], from: date)
        return Calendar.current.date(from: parts) ?? date
    }

    /// A day stored as UTC midnight, written as that calendar day ("Feb 1, 2025").
    var storedDayText: String {
        var style = Date.FormatStyle(date: .abbreviated, time: .omitted)
        style.timeZone = DayMath.utc.timeZone
        return date.formatted(style)
    }
}

enum DayMath {
    static let utc: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        return calendar
    }()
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
