@preconcurrency import AVFoundation
import PhotosUI
import SwiftUI

/// Camera for asset photos: take several shots or pick from the library,
/// review them in a tray, then hand them back together.
struct PhotoCaptureView: View {
    @Environment(\.dismiss) private var dismiss
    var title = "Add photos"
    var limit = 10
    var onDone: ([UIImage]) -> Void

    @State private var camera = PhotoCamera()
    @State private var shots: [Shot] = []
    @State private var library: [PhotosPickerItem] = []
    @State private var flash = false
    @State private var zoom: CGFloat = 1
    @State private var flashOverlay = false
    @State private var reviewing: Shot?

    struct Shot: Identifiable, Equatable {
        let id = UUID()
        let image: UIImage
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            switch camera.state {
            case .running, .starting:
                CameraPreview(camera: camera)
                    .ignoresSafeArea()
            case .denied:
                unavailable("Camera access is off. You can still choose photos from your library.", systemImage: "camera.badge.ellipsis", settings: true)
            case .unavailable:
                unavailable("No camera here. Choose photos from your library.", systemImage: "camera.slash", settings: false)
            }

            if flashOverlay { Color.white.ignoresSafeArea().transition(.opacity) }

            VStack(spacing: 0) {
                topBar
                Spacer()
                if !shots.isEmpty { tray }
                controls
            }
        }
        .statusBarHidden()
        .task { await camera.start() }
        .onDisappear { camera.stop() }
        .onChange(of: zoom) { _, value in camera.setZoom(value) }
        .onChange(of: library) { _, items in
            guard !items.isEmpty else { return }
            Task {
                for item in items {
                    if let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data), shots.count < limit {
                        withAnimation(.snappy) { shots.append(Shot(image: image)) }
                    }
                }
                library = []
            }
        }
        .sheet(item: $reviewing) { shot in
            NavigationStack {
                Image(uiImage: shot.image)
                    .resizable()
                    .scaledToFit()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(.black)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) { Button("Done", role: .close) { reviewing = nil } }
                        ToolbarItem(placement: .destructiveAction) {
                            Button("Remove", systemImage: "trash", role: .destructive) {
                                shots.removeAll { $0.id == shot.id }
                                reviewing = nil
                            }
                        }
                    }
                .avoidsDuoKeyboard()
            }
        }
        .sensoryFeedback(.impact(weight: .light), trigger: shots.count)
    }

    // MARK: Pieces

    private var topBar: some View {
        HStack {
            Button("Cancel", systemImage: "xmark") { dismiss() }
                .labelStyle(.iconOnly)
                .font(.title3.weight(.semibold))
                .frame(width: 44, height: 44)
                .glassEffect(.regular.interactive(), in: .circle)
            Spacer()
            Text(shots.isEmpty ? title : "\(shots.count) of \(limit)")
                .font(.headline)
                .padding(.horizontal, 16).frame(height: 44)
                .glassEffect(.regular, in: .capsule)
                .contentTransition(.numericText())
            Spacer()
            Button(flash ? "Flash on" : "Flash off", systemImage: flash ? "bolt.fill" : "bolt.slash.fill") { flash.toggle() }
                .labelStyle(.iconOnly)
                .font(.title3)
                .frame(width: 44, height: 44)
                .glassEffect(flash ? .regular.tint(.yellow).interactive() : .regular.interactive(), in: .circle)
                .disabled(camera.state != .running)
        }
        .foregroundStyle(.white)
        .padding(.horizontal)
        .padding(.top, 8)
    }

    private var tray: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 10) {
                ForEach(shots) { shot in
                    Image(uiImage: shot.image)
                        .resizable()
                        .scaledToFill()
                        .frame(width: 64, height: 64)
                        .clipShape(.rect(cornerRadius: 12))
                        .overlay(alignment: .topTrailing) {
                            Button("Remove", systemImage: "xmark.circle.fill") {
                                withAnimation(.snappy) { shots.removeAll { $0.id == shot.id } }
                            }
                            .labelStyle(.iconOnly)
                            .symbolRenderingMode(.palette)
                            .foregroundStyle(.white, .black.opacity(0.6))
                            .offset(x: 6, y: -6)
                        }
                        .onTapGesture { reviewing = shot }
                        .transition(.scale.combined(with: .opacity))
                }
            }
            .padding(.horizontal)
            .padding(.vertical, 8)
        }
        .padding(.bottom, 4)
    }

    private var controls: some View {
        VStack(spacing: 16) {
            if camera.state == .running {
                HStack(spacing: 4) {
                    ForEach([1.0, 2.0], id: \.self) { factor in
                        Button(factor == 1 ? "1×" : "2×") { zoom = factor }
                            .font(.footnote.weight(.semibold))
                            .frame(width: 40, height: 32)
                            .foregroundStyle(zoom == factor ? .yellow : .white)
                    }
                }
                .padding(.horizontal, 4)
                .glassEffect(.regular.interactive(), in: .capsule)
            }

            HStack {
                PhotosPicker(selection: $library, maxSelectionCount: max(1, limit - shots.count), matching: .images) {
                    VStack(spacing: 4) {
                        Image(systemName: "photo.on.rectangle.angled").font(.title2)
                        Text("Library").font(.caption2)
                    }
                    .frame(width: 64, height: 64)
                    .glassEffect(.regular.interactive(), in: .rect(cornerRadius: 18))
                }
                .disabled(shots.count >= limit)

                Spacer()

                Button(action: capture) {
                    ZStack {
                        Circle().strokeBorder(.white, lineWidth: 4).frame(width: 78, height: 78)
                        Circle().fill(.white).frame(width: 64, height: 64)
                    }
                }
                .buttonStyle(ShutterStyle())
                .disabled(camera.state != .running || shots.count >= limit || camera.capturing)
                .opacity(camera.state == .running ? 1 : 0.35)
                .accessibilityLabel("Take photo")

                Spacer()

                Button {
                    onDone(shots.map(\.image))
                    dismiss()
                } label: {
                    VStack(spacing: 4) {
                        Image(systemName: "checkmark").font(.title2.weight(.semibold))
                        Text(shots.isEmpty ? "Add" : "Add \(shots.count)").font(.caption2)
                    }
                    .frame(width: 64, height: 64)
                }
                .buttonStyle(.glassProminent)
                .buttonBorderShape(.roundedRectangle(radius: 18))
                .disabled(shots.isEmpty)
            }
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 24)
        .padding(.vertical, 18)
        .glassEffect(.regular, in: .rect(cornerRadius: 32))
        .padding(.horizontal, 12)
        .padding(.bottom, 8)
    }

    private func unavailable(_ text: String, systemImage: String, settings: Bool) -> some View {
        VStack(spacing: 14) {
            Image(systemName: systemImage).font(.system(size: 44))
            Text(text).multilineTextAlignment(.center)
            if settings {
                Button("Open Settings") {
                    if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                }
                .buttonStyle(.glass)
            }
        }
        .foregroundStyle(.white)
        .padding(40)
    }

    private func capture() {
        withAnimation(.easeOut(duration: 0.08)) { flashOverlay = true }
        Task {
            try? await Task.sleep(for: .milliseconds(90))
            withAnimation(.easeIn(duration: 0.2)) { flashOverlay = false }
        }
        Task {
            if let image = await camera.capture(flash: flash) {
                withAnimation(.snappy) { shots.append(Shot(image: image)) }
            }
        }
    }
}

private struct ShutterStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.9 : 1)
            .animation(.snappy(duration: 0.15), value: configuration.isPressed)
    }
}

/// Owns the capture session for `PhotoCaptureView`.
@Observable
final class PhotoCamera: NSObject, AVCapturePhotoCaptureDelegate {
    enum State: Equatable { case starting, running, denied, unavailable }

    private(set) var state: State = .starting
    private(set) var capturing = false
    let session = AVCaptureSession()
    @ObservationIgnored private let output = AVCapturePhotoOutput()
    @ObservationIgnored private var device: AVCaptureDevice?
    @ObservationIgnored private var pending: CheckedContinuation<UIImage?, Never>?
    @ObservationIgnored private let queue = DispatchQueue(label: "sh.nidus.photo")
    @ObservationIgnored private weak var preview: AVCaptureVideoPreviewLayer?
    @ObservationIgnored private var rotation: CameraRotation?

    /// The on-screen preview, so the image and photos follow the device's rotation.
    func attach(_ layer: AVCaptureVideoPreviewLayer) {
        preview = layer
        connectRotation()
    }

    private func connectRotation() {
        guard rotation == nil, let device, let preview else { return }
        rotation = CameraRotation(device: device, preview: preview)
    }

    func start() async {
        guard await AVCaptureDevice.requestAccess(for: .video) else {
            state = .denied
            return
        }
        guard let device = BackCamera.device(), let input = try? AVCaptureDeviceInput(device: device) else {
            state = .unavailable
            return
        }
        session.beginConfiguration()
        session.sessionPreset = .photo
        guard session.canAddInput(input) else {
            session.commitConfiguration()
            state = .unavailable
            return
        }
        session.addInput(input)
        guard session.canAddOutput(output) else {
            session.commitConfiguration()
            state = .unavailable
            return
        }
        session.addOutput(output)
        output.maxPhotoQualityPrioritization = .balanced
        session.commitConfiguration()
        self.device = device
        connectRotation()
        BackCamera.zoom(device, to: 1)
        let session = self.session
        queue.async { session.startRunning() }
        state = .running
    }

    func stop() {
        let session = self.session
        queue.async { session.stopRunning() }
    }

    func setZoom(_ factor: CGFloat) {
        guard let device else { return }
        BackCamera.zoom(device, to: factor)
    }

    /// `point` is in the preview layer's coordinates, in any orientation.
    func focus(at point: CGPoint) {
        guard let device, let preview, device.isFocusPointOfInterestSupported,
              (try? device.lockForConfiguration()) != nil
        else { return }
        device.focusPointOfInterest = preview.captureDevicePointConverted(fromLayerPoint: point)
        device.focusMode = .autoFocus
        device.unlockForConfiguration()
    }

    func capture(flash: Bool) async -> UIImage? {
        guard state == .running, !capturing else { return nil }
        capturing = true
        defer { capturing = false }
        let settings = AVCapturePhotoSettings()
        if output.supportedFlashModes.contains(.on) { settings.flashMode = flash ? .on : .off }
        if let angle = rotation?.captureAngle, let connection = output.connection(with: .video),
           connection.isVideoRotationAngleSupported(angle) {
            connection.videoRotationAngle = angle
        }
        return await withCheckedContinuation { continuation in
            pending = continuation
            output.capturePhoto(with: settings, delegate: self)
        }
    }

    nonisolated func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        let image = photo.fileDataRepresentation().flatMap(UIImage.init(data:))
        // Photo callbacks arrive on a capture queue, not the main thread.
        Task { @MainActor in
            self.pending?.resume(returning: image)
            self.pending = nil
        }
    }
}

/// The live camera image.
struct CameraPreview: UIViewRepresentable {
    let camera: PhotoCamera

    final class PreviewView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var previewLayer: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    }

    func makeUIView(context: Context) -> PreviewView {
        let view = PreviewView()
        view.previewLayer.session = camera.session
        view.previewLayer.videoGravity = .resizeAspectFill
        camera.attach(view.previewLayer)
        view.addGestureRecognizer(UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tap(_:))))
        return view
    }

    func updateUIView(_ view: PreviewView, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(camera: camera) }

    /// Tap to focus, in the layer's own coordinates so rotation is handled.
    final class Coordinator: NSObject {
        let camera: PhotoCamera
        init(camera: PhotoCamera) { self.camera = camera }

        @objc func tap(_ gesture: UITapGestureRecognizer) {
            camera.focus(at: gesture.location(in: gesture.view))
        }
    }
}
