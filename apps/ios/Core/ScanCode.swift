import Foundation

/// Swift port of `normalizeScanCode` in `packages/shared/src/scan.ts`.
/// Keep the two in step.
enum ScanCode {
    static let maxLength = 80

    static func normalize(_ raw: String) -> String {
        var text = String(String.UnicodeScalarView(raw.unicodeScalars.filter { scalar in
            !(scalar.value <= 0x1F || (0x7F...0x9F).contains(scalar.value))
        })).trimmingCharacters(in: .whitespaces)

        // AIM symbology identifier such as `]Q1` or `]C1`.
        if text.count >= 3, text.first == "]" {
            let chars = Array(text)
            if chars[1].isASCII, chars[1].isLetter, chars[2].isASCII, chars[2].isLetter || chars[2].isNumber {
                text = String(text.dropFirst(3)).trimmingCharacters(in: .whitespaces)
            }
        }
        if text.count >= 2, text.hasPrefix("\""), text.hasSuffix("\"") {
            text = String(text.dropFirst().dropLast()).trimmingCharacters(in: .whitespaces)
        }
        guard !text.isEmpty else { return "" }

        let normalized: String
        if let match = text.wholeMatch(of: /(?i)(LOC|SKU)\s*:\s*(.*)/) {
            let rest = String(match.2).trimmingCharacters(in: .whitespaces)
            normalized = rest.isEmpty ? "" : "\(match.1.uppercased()):\(rest.uppercased())"
        } else {
            normalized = text.uppercased()
        }
        return normalized.count > maxLength ? "" : normalized
    }
}
