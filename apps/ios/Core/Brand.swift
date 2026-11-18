import SwiftUI
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

/// Hex brand colors and the contrast rules from `apps/web/src/lib/brand-theme.ts`.
struct RGB: Equatable {
    var r: Double, g: Double, b: Double

    static let white = RGB(r: 255, g: 255, b: 255)
    static let ink = RGB(r: 24, g: 24, b: 27)
    /// The darkest light-mode and lightest dark-mode surface brand text sits on.
    static let lightSurface = RGB(r: 0xEC, g: 0xEC, b: 0xEF)
    static let darkSurface = RGB(r: 0x26, g: 0x26, b: 0x2C)

    init(r: Double, g: Double, b: Double) { self.r = r; self.g = g; self.b = b }

    init?(hex: String?) {
        guard let hex else { return nil }
        var text = hex.trimmingCharacters(in: .whitespaces)
        if text.hasPrefix("#") { text.removeFirst() }
        if text.count == 3 { text = text.map { "\($0)\($0)" }.joined() }
        guard text.count == 6, let value = UInt32(text, radix: 16) else { return nil }
        r = Double((value >> 16) & 0xFF)
        g = Double((value >> 8) & 0xFF)
        b = Double(value & 0xFF)
    }

    init(_ color: Color) {
        var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0, alpha: CGFloat = 0
        #if canImport(UIKit)
        UIColor(color).resolvedColor(with: UITraitCollection(userInterfaceStyle: .light))
            .getRed(&red, green: &green, blue: &blue, alpha: &alpha)
        #else
        var resolved = NSColor(color)
        NSAppearance(named: .aqua)?.performAsCurrentDrawingAppearance {
            resolved = NSColor(color).usingColorSpace(.sRGB) ?? resolved
        }
        (resolved.usingColorSpace(.sRGB) ?? resolved).getRed(&red, green: &green, blue: &blue, alpha: &alpha)
        #endif
        r = Double(red * 255); g = Double(green * 255); b = Double(blue * 255)
    }

    var hex: String {
        func channel(_ v: Double) -> String { String(format: "%02x", Int(max(0, min(255, v.rounded())))) }
        return "#" + channel(r) + channel(g) + channel(b)
    }

    var color: Color { Color(red: r / 255, green: g / 255, blue: b / 255) }

    var luminance: Double {
        func linear(_ c: Double) -> Double {
            let v = c / 255
            return v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
    }

    func contrast(with other: RGB) -> Double {
        let (high, low) = luminance > other.luminance ? (luminance, other.luminance) : (other.luminance, luminance)
        return (high + 0.05) / (low + 0.05)
    }

    func mixed(toward other: RGB, _ amount: Double) -> RGB {
        RGB(r: r + (other.r - r) * amount, g: g + (other.g - g) * amount, b: b + (other.b - b) * amount)
    }

    /// Shifted toward white or ink just far enough to read on `surface` (AA, 4.5:1).
    func readable(on surface: RGB, minimum: Double = 4.5) -> RGB {
        if contrast(with: surface) >= minimum { return self }
        let toward = surface.luminance < 0.5 ? RGB.white : RGB.ink
        for step in 1...48 {
            let candidate = mixed(toward: toward, Double(step) / 48)
            if candidate.contrast(with: surface) >= minimum { return candidate }
        }
        return toward
    }

    /// Text or icons on top of this color.
    var foreground: RGB { contrast(with: .white) >= contrast(with: .ink) ? .white : .ink }
}

/// The colors the app paints with: the person's own override, else the company's.
struct BrandTheme: Equatable {
    var primary: RGB
    var accent: RGB

    static let nidus = BrandTheme(primary: RGB(hex: "#143531")!, accent: RGB(hex: "#1f8a7b")!)

    init(primary: RGB, accent: RGB) {
        self.primary = primary
        self.accent = accent
    }

    init(access: MyAccess?) {
        let company = access?.company
        self.primary = RGB(hex: access?.appearance?.primaryColor) ?? RGB(hex: company?.primaryColor) ?? BrandTheme.nidus.primary
        self.accent = RGB(hex: access?.appearance?.accentColor) ?? RGB(hex: company?.accentColor) ?? BrandTheme.nidus.accent
    }

    /// The app tint: the primary, kept readable in both modes (like `text-brand` on the web).
    var tint: Color { Self.adaptive { primary.readable(on: $0) } }

    /// Highlights (KPI icons, unread dots, selection rings), readable in both modes.
    var highlight: Color { Self.adaptive { accent.readable(on: $0, minimum: 3) } }

    /// A color that follows light and dark mode; `pick` gets the surface it sits on.
    private static func adaptive(_ pick: @escaping (RGB) -> RGB) -> Color {
        #if canImport(UIKit)
        Color(UIColor { traits in
            let rgb = pick(traits.userInterfaceStyle == .dark ? .darkSurface : .lightSurface)
            return UIColor(red: rgb.r / 255, green: rgb.g / 255, blue: rgb.b / 255, alpha: 1)
        })
        #else
        Color(NSColor(name: nil) { appearance in
            let dark = appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
            let rgb = pick(dark ? .darkSurface : .lightSurface)
            return NSColor(srgbRed: rgb.r / 255, green: rgb.g / 255, blue: rgb.b / 255, alpha: 1)
        })
        #endif
    }

    static let primaryPresets = ["#18181b", "#143531", "#1d3557", "#334155", "#1e4d2b", "#5b2333", "#4a3220", "#0f4c4c"]
    static let accentPresets = ["#f59e0b", "#1f8a7b", "#2a9d8f", "#0e7490", "#1d6fb8", "#4d7c0f", "#c2410c", "#be3455"]
}

extension EnvironmentValues {
    @Entry var brand: BrandTheme = .nidus
}

/// Brand mark: the company logo when there is one, else the initials on the primary color.
struct BrandMark: View {
    let company: MyAccess.Company?
    var theme: BrandTheme
    var size: CGFloat = 32

    var body: some View {
        Group {
            if let url = company?.logoUrl.flatMap(URL.init(string:)) {
                AsyncImage(url: url) { image in
                    image.resizable().scaledToFit().padding(size * 0.12)
                } placeholder: {
                    Color.clear
                }
                .background(RGB(hex: company?.logoBackgroundColor)?.color ?? .white)
            } else {
                Text(initials)
                    .font(.system(size: size * 0.4, weight: .bold))
                    .foregroundStyle(theme.primary.foreground.color)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(theme.primary.color)
            }
        }
        .frame(width: size, height: size)
        .clipShape(.rect(cornerRadius: size * 0.25))
    }

    private var initials: String {
        let name = company?.brandName ?? "Nidus"
        return name.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined().uppercased()
    }
}
