import Foundation

/// One unit of an issue that becomes an asset: its tag (suggested, editable) and serial.
nonisolated struct IssueUnitDraft: Identifiable, Hashable {
    let id = UUID()
    var assetTag = ""
    var serial = ""
    /// The person typed or scanned the tag, so a new suggestion never replaces it.
    var tagEdited = false
}

/// Shared by the iOS and Mac issue forms ("Create an asset for each unit").
nonisolated enum IssueAsAssets {
    /// `count` rows: kept rows stay, untouched tags take the server's suggestions.
    static func resized(_ rows: [IssueUnitDraft], count: Int, suggestions: [String]) -> [IssueUnitDraft] {
        guard count > 0 else { return [] }
        return (0..<count).map { index in
            var row = index < rows.count ? rows[index] : IssueUnitDraft()
            if !row.tagEdited, index < suggestions.count {
                row.assetTag = suggestions[index]
            }
            return row
        }
    }

    static func isValidCount(_ count: Int) -> Bool { (1...IssueAsAssetUnit.max).contains(count) }

    static func isComplete(_ rows: [IssueUnitDraft], count: Int) -> Bool {
        isValidCount(count) && rows.count == count
            && rows.allSatisfy { !$0.assetTag.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    }

    static func units(_ rows: [IssueUnitDraft]) -> [IssueAsAssetUnit] {
        rows.map { row in
            let serial = row.serial.trimmingCharacters(in: .whitespacesAndNewlines)
            return IssueAsAssetUnit(
                assetTag: row.assetTag.trimmingCharacters(in: .whitespacesAndNewlines),
                serial: serial.isEmpty ? nil : serial
            )
        }
    }
}
