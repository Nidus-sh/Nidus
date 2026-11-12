@preconcurrency import AVFoundation
import SwiftUI

/// The back camera both camera screens use.
enum BackCamera {
    /// Multi-lens cameras first: on Pro iPhones the wide lens cannot focus up
    /// close, and a virtual device switches to the ultra-wide (macro) by itself.
    static func device() -> AVCaptureDevice? {
        for type in [AVCaptureDevice.DeviceType.builtInTripleCamera, .builtInDualWideCamera, .builtInWideAngleCamera] {
            if let device = AVCaptureDevice.default(type, for: .video, position: .back) { return device }
        }
        return AVCaptureDevice.default(for: .video)
    }

    /// The zoom factor that reads as "1×" (the wide lens). A virtual device with
    /// an ultra-wide starts at 0.5×, so its raw factor 1 is the ultra-wide.
    static func baseZoom(_ device: AVCaptureDevice) -> CGFloat {
        let hasUltraWide = device.constituentDevices.contains { $0.deviceType == .builtInUltraWideCamera }
        guard hasUltraWide, let first = device.virtualDeviceSwitchOverVideoZoomFactors.first else { return 1 }
        return CGFloat(truncating: first)
    }

    /// Sets the zoom the person picked (1× = wide lens), within what the device allows.
    static func zoom(_ device: AVCaptureDevice, to factor: CGFloat, cap: CGFloat = 12) {
        let target = min(max(factor * baseZoom(device), device.minAvailableVideoZoomFactor), min(device.maxAvailableVideoZoomFactor, cap))
        guard abs(device.videoZoomFactor - target) > 0.01, (try? device.lockForConfiguration()) != nil else { return }
        device.ramp(toVideoZoomFactor: target, withRate: 12)
        device.unlockForConfiguration()
    }
}

/// Rotates a camera preview (and photo output) to match how the device is
/// held. Without it the preview is only upright in portrait.
final class CameraRotation {
    private let coordinator: AVCaptureDevice.RotationCoordinator
    private weak var preview: AVCaptureVideoPreviewLayer?
    private let changed: @MainActor () -> Void
    private var observation: NSKeyValueObservation?

    init(device: AVCaptureDevice, preview: AVCaptureVideoPreviewLayer, changed: @escaping @MainActor () -> Void = {}) {
        coordinator = AVCaptureDevice.RotationCoordinator(device: device, previewLayer: preview)
        self.preview = preview
        self.changed = changed
        apply()
        observation = coordinator.observe(\.videoRotationAngleForHorizonLevelPreview) { [weak self] _, _ in
            // The class is main-actor isolated, so this reference is safe to send.
            let rotation = self
            Task { @MainActor in
                rotation?.apply()
                rotation?.changed()
            }
        }
    }

    /// The angle a captured photo needs to come out upright.
    var captureAngle: CGFloat { coordinator.videoRotationAngleForHorizonLevelCapture }

    private func apply() {
        let angle = coordinator.videoRotationAngleForHorizonLevelPreview
        if let connection = preview?.connection, connection.isVideoRotationAngleSupported(angle) {
            connection.videoRotationAngle = angle
        }
    }
}

/// Live camera barcode reader. Reads the types in `SCAN_BARCODE_TYPES`
/// (UPC-A arrives as EAN-13). The same code is reported again only after it
/// has been out of view for two seconds, matching `gateScan`. Only codes
/// inside the on-screen frame are read.
struct CameraScanner: UIViewControllerRepresentable {
    var onCode: (String, CGRect) -> Void
    var torch: Bool
    var zoom: CGFloat
    var frameRect: CGRect
    var onState: (ScannerController.State) -> Void = { _ in }

    func makeUIViewController(context: Context) -> ScannerController {
        let controller = ScannerController()
        controller.onCode = onCode
        controller.onState = onState
        return controller
    }

    func updateUIViewController(_ controller: ScannerController, context: Context) {
        controller.onCode = onCode
        controller.onState = onState
        controller.setTorch(torch)
        controller.setZoom(zoom)
        controller.setFrame(frameRect)
    }

    static func dismantleUIViewController(_ controller: ScannerController, coordinator: ()) {
        controller.stop()
    }
}

final class ScannerController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    enum State: Equatable { case starting, running, denied, unavailable }

    var onCode: ((String, CGRect) -> Void)?
    var onState: ((State) -> Void)?
    private let session = AVCaptureSession()
    private let output = AVCaptureMetadataOutput()
    private var preview: AVCaptureVideoPreviewLayer?
    private var device: AVCaptureDevice?
    private var lastCode: String?
    private var lastSeen = Date.distantPast
    /// The on-screen frame in window coordinates.
    private var frameRect: CGRect = .zero
    private var zoom: CGFloat = 1
    private let queue = DispatchQueue(label: "sh.nidus.scanner")
    /// Keeps the preview upright as the window rotates or resizes (iPad,
    /// iPhone Duo unfolded, Mac), where the camera is not always portrait.
    private var rotation: CameraRotation?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        view.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(focus(_:))))
        Task { await configure() }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        preview?.frame = view.bounds
        applyRectOfInterest()
    }

    private func configure() async {
        onState?(.starting)
        guard await AVCaptureDevice.requestAccess(for: .video) else {
            onState?(.denied)
            return
        }
        guard let device = BackCamera.device(),
              let input = try? AVCaptureDeviceInput(device: device)
        else {
            onState?(.unavailable)
            return
        }
        // Add the input first: an output can only be added once there is a video input.
        session.beginConfiguration()
        session.sessionPreset = .high
        guard session.canAddInput(input) else {
            session.commitConfiguration()
            onState?(.unavailable)
            return
        }
        session.addInput(input)
        guard session.canAddOutput(output) else {
            session.commitConfiguration()
            onState?(.unavailable)
            return
        }
        session.addOutput(output)
        self.device = device
        output.setMetadataObjectsDelegate(self, queue: .main)
        let wanted: [AVMetadataObject.ObjectType] = [.qr, .code128, .code39, .ean13, .ean8, .upce, .dataMatrix, .pdf417]
        output.metadataObjectTypes = wanted.filter(output.availableMetadataObjectTypes.contains)
        session.commitConfiguration()

        if (try? device.lockForConfiguration()) != nil {
            if device.isFocusModeSupported(.continuousAutoFocus) { device.focusMode = .continuousAutoFocus }
            if device.isAutoFocusRangeRestrictionSupported { device.autoFocusRangeRestriction = .near }
            device.unlockForConfiguration()
        }

        let layer = AVCaptureVideoPreviewLayer(session: session)
        layer.videoGravity = .resizeAspectFill
        layer.frame = view.bounds
        view.layer.insertSublayer(layer, at: 0)
        preview = layer
        rotation = CameraRotation(device: device, preview: layer) { [weak self] in self?.applyRectOfInterest() }

        BackCamera.zoom(device, to: zoom)
        view.setNeedsLayout()

        let session = self.session
        queue.async {
            session.startRunning()
            Task { @MainActor in
                self.view.setNeedsLayout()
                self.applyRectOfInterest()
                self.onState?(.running)
            }
        }
    }

    func stop() {
        let session = self.session
        queue.async { session.stopRunning() }
    }

    func setFrame(_ rect: CGRect) {
        guard rect != frameRect else { return }
        frameRect = rect
        applyRectOfInterest()
    }

    private func applyRectOfInterest() {
        guard let preview, session.isRunning, frameRect.width > 0, view.window != nil else { return }
        // Window coordinates to this view, with a little slack so a code half inside still reads.
        let local = view.convert(frameRect, from: nil).insetBy(dx: -24, dy: -24)
        let converted = preview.metadataOutputRectConverted(fromLayerRect: local)
        // rectOfInterest must stay inside the unit square.
        let clamped = converted.intersection(CGRect(x: 0, y: 0, width: 1, height: 1))
        output.rectOfInterest = clamped.isNull || clamped.isEmpty ? CGRect(x: 0, y: 0, width: 1, height: 1) : clamped
    }

    func setTorch(_ on: Bool) {
        guard let device, device.hasTorch, (device.torchMode == .on) != on else { return }
        try? device.lockForConfiguration()
        device.torchMode = on ? .on : .off
        device.unlockForConfiguration()
    }

    func setZoom(_ factor: CGFloat) {
        guard factor != zoom else { return }
        zoom = factor
        guard let device else { return }
        BackCamera.zoom(device, to: factor)
    }

    @objc private func focus(_ gesture: UITapGestureRecognizer) {
        guard let device, let preview, device.isFocusPointOfInterestSupported else { return }
        let point = preview.captureDevicePointConverted(fromLayerPoint: gesture.location(in: view))
        guard (try? device.lockForConfiguration()) != nil else { return }
        device.focusPointOfInterest = point
        device.focusMode = .autoFocus
        if device.isExposurePointOfInterestSupported {
            device.exposurePointOfInterest = point
            device.exposureMode = .continuousAutoExposure
        }
        device.unlockForConfiguration()
    }

    nonisolated func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection) {
        MainActor.assumeIsolated {
            for object in objects {
                guard let readable = object as? AVMetadataMachineReadableCodeObject,
                      let raw = readable.stringValue
                else { continue }
                let code = ScanCode.normalize(raw)
                guard !code.isEmpty else { continue }
                let now = Date()
                defer { lastSeen = now }
                if code == lastCode, now.timeIntervalSince(lastSeen) < 2 { continue }
                lastCode = code
                let bounds = preview?.transformedMetadataObject(for: readable)?.bounds ?? .zero
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                onCode?(code, bounds)
            }
        }
    }

    /// "Scan again": accept the same code right away.
    func resetGate() { lastCode = nil }
}

// MARK: - Scanner screen

/// Full-screen camera scanner with typed entry. Calls `onCode` with each
/// normalized code. `panel` shows below the frame (results, status).
struct CodeCaptureView<Panel: View>: View {
    @Environment(\.dismiss) private var dismiss
    var title: String
    var hint: String
    var onCode: (String) -> Void
    @ViewBuilder var panel: () -> Panel

    @State private var torch = false
    @State private var zoom: CGFloat = 1
    @State private var typing = false
    @State private var typed = ""
    @State private var state: ScannerController.State = .starting
    @State private var hit: CGRect?
    @State private var lastCode: String?
    @FocusState private var fieldFocused: Bool

    init(title: String, hint: String = "Point at a QR code or barcode", onCode: @escaping (String) -> Void, @ViewBuilder panel: @escaping () -> Panel) {
        self.title = title
        self.hint = hint
        self.onCode = onCode
        self.panel = panel
    }

    var body: some View {
        GeometryReader { proxy in
            // Short windows (iPad landscape split, Mac, Duo folded sideways) shrink the frame
            // so it stays clear of the top bar.
            let side = max(min(proxy.size.width - 72, proxy.size.height * 0.42, 300), 120)
            let frame = CGRect(x: (proxy.size.width - side) / 2, y: max(proxy.size.height * 0.38 - side / 2, 64), width: side, height: side)
            let origin = proxy.frame(in: .global).origin
            ZStack {
                CameraScanner(onCode: handle, torch: torch, zoom: zoom, frameRect: frame.offsetBy(dx: origin.x, dy: origin.y)) { state = $0 }
                    .ignoresSafeArea()

                ScanOverlay(frame: frame, hit: hit, active: state == .running)
                    .ignoresSafeArea()
                    .allowsHitTesting(false)

                VStack(spacing: 0) {
                    topBar
                    Spacer()
                    bottomPanel(width: proxy.size.width)
                }
            }
        }
        .background(.black)
        .statusBarHidden()
        .sensoryFeedback(.selection, trigger: zoom)
    }

    private var topBar: some View {
        HStack {
            Button("Close", systemImage: "xmark") { dismiss() }
                .labelStyle(.iconOnly)
                .font(.title3.weight(.semibold))
                .frame(width: 44, height: 44)
                .glassEffect(.regular.interactive(), in: .circle)
            Spacer()
            Text(title)
                .font(.headline)
                .padding(.horizontal, 16).frame(height: 44)
                .glassEffect(.regular, in: .capsule)
            Spacer()
            Button(torch ? "Light off" : "Light on", systemImage: torch ? "flashlight.on.fill" : "flashlight.off.fill") { torch.toggle() }
                .labelStyle(.iconOnly)
                .font(.title3)
                .frame(width: 44, height: 44)
                .glassEffect(torch ? .regular.tint(.yellow).interactive() : .regular.interactive(), in: .circle)
        }
        .foregroundStyle(.white)
        .padding(.horizontal)
        .padding(.top, 8)
    }

    @ViewBuilder
    private func bottomPanel(width: CGFloat) -> some View {
        VStack(spacing: 14) {
            switch state {
            case .denied:
                Label("Camera access is off. Turn it on in Settings, or type the code.", systemImage: "camera.badge.ellipsis")
                    .multilineTextAlignment(.center)
                Button("Open Settings") {
                    if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                }
                .buttonStyle(.glass)
            case .unavailable:
                Label("No camera here. Type the code instead.", systemImage: "camera.slash")
            default:
                Text(hint).font(.subheadline).foregroundStyle(.white.opacity(0.85))
            }

            panel()

            if typing || state == .denied || state == .unavailable {
                HStack {
                    TextField("Type a tag, serial, SKU or LOC:", text: $typed)
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                        .focused($fieldFocused)
                        .submitLabel(.go)
                        .onSubmit(submitTyped)
                        .padding(.horizontal, 16).padding(.vertical, 12)
                        .glassEffect(.regular, in: .capsule)
                    Button("Go", systemImage: "arrow.up", action: submitTyped)
                        .labelStyle(.iconOnly)
                        .font(.headline)
                        .frame(width: 44, height: 44)
                        .buttonStyle(.glassProminent)
                        .buttonBorderShape(.circle)
                        .disabled(ScanCode.normalize(typed).isEmpty)
                }
            }

            HStack(spacing: 12) {
                if state == .running {
                    HStack(spacing: 4) {
                        ForEach([1.0, 2.0, 4.0], id: \.self) { factor in
                            Button("\(Int(factor))×") { zoom = factor }
                                .font(.footnote.weight(.semibold).monospacedDigit())
                                .frame(width: 40, height: 36)
                                .foregroundStyle(zoom == factor ? .yellow : .white)
                        }
                    }
                    .padding(.horizontal, 4)
                    .glassEffect(.regular.interactive(), in: .capsule)
                }
                Spacer()
                Button {
                    typing.toggle()
                    fieldFocused = typing
                } label: {
                    Label(typing ? "Hide keyboard" : "Type code", systemImage: typing ? "keyboard.chevron.compact.down" : "keyboard")
                        .font(.subheadline.weight(.medium))
                        .padding(.horizontal, 14).frame(height: 36)
                }
                .glassEffect(.regular.interactive(), in: .capsule)
            }
        }
        .foregroundStyle(.white)
        .padding()
        .frame(maxWidth: min(width, 560))
        .glassEffect(.regular, in: .rect(cornerRadius: 28))
        .padding(.horizontal, 12)
        .padding(.bottom, 8)
    }

    private func handle(_ code: String, _ bounds: CGRect) {
        withAnimation(.snappy) { hit = bounds == .zero ? nil : bounds }
        lastCode = code
        onCode(code)
        Task {
            try? await Task.sleep(for: .milliseconds(900))
            withAnimation(.easeOut) { hit = nil }
        }
    }

    private func submitTyped() {
        let code = ScanCode.normalize(typed)
        guard !code.isEmpty else { return }
        typed = ""
        fieldFocused = false
        typing = false
        onCode(code)
    }
}

extension CodeCaptureView where Panel == EmptyView {
    init(title: String, hint: String = "Point at a QR code or barcode", onCode: @escaping (String) -> Void) {
        self.init(title: title, hint: hint, onCode: onCode) { EmptyView() }
    }
}

/// Dimmed camera with a clear frame, animated corners and scan line, and a
/// box around the code that was just read.
struct ScanOverlay: View {
    let frame: CGRect
    let hit: CGRect?
    let active: Bool
    @State private var sweep = false

    var body: some View {
        ZStack {
            Rectangle()
                .fill(.black.opacity(0.5))
                .mask {
                    Rectangle()
                        .overlay {
                            RoundedRectangle(cornerRadius: 28)
                                .frame(width: frame.width, height: frame.height)
                                .position(x: frame.midX, y: frame.midY)
                                .blendMode(.destinationOut)
                        }
                        .compositingGroup()
                }

            CornerBrackets()
                .stroke(hit == nil ? Color.white : Color.green, style: StrokeStyle(lineWidth: 5, lineCap: .round))
                .frame(width: frame.width, height: frame.height)
                .position(x: frame.midX, y: frame.midY)
                .scaleEffect(hit == nil ? 1 : 0.97)
                .animation(.snappy, value: hit)

            if active, hit == nil {
                LinearGradient(colors: [.clear, .white.opacity(0.7), .clear], startPoint: .leading, endPoint: .trailing)
                    .frame(width: frame.width - 40, height: 2)
                    .shadow(color: .white, radius: 4)
                    .position(x: frame.midX, y: sweep ? frame.maxY - 24 : frame.minY + 24)
                    .onAppear {
                        withAnimation(.easeInOut(duration: 1.8).repeatForever(autoreverses: true)) { sweep = true }
                    }
            }

            if let hit {
                RoundedRectangle(cornerRadius: 6)
                    .stroke(.green, lineWidth: 3)
                    .background(RoundedRectangle(cornerRadius: 6).fill(.green.opacity(0.18)))
                    .frame(width: max(hit.width, 24), height: max(hit.height, 24))
                    .position(x: hit.midX, y: hit.midY)
                    .transition(.opacity.combined(with: .scale(scale: 1.2)))
            }
        }
    }
}

private struct CornerBrackets: Shape {
    func path(in rect: CGRect) -> Path {
        let length = min(rect.width, rect.height) * 0.16
        let radius: CGFloat = 28
        var path = Path()
        // Top left
        path.move(to: CGPoint(x: rect.minX, y: rect.minY + radius + length))
        path.addLine(to: CGPoint(x: rect.minX, y: rect.minY + radius))
        path.addQuadCurve(to: CGPoint(x: rect.minX + radius, y: rect.minY), control: CGPoint(x: rect.minX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.minX + radius + length, y: rect.minY))
        // Top right
        path.move(to: CGPoint(x: rect.maxX - radius - length, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX - radius, y: rect.minY))
        path.addQuadCurve(to: CGPoint(x: rect.maxX, y: rect.minY + radius), control: CGPoint(x: rect.maxX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY + radius + length))
        // Bottom right
        path.move(to: CGPoint(x: rect.maxX, y: rect.maxY - radius - length))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - radius))
        path.addQuadCurve(to: CGPoint(x: rect.maxX - radius, y: rect.maxY), control: CGPoint(x: rect.maxX, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.maxX - radius - length, y: rect.maxY))
        // Bottom left
        path.move(to: CGPoint(x: rect.minX + radius + length, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX + radius, y: rect.maxY))
        path.addQuadCurve(to: CGPoint(x: rect.minX, y: rect.maxY - radius), control: CGPoint(x: rect.minX, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX, y: rect.maxY - radius - length))
        return path
    }
}
