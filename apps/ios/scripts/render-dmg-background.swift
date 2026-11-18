import AppKit
import CoreGraphics

// The DMG window background: brand dark, a heading, and an arrow from the app icon to Applications.
// Window 660×400 points; icons centered at (170, 190) and (490, 190) — keep in step with make-dmg.sh.
// Usage (from apps/ios/scripts):
//   swift render-dmg-background.swift dmg && tiffutil -cathidpicheck dmg/background.png dmg/background@2x.png -out dmg/background.tiff && rm dmg/background*.png

func color(_ hex: UInt32, _ a: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: CGFloat((hex >> 16) & 0xff) / 255, green: CGFloat((hex >> 8) & 0xff) / 255, blue: CGFloat(hex & 0xff) / 255, alpha: a)
}

func render(scale: CGFloat, to path: String) {
    let width = Int(660 * scale), height = Int(400 * scale)
    let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                        space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    // Top-left origin, in points.
    ctx.translateBy(x: 0, y: CGFloat(height))
    ctx.scaleBy(x: scale, y: -scale)

    let gradient = CGGradient(colorsSpace: nil, colors: [color(0x1a4741), color(0x0c1f1c)] as CFArray, locations: [0, 1])!
    ctx.drawLinearGradient(gradient, start: CGPoint(x: 0, y: 0), end: CGPoint(x: 660, y: 400), options: [])

    // Heading and hint.
    NSGraphicsContext.saveGraphicsState()
    let ns = NSGraphicsContext(cgContext: ctx, flipped: true)
    NSGraphicsContext.current = ns
    let title = NSAttributedString(string: "Nidus for IT", attributes: [.font: NSFont.systemFont(ofSize: 26, weight: .bold), .foregroundColor: NSColor.white])
    title.draw(at: CGPoint(x: (660 - title.size().width) / 2, y: 40))
    let hint = NSAttributedString(string: "Drag the app to Applications to install it.", attributes: [.font: NSFont.systemFont(ofSize: 14), .foregroundColor: NSColor(white: 1, alpha: 0.75)])
    hint.draw(at: CGPoint(x: (660 - hint.size().width) / 2, y: 80))
    NSGraphicsContext.restoreGraphicsState()

    // Arrow between the two icons, in the accent amber.
    ctx.setStrokeColor(color(0xf59e0b))
    ctx.setLineWidth(5)
    ctx.setLineCap(.round)
    ctx.setLineJoin(.round)
    ctx.move(to: CGPoint(x: 268, y: 190))
    ctx.addLine(to: CGPoint(x: 388, y: 190))
    ctx.move(to: CGPoint(x: 370, y: 174))
    ctx.addLine(to: CGPoint(x: 390, y: 190))
    ctx.addLine(to: CGPoint(x: 370, y: 206))
    ctx.strokePath()

    let rep = NSBitmapImageRep(cgImage: ctx.makeImage()!)
    rep.size = NSSize(width: 660, height: 400)
    try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: path))
}

let dir = CommandLine.arguments[1]
render(scale: 1, to: dir + "/background.png")
render(scale: 2, to: dir + "/background@2x.png")
