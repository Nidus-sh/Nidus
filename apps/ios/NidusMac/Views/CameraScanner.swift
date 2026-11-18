import AVFoundation
import SwiftUI
import Vision

/// Live barcode and QR scanning on the Mac. An iPhone nearby (Continuity Camera) is picked first,
/// then any external camera, then the Mac's own. Codes are read with Vision on the video frames
/// (`AVCaptureMetadataOutput` is iPhone-only), with the same symbologies as the iPhone scanner.
@Observable
final class MacCameraScanner {
    var cameras: [AVCaptureDevice] = []
    var selectedID: String? {
        didSet { if oldValue != selectedID, running { start() } }
    }
    private(set) var running = false
    var problem: String?
    /// Called on the main actor with each new code (the same code is ignored for 2 s, like `SCAN_REPEAT_GAP_MS`).
    var onCode: ((String) -> Void)?

    let reader = FrameReader()
    private var observers: [NSObjectProtocol] = []

    init() {
        reader.onCode = { [weak self] code in
            Task { @MainActor in self?.onCode?(code) }
        }
        let center = NotificationCenter.default
        for name in [AVCaptureDevice.wasConnectedNotification, AVCaptureDevice.wasDisconnectedNotification] {
            observers.append(center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                Task { @MainActor in self?.refreshCameras() }
            })
        }
        refreshCameras()
    }

    func refreshCameras() {
        let found = AVCaptureDevice.DiscoverySession(
            deviceTypes: [.continuityCamera, .external, .builtInWideAngleCamera],
            mediaType: .video, position: .unspecified
        ).devices
        // iPhone first: it is the best camera for labels.
        cameras = found.sorted { rank($0) < rank($1) }
        if selectedID == nil || !cameras.contains(where: { $0.uniqueID == selectedID }) {
            selectedID = cameras.first?.uniqueID
        }
    }

    private func rank(_ device: AVCaptureDevice) -> Int {
        switch device.deviceType {
        case .continuityCamera: 0
        case .external: 1
        default: 2
        }
    }

    func isIPhone(_ device: AVCaptureDevice) -> Bool { device.deviceType == .continuityCamera }

    func start() {
        problem = nil
        Task {
            guard await Self.authorized() else {
                problem = "Nidus doesn't have access to the camera. Allow it in System Settings → Privacy & Security → Camera."
                return
            }
            refreshCameras()
            guard let id = selectedID, let device = cameras.first(where: { $0.uniqueID == id }) else {
                problem = "No camera found. Bring your iPhone close to this Mac (same Apple Account, Wi-Fi and Bluetooth on), or connect a camera."
                return
            }
            if let failure = await reader.run(device) {
                problem = failure
                running = false
            } else {
                running = true
            }
        }
    }

    func stop() {
        running = false
        reader.stop()
    }

    private static func authorized() async -> Bool {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: true
        case .notDetermined: await AVCaptureDevice.requestAccess(for: .video)
        default: false
        }
    }
}

/// Owns the capture session on its own queue and reads codes from frames.
nonisolated final class FrameReader: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
    let session = AVCaptureSession()
    var onCode: (@Sendable (String) -> Void)?
    private let queue = DispatchQueue(label: "sh.nidus.scanner")
    private let lock = NSLock()
    private var lastFrame = Date.distantPast
    private var lastCode: (value: String, at: Date)?

    private static let symbologies: [VNBarcodeSymbology] = [.qr, .code128, .code39, .ean13, .ean8, .upce, .dataMatrix, .pdf417, .itf14, .aztec]

    /// Starts reading from `device`. Returns a message when the camera can't be used.
    func run(_ device: AVCaptureDevice) async -> String? {
        await withCheckedContinuation { continuation in
            queue.async {
                self.session.beginConfiguration()
                self.session.inputs.forEach(self.session.removeInput)
                self.session.outputs.forEach(self.session.removeOutput)
                self.session.sessionPreset = .high
                guard let input = try? AVCaptureDeviceInput(device: device), self.session.canAddInput(input) else {
                    self.session.commitConfiguration()
                    continuation.resume(returning: "\(device.localizedName) can't be used right now. It may be in use by another app.")
                    return
                }
                self.session.addInput(input)
                let output = AVCaptureVideoDataOutput()
                output.alwaysDiscardsLateVideoFrames = true
                output.setSampleBufferDelegate(self, queue: self.queue)
                if self.session.canAddOutput(output) { self.session.addOutput(output) }
                self.session.commitConfiguration()
                if !self.session.isRunning { self.session.startRunning() }
                continuation.resume(returning: nil)
            }
        }
    }

    func stop() {
        queue.async { if self.session.isRunning { self.session.stopRunning() } }
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        // About five reads a second is plenty and keeps the Mac cool.
        lock.lock()
        let now = Date()
        guard now.timeIntervalSince(lastFrame) > 0.2 else { lock.unlock(); return }
        lastFrame = now
        lock.unlock()

        let request = VNDetectBarcodesRequest()
        request.symbologies = Self.symbologies
        let handler = VNImageRequestHandler(cmSampleBuffer: sampleBuffer, options: [:])
        guard (try? handler.perform([request])) != nil,
              let value = request.results?.compactMap(\.payloadStringValue).first(where: { !$0.isEmpty })
        else { return }

        lock.lock()
        let repeated = lastCode.map { $0.value == value && now.timeIntervalSince($0.at) < 2 } ?? false
        lastCode = (value, now)
        lock.unlock()
        if !repeated { onCode?(value) }
    }
}

/// The camera picture, filling its frame.
struct CameraPreview: NSViewRepresentable {
    let session: AVCaptureSession

    func makeNSView(context: Context) -> NSView {
        let view = NSView()
        let layer = AVCaptureVideoPreviewLayer(session: session)
        layer.videoGravity = .resizeAspectFill
        view.layer = layer
        view.wantsLayer = true
        return view
    }

    func updateNSView(_ nsView: NSView, context: Context) {}
}

/// The camera panel on the Scan page.
struct CameraScanPanel: View {
    @Environment(\.brand) private var brand
    let scanner: MacCameraScanner

    var body: some View {
        @Bindable var scanner = scanner
        VStack(spacing: 10) {
            ZStack {
                if scanner.running {
                    CameraPreview(session: scanner.reader.session)
                    RoundedRectangle(cornerRadius: 12)
                        .strokeBorder(brand.highlight, lineWidth: 3)
                        .frame(width: 260, height: 160)
                } else {
                    VStack(spacing: 8) {
                        Image(systemName: "iphone.rear.camera").font(.system(size: 34)).foregroundStyle(.secondary)
                        Text("Use your iPhone as the camera").font(.headline)
                        Text("Continuity Camera: keep your iPhone near this Mac, locked and on the same Apple Account. Hold the label up to its rear camera.")
                            .font(.callout).foregroundStyle(.secondary).multilineTextAlignment(.center).frame(maxWidth: 360)
                    }
                }
            }
            .frame(width: 480, height: 300)
            .background(.black.opacity(scanner.running ? 1 : 0.06), in: .rect(cornerRadius: 12))
            .clipShape(.rect(cornerRadius: 12))

            HStack {
                Picker("Camera", selection: $scanner.selectedID) {
                    if scanner.cameras.isEmpty { Text("No camera").tag(String?.none) }
                    ForEach(scanner.cameras, id: \.uniqueID) { device in
                        Label(device.localizedName, systemImage: scanner.isIPhone(device) ? "iphone" : "video")
                            .tag(String?.some(device.uniqueID))
                    }
                }
                .frame(width: 300)
                if scanner.running {
                    Button("Stop Camera") { scanner.stop() }
                } else {
                    Button("Start Camera") { scanner.start() }.buttonStyle(.borderedProminent)
                }
            }
            if let problem = scanner.problem {
                Text(problem).foregroundStyle(.orange).multilineTextAlignment(.center).frame(maxWidth: 460)
            }
        }
    }
}
