// Makes build/icon.png (1024×1024) for the desktop app from the Mac app's icon
// artwork (apps/ios/NidusMac/Assets.xcassets/AppIcon.appiconset, the nest mark
// rendered by apps/ios/scripts/render-app-icon.swift): the art in Apple's
// rounded-rectangle icon shape (824 px on a 1024 canvas, 100 px margin) on a
// transparent background, so macOS shows it like any other app icon.
// Run: xcrun swift scripts/make-icon.swift
import AppKit

let here = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
let source = here.appending(path: "../ios/NidusMac/Assets.xcassets/AppIcon.appiconset/icon_512x512@2x.png").standardized
let output = here.appending(path: "build/icon.png")

guard let art = NSImage(contentsOf: source)?.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    fatalError("Could not read \(source.path)")
}
let size = 1024
let inset: CGFloat = 100
let shape = CGRect(x: inset, y: inset, width: CGFloat(size) - inset * 2, height: CGFloat(size) - inset * 2)
let context = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                        space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
// A soft shadow under the shape, like Apple's icon template.
context.saveGState()
context.setShadow(offset: CGSize(width: 0, height: -10), blur: 24, color: CGColor(gray: 0, alpha: 0.3))
let path = CGPath(roundedRect: shape, cornerWidth: 185, cornerHeight: 185, transform: nil)
context.addPath(path)
context.setFillColor(CGColor(gray: 0.1, alpha: 1))
context.fillPath()
context.restoreGState()
context.addPath(path)
context.clip()
context.draw(art, in: shape)
let rep = NSBitmapImageRep(cgImage: context.makeImage()!)
try! rep.representation(using: .png, properties: [:])!.write(to: output)
print("Wrote \(output.path)")
