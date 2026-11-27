// Writes build/Nidus.icon/Assets/*.svg: the nest mark (apps/web/public/logo.svg
// geometry, the app icon's colors) as filled outlines on a 1024 canvas. Icon
// Composer's glass closes open stroked paths with a straight edge (a stray
// line across the icon), so every stroke is outlined here instead.
// Run: xcrun swift scripts/make-icon-layers.swift
import CoreGraphics
import Foundation

let here = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
let assets = here.appending(path: "build/Nidus.icon/Assets")
let k: CGFloat = 32 // logo.svg's 32-unit tile to a 1024 canvas

/// An arc from logo.svg: M start, c (relative cubic), s (relative smooth cubic).
func arc(_ m: CGPoint, _ c: [CGFloat], _ s: [CGFloat]) -> CGPath {
    let p = CGMutablePath()
    p.move(to: m)
    let c1 = CGPoint(x: m.x + c[0], y: m.y + c[1]), c2 = CGPoint(x: m.x + c[2], y: m.y + c[3]), e1 = CGPoint(x: m.x + c[4], y: m.y + c[5])
    p.addCurve(to: e1, control1: c1, control2: c2)
    let r1 = CGPoint(x: 2 * e1.x - c2.x, y: 2 * e1.y - c2.y)
    let s2 = CGPoint(x: e1.x + s[0], y: e1.y + s[1]), e2 = CGPoint(x: e1.x + s[2], y: e1.y + s[3])
    p.addCurve(to: e2, control1: r1, control2: s2)
    return p
}

func svgPath(_ path: CGPath) -> String {
    var d = ""
    func f(_ v: CGFloat) -> String { String(format: "%.2f", v * k) }
    path.applyWithBlock { element in
        let e = element.pointee, pts = e.points
        switch e.type {
        case .moveToPoint: d += "M\(f(pts[0].x)) \(f(pts[0].y))"
        case .addLineToPoint: d += "L\(f(pts[0].x)) \(f(pts[0].y))"
        case .addQuadCurveToPoint: d += "Q\(f(pts[0].x)) \(f(pts[0].y)) \(f(pts[1].x)) \(f(pts[1].y))"
        case .addCurveToPoint: d += "C\(f(pts[0].x)) \(f(pts[0].y)) \(f(pts[1].x)) \(f(pts[1].y)) \(f(pts[2].x)) \(f(pts[2].y))"
        case .closeSubpath: d += "Z"
        @unknown default: break
        }
    }
    return d
}

func write(_ name: String, _ path: CGPath, _ color: String) {
    let svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 1024 1024\"><path d=\"\(svgPath(path))\" fill=\"\(color)\"/></svg>\n"
    try! svg.write(to: assets.appending(path: name), atomically: true, encoding: .utf8)
}

func outline(_ path: CGPath, _ width: CGFloat) -> CGPath {
    path.copy(strokingWithWidth: width, lineCap: .round, lineJoin: .round, miterLimit: 4)
}

write("roof.svg", outline(arc(CGPoint(x: 6.2, y: 14.4), [1.9, -5, 5.4, -7.8, 9.8, -7.8], [7.9, 2.8, 9.8, 7.8]), 1.6), "#f59e0b")
write("nest.svg", outline(arc(CGPoint(x: 7.8, y: 18.4), [1.6, 3.4, 4.5, 5.4, 8.2, 5.4], [6.6, -2, 8.2, -5.4]), 1.8), "#fafafa")
write("inner.svg", outline(arc(CGPoint(x: 11, y: 19.7), [1.1, 1.8, 2.8, 2.8, 5, 2.8], [3.9, -1, 5, -2.8]), 1.5), "#b45309")
write("egg.svg", CGPath(ellipseIn: CGRect(x: 16 - 2.05, y: 14.2 - 2.05, width: 4.1, height: 4.1), transform: nil), "#fafafa")
print("Wrote \(assets.path)")
