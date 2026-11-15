import AppKit
import CoreGraphics

// Nidus nest mark (apps/web/src/components/brand-mark.tsx), 32-unit viewBox.
enum Variant { case light, dark, tinted }

func color(_ hex: UInt32, _ a: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: a)
}

func render(_ variant: Variant, to path: String, size: Int = 1024) {
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    let alpha: CGImageAlphaInfo = variant == .light ? .noneSkipLast : .premultipliedLast
    let ctx = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0, space: space,
                        bitmapInfo: alpha.rawValue)!
    // Flip to SVG coordinates (y down).
    ctx.translateBy(x: 0, y: CGFloat(size))
    ctx.scaleBy(x: 1, y: -1)

    switch variant {
    case .light:
        ctx.setFillColor(color(0x18181b))
        ctx.fill(CGRect(x: 0, y: 0, width: size, height: size))
    case .dark, .tinted:
        break // the system draws the background
    }

    // 32-unit viewBox mapped to 880 px, centered; the mark is ~58% of the icon.
    let scale: CGFloat = 860 / 32 * CGFloat(size) / 1024
    let offset = (CGFloat(size) - 32 * scale) / 2
    ctx.translateBy(x: offset, y: offset + 0.4 * scale) // nudge down: the mark sits a little high in its box
    ctx.scaleBy(x: scale, y: scale)
    ctx.setLineCap(.round)

    let arcColor: CGColor, mainColor: CGColor, innerColor: CGColor
    switch variant {
    case .light, .dark:
        arcColor = color(0xf59e0b); mainColor = color(0xfafafa); innerColor = color(0xb45309)
    case .tinted:
        // Grayscale: the system tints by brightness.
        arcColor = color(0xffffff); mainColor = color(0xffffff); innerColor = color(0xffffff, 0.55)
    }

    // Top arc: M5.5 14.2c2.1-5.6 6-8.7 10.5-8.7s8.4 3.1 10.5 8.7
    let arc = CGMutablePath()
    arc.move(to: CGPoint(x: 5.5, y: 14.2))
    arc.addCurve(to: CGPoint(x: 16, y: 5.5), control1: CGPoint(x: 7.6, y: 8.6), control2: CGPoint(x: 11.5, y: 5.5))
    arc.addCurve(to: CGPoint(x: 26.5, y: 14.2), control1: CGPoint(x: 20.5, y: 5.5), control2: CGPoint(x: 24.4, y: 8.6))
    ctx.addPath(arc); ctx.setStrokeColor(arcColor); ctx.setLineWidth(1.9); ctx.strokePath()

    // Outer smile: M7.2 18.2c1.8 3.8 5 6 8.8 6s7-2.2 8.8-6
    let smile = CGMutablePath()
    smile.move(to: CGPoint(x: 7.2, y: 18.2))
    smile.addCurve(to: CGPoint(x: 16, y: 24.2), control1: CGPoint(x: 9.0, y: 22.0), control2: CGPoint(x: 12.2, y: 24.2))
    smile.addCurve(to: CGPoint(x: 24.8, y: 18.2), control1: CGPoint(x: 19.8, y: 24.2), control2: CGPoint(x: 23.0, y: 22.0))
    ctx.addPath(smile); ctx.setStrokeColor(mainColor); ctx.setLineWidth(1.9); ctx.strokePath()

    // Inner smile: M10.6 19.6c1.2 2 3.1 3.1 5.4 3.1s4.2-1.1 5.4-3.1
    let inner = CGMutablePath()
    inner.move(to: CGPoint(x: 11.3, y: 19.2))
    inner.addCurve(to: CGPoint(x: 16, y: 21.9), control1: CGPoint(x: 12.4, y: 20.9), control2: CGPoint(x: 14.0, y: 21.9))
    inner.addCurve(to: CGPoint(x: 20.7, y: 19.2), control1: CGPoint(x: 18.0, y: 21.9), control2: CGPoint(x: 19.6, y: 20.9))
    ctx.addPath(inner); ctx.setStrokeColor(innerColor); ctx.setLineWidth(1.4); ctx.strokePath()

    // Dot
    ctx.setFillColor(mainColor)
    ctx.fillEllipse(in: CGRect(x: 16 - 2.3, y: 14 - 2.3, width: 4.6, height: 4.6))

    let image = ctx.makeImage()!
    let rep = NSBitmapImageRep(cgImage: image)
    try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: path))
}

let dir = CommandLine.arguments[1]
render(.light, to: dir + "/AppIcon.png")
render(.dark, to: dir + "/AppIcon-Dark.png")
render(.tinted, to: dir + "/AppIcon-Tinted.png")

// Launch screen and splash (`LaunchMark` image set): the mark alone, 120 pt, on the `LaunchBackground` color.
if CommandLine.arguments.count > 2 {
    let launch = CommandLine.arguments[2]
    render(.dark, to: launch + "/LaunchMark.png", size: 120)
    render(.dark, to: launch + "/LaunchMark@2x.png", size: 240)
    render(.dark, to: launch + "/LaunchMark@3x.png", size: 360)
}
