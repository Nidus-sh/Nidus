// Makes assets/icon-dev.png: the app icon with a terminal badge in the lower-right
// corner, used by dev-client builds (NIDUS_DEV_BACKENDS=1) so they are easy to tell
// apart from the App Store app on the Home Screen.
// Run from apps/mobile: xcrun swift scripts/make-dev-icon.swift
import AppKit

let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
let input = root.appending(path: "assets/icon.png")
let output = root.appending(path: "assets/icon-dev.png")

guard let base = NSImage(contentsOf: input)?.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    fatalError("Could not read \(input.path)")
}
let size = 1024
let space = CGColorSpace(name: CGColorSpace.sRGB)!
let ctx = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                    space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
ctx.draw(base, in: CGRect(x: 0, y: 0, width: size, height: size))

// Terminal window, kept inside the Home Screen's rounded-corner mask (origin is bottom-left).
let window = CGRect(x: 560, y: 120, width: 340, height: 260)
let radius: CGFloat = 44
// A ring in the icon's background color separates the badge from the mark behind it.
ctx.setFillColor(CGColor(srgbRed: 0.098, green: 0.098, blue: 0.106, alpha: 1))
ctx.addPath(CGPath(roundedRect: window.insetBy(dx: -22, dy: -22), cornerWidth: radius + 22, cornerHeight: radius + 22, transform: nil))
ctx.fillPath()
ctx.setFillColor(CGColor(srgbRed: 0.22, green: 0.22, blue: 0.24, alpha: 1))
ctx.addPath(CGPath(roundedRect: window, cornerWidth: radius, cornerHeight: radius, transform: nil))
ctx.fillPath()
// Title bar dots.
let dots: [(CGFloat, CGFloat, CGFloat)] = [(1, 0.37, 0.34), (1, 0.74, 0.18), (0.16, 0.79, 0.25)]
for (index, color) in dots.enumerated() {
    ctx.setFillColor(CGColor(srgbRed: color.0, green: color.1, blue: color.2, alpha: 1))
    ctx.fillEllipse(in: CGRect(x: window.minX + 34 + CGFloat(index) * 42, y: window.maxY - 56, width: 26, height: 26))
}
// The prompt: ">_" in green.
let green = CGColor(srgbRed: 0.29, green: 0.87, blue: 0.5, alpha: 1)
ctx.setStrokeColor(green)
ctx.setLineWidth(26)
ctx.setLineCap(.round)
ctx.setLineJoin(.round)
ctx.move(to: CGPoint(x: window.minX + 62, y: window.minY + 154))
ctx.addLine(to: CGPoint(x: window.minX + 122, y: window.minY + 104))
ctx.addLine(to: CGPoint(x: window.minX + 62, y: window.minY + 54))
ctx.strokePath()
ctx.move(to: CGPoint(x: window.minX + 162, y: window.minY + 54))
ctx.addLine(to: CGPoint(x: window.minX + 262, y: window.minY + 54))
ctx.strokePath()

let rep = NSBitmapImageRep(cgImage: ctx.makeImage()!)
try! rep.representation(using: .png, properties: [:])!.write(to: output)
print("Wrote \(output.path)")
