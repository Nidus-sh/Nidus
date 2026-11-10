import CoreImage.CIFilterBuiltins
import SwiftUI

/// A printable label: QR code of the exact scan content plus a caption.
/// An asset's QR content is exactly its asset tag; a location's is `LOC:CODE`.
struct LabelSheet: View {
    @Environment(\.dismiss) private var dismiss
    let code: String
    let title: String
    var subtitle: String?

    var body: some View {
        NavigationStack {
            VStack(spacing: 24) {
                if let image = Self.render(code: code, title: title, subtitle: subtitle) {
                    Image(uiImage: image)
                        .resizable()
                        .interpolation(.none)
                        .scaledToFit()
                        .background(.white)
                        .clipShape(.rect(cornerRadius: 12))
                        .shadow(radius: 4)
                        .padding(.horizontal, 32)
                    HStack(spacing: 12) {
                        Button { print(image) } label: {
                            Label("Print", systemImage: "printer").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.glassProminent)
                        ShareLink(item: Image(uiImage: image), preview: SharePreview(code, image: Image(uiImage: image))) {
                            Label("Share", systemImage: "square.and.arrow.up").frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.glass)
                    }
                    .controlSize(.large)
                    .padding(.horizontal)
                }
                Text("Scans as \(code)").font(.footnote).foregroundStyle(.secondary).monospaced()
            }
            .navigationTitle("Label")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done", role: .close) { dismiss() } } }
            .avoidsDuoKeyboard()
        }
        .presentationDetents([.medium, .large])
    }

    private func print(_ image: UIImage) {
        let info = UIPrintInfo.printInfo()
        info.outputType = .photo
        info.jobName = code
        let controller = UIPrintInteractionController.shared
        controller.printInfo = info
        controller.printingItem = image
        controller.present(animated: true)
    }

    /// 2:1 label at 600×300 points: QR on the left, caption on the right.
    static func render(code: String, title: String, subtitle: String?) -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(code.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage,
              let cg = CIContext().createCGImage(output, from: output.extent)
        else { return nil }
        let size = CGSize(width: 600, height: 300)
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 3
        return UIGraphicsImageRenderer(size: size, format: format).image { context in
            UIColor.white.setFill()
            context.fill(CGRect(origin: .zero, size: size))
            context.cgContext.interpolationQuality = .none
            context.cgContext.draw(cg, in: CGRect(x: 20, y: 20, width: 260, height: 260))
            let titleStyle: [NSAttributedString.Key: Any] = [.font: UIFont.monospacedSystemFont(ofSize: 34, weight: .bold), .foregroundColor: UIColor.black]
            let bodyStyle: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: 22), .foregroundColor: UIColor.darkGray]
            (code as NSString).draw(in: CGRect(x: 300, y: 70, width: 280, height: 90), withAttributes: titleStyle)
            (title as NSString).draw(in: CGRect(x: 300, y: 160, width: 280, height: 60), withAttributes: bodyStyle)
            if let subtitle {
                (subtitle as NSString).draw(in: CGRect(x: 300, y: 220, width: 280, height: 40), withAttributes: bodyStyle)
            }
        }
    }
}
