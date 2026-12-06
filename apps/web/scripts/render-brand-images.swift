import AppKit
import CoreGraphics

// Renders the Nidus brand rasters from the nest mark in apps/web/src/components/brand-mark.tsx.
// Same geometry and colors as apps/ios/scripts/render-app-icon.swift.
//
//   swift apps/web/scripts/render-brand-images.swift apps/web/public
//
// Writes favicon-16/32/48.png, apple-touch-icon.png, android-chrome-192.png,
// android-chrome-512.png, android-chrome-maskable-512.png and og-image.png (1200x630).
// Then run pack-favicon-ico.py for favicon.ico. favicon.svg and logo.svg are hand-written
// with the same paths.

let amber: UInt32 = 0xf59e0b
let white: UInt32 = 0xfafafa
let bronze: UInt32 = 0xb45309
let ink: UInt32 = 0x18181b
let muted: UInt32 = 0xa1a1aa

func color(_ hex: UInt32, _ alpha: CGFloat = 1) -> CGColor {
    CGColor(
        srgbRed: CGFloat((hex >> 16) & 0xff) / 255,
        green: CGFloat((hex >> 8) & 0xff) / 255,
        blue: CGFloat(hex & 0xff) / 255,
        alpha: alpha
    )
}

func makeContext(width: Int, height: Int, opaque: Bool) -> CGContext {
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    let info: CGImageAlphaInfo = opaque ? .noneSkipLast : .premultipliedLast
    return CGContext(
        data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
        space: space, bitmapInfo: info.rawValue
    )!
}

func writePNG(_ ctx: CGContext, to path: String) {
    let rep = NSBitmapImageRep(cgImage: ctx.makeImage()!)
    try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: path))
    print("wrote \(path)")
}

/// Draws the nest mark. `origin` is the bottom-left of a 32-unit box that is `side` points wide.
/// Unit coordinates are SVG-style (y down), so the mark reads upright in an unflipped context.
/// `nudge` moves it down by that many units, since the mark sits a little high in its box.
func drawMark(_ ctx: CGContext, origin: CGPoint, side: CGFloat, nudge: CGFloat = 0.4) {
    let s = side / 32
    func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
        CGPoint(x: origin.x + x * s, y: origin.y + (32 - y - nudge) * s)
    }
    func stroke(_ path: CGPath, _ hex: UInt32, _ width: CGFloat) {
        ctx.addPath(path)
        ctx.setStrokeColor(color(hex))
        ctx.setLineWidth(width * s)
        ctx.strokePath()
    }
    ctx.setLineCap(.round)

    // Top arc: M5.5 14.2c2.1-5.6 6-8.7 10.5-8.7s8.4 3.1 10.5 8.7
    let arc = CGMutablePath()
    arc.move(to: p(5.5, 14.2))
    arc.addCurve(to: p(16, 5.5), control1: p(7.6, 8.6), control2: p(11.5, 5.5))
    arc.addCurve(to: p(26.5, 14.2), control1: p(20.5, 5.5), control2: p(24.4, 8.6))
    stroke(arc, amber, 1.9)

    // Outer smile: M7.2 18.2c1.8 3.8 5 6 8.8 6s7-2.2 8.8-6
    let smile = CGMutablePath()
    smile.move(to: p(7.2, 18.2))
    smile.addCurve(to: p(16, 24.2), control1: p(9.0, 22.0), control2: p(12.2, 24.2))
    smile.addCurve(to: p(24.8, 18.2), control1: p(19.8, 24.2), control2: p(23.0, 22.0))
    stroke(smile, white, 1.9)

    // Inner smile: M10.6 19.6c1.2 2 3.1 3.1 5.4 3.1s4.2-1.1 5.4-3.1
    let inner = CGMutablePath()
    inner.move(to: p(11.3, 19.2))
    inner.addCurve(to: p(16, 21.9), control1: p(12.4, 20.9), control2: p(14.0, 21.9))
    inner.addCurve(to: p(20.7, 19.2), control1: p(18.0, 21.9), control2: p(19.6, 20.9))
    stroke(inner, bronze, 1.4)

    // Dot
    let center = p(16, 14)
    let r = 2.3 * s
    ctx.setFillColor(color(white))
    ctx.fillEllipse(in: CGRect(x: center.x - r, y: center.y - r, width: 2 * r, height: 2 * r))
}

/// Square icon on the dark ink tile. `fill` is how much of the square the 32-unit box takes.
func renderSquare(size: Int, fill: CGFloat, to path: String) {
    let ctx = makeContext(width: size, height: size, opaque: true)
    let edge = CGFloat(size)
    ctx.setFillColor(color(ink))
    ctx.fill(CGRect(x: 0, y: 0, width: edge, height: edge))
    let side = edge * fill
    drawMark(ctx, origin: CGPoint(x: (edge - side) / 2, y: (edge - side) / 2), side: side)
    writePNG(ctx, to: path)
}

func text(_ string: String, _ font: NSFont, _ hex: UInt32, kern: CGFloat = 0) -> NSAttributedString {
    NSAttributedString(string: string, attributes: [
        .font: font,
        .foregroundColor: NSColor(cgColor: color(hex))!,
        .kern: kern,
    ])
}

/// The 1200x630 social card: the mark and wordmark, the tagline pill, a headline and the URL line.
func renderOpenGraph(to path: String) {
    let width: CGFloat = 1200
    let height: CGFloat = 630
    let ctx = makeContext(width: Int(width), height: Int(height), opaque: true)
    ctx.setFillColor(color(ink))
    ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))

    // Warm glow in the top-right and a fainter one in the bottom-left.
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    let glow = CGGradient(colorsSpace: space, colors: [color(amber, 0.26), color(amber, 0)] as CFArray, locations: [0, 1])!
    ctx.drawRadialGradient(glow, startCenter: CGPoint(x: 1040, y: 600), startRadius: 0,
                           endCenter: CGPoint(x: 1040, y: 600), endRadius: 640, options: [])
    let faint = CGGradient(colorsSpace: space, colors: [color(amber, 0.10), color(amber, 0)] as CFArray, locations: [0, 1])!
    ctx.drawRadialGradient(faint, startCenter: CGPoint(x: 0, y: 0), startRadius: 0,
                           endCenter: CGPoint(x: 0, y: 0), endRadius: 520, options: [])

    // Mark and wordmark
    drawMark(ctx, origin: CGPoint(x: 80, y: 470), side: 64)
    let ns = NSGraphicsContext(cgContext: ctx, flipped: false)
    NSGraphicsContext.current = ns
    text("Nidus", NSFont.systemFont(ofSize: 46, weight: .semibold), white, kern: -0.5)
        .draw(at: NSPoint(x: 164, y: 484))

    // Tagline pill
    let pill = CGRect(x: 80, y: 380, width: 384, height: 52)
    let pillPath = CGPath(roundedRect: pill, cornerWidth: 26, cornerHeight: 26, transform: nil)
    ctx.addPath(pillPath)
    ctx.setFillColor(color(amber, 0.12))
    ctx.fillPath()
    ctx.addPath(pillPath)
    ctx.setStrokeColor(color(amber, 0.45))
    ctx.setLineWidth(1.5)
    ctx.strokePath()
    ctx.setFillColor(color(amber))
    ctx.fillEllipse(in: CGRect(x: 100, y: 401, width: 10, height: 10))
    text("BUILT BY IT, FOR IT", NSFont.monospacedSystemFont(ofSize: 22, weight: .medium), amber, kern: 3.5)
        .draw(at: NSPoint(x: 124, y: 396))

    // Headline
    let headline = NSFont.systemFont(ofSize: 68, weight: .bold)
    text("Asset & inventory management", headline, white, kern: -1).draw(at: NSPoint(x: 80, y: 226))
    text("for IT teams", headline, white, kern: -1).draw(at: NSPoint(x: 80, y: 146))

    // URL line
    let footer = NSFont.systemFont(ofSize: 28, weight: .regular)
    let host = text("nidus.sh", NSFont.systemFont(ofSize: 28, weight: .semibold), white)
    host.draw(at: NSPoint(x: 80, y: 62))
    let rest = text("   ·   Scanning · Labels · Custody · Reports · White-label", footer, muted)
    rest.draw(at: NSPoint(x: 80 + host.size().width, y: 62))

    NSGraphicsContext.current = nil
    writePNG(ctx, to: path)
}

/// X header banner, 1500x500. The text sits in the middle so mobile crops keep it.
func renderXHeader(to path: String) {
    let width: CGFloat = 1500
    let height: CGFloat = 500
    let ctx = makeContext(width: Int(width), height: Int(height), opaque: true)
    ctx.setFillColor(color(ink))
    ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    let glow = CGGradient(colorsSpace: space, colors: [color(amber, 0.24), color(amber, 0)] as CFArray, locations: [0, 1])!
    ctx.drawRadialGradient(glow, startCenter: CGPoint(x: 1350, y: 520), startRadius: 0,
                           endCenter: CGPoint(x: 1350, y: 520), endRadius: 700, options: [])
    drawMark(ctx, origin: CGPoint(x: 210, y: 190), side: 120)
    NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
    text("Nidus", NSFont.systemFont(ofSize: 92, weight: .semibold), white, kern: -1)
        .draw(at: NSPoint(x: 360, y: 226))
    text("Asset & inventory management for IT teams", NSFont.systemFont(ofSize: 50, weight: .bold), white, kern: -0.5)
        .draw(at: NSPoint(x: 210, y: 120))
    text("Built by IT, for IT  ·  nidus.sh", NSFont.monospacedSystemFont(ofSize: 26, weight: .medium), amber, kern: 3)
        .draw(at: NSPoint(x: 210, y: 70))
    NSGraphicsContext.current = nil
    writePNG(ctx, to: path)
}

let dir = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "."
func out(_ name: String) -> String { dir + "/" + name }

for size in [16, 32, 48] {
    renderSquare(size: size, fill: 0.96, to: out("favicon-\(size).png"))
}
renderSquare(size: 180, fill: 0.84, to: out("apple-touch-icon.png"))
renderSquare(size: 192, fill: 0.84, to: out("android-chrome-192.png"))
renderSquare(size: 512, fill: 0.84, to: out("android-chrome-512.png"))
renderSquare(size: 512, fill: 0.84, to: out("android-chrome-maskable-512.png"))
renderOpenGraph(to: out("og-image.png"))

// Optional second argument: an X (Twitter) avatar and header, for uploading to the account. Not shipped.
if CommandLine.arguments.count > 2 {
    let xDir = CommandLine.arguments[2]
    renderSquare(size: 400, fill: 0.84, to: xDir + "/x-avatar-400.png")
    renderXHeader(to: xDir + "/x-header-1500x500.png")
}
