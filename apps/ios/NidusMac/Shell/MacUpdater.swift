import AppKit
import CryptoKit
import Foundation
import Observation
import Security
import UserNotifications
import SwiftUI

/// Keeps the Mac app current. The newest Mac release is the one an operator published in the platform
/// console (`appReleases`, the same file the web's Get apps page offers), read with `appDownloads:downloads`.
/// An update is downloaded, checked against the release's SHA-256, checked to be signed by the same team
/// with the same bundle id, then swapped in for this copy of the app after it quits, and reopened.
@Observable
final class MacUpdater {
    static let shared = MacUpdater()

    enum Phase: Equatable {
        case idle
        case checking
        case upToDate
        case available(Release)
        case downloading(Double)
        case installing
        case failed(String)
    }

    nonisolated struct Release: Decodable, Equatable {
        let version: String
        let fileName: String
        let size: Double
        let sha256: String
        let notes: String?
        let publishedAt: Double
    }

    private(set) var phase: Phase = .idle
    /// Set when the person clicks the update notification; the main window opens Software Update.
    var openRequested = false
    static let notificationKind = "nidus.update"
    /// Hidden until the next launch after "Later".
    var dismissedVersion: String?
    private var lastCheck: Date?

    static var currentVersion: String { Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0" }

    var available: Release? {
        if case let .available(release) = phase { return release }
        return nil
    }

    // MARK: Checking

    /// `quiet` checks (at launch and every few hours) skip when automatic checks are off and never show errors.
    func check(_ store: SessionStore, quiet: Bool) async {
        guard store.phase == .signedIn, !store.isDemo else {
            if !quiet { phase = .failed("Sign in to check for updates.") }
            return
        }
        if quiet {
            guard UserDefaults.standard.object(forKey: Self.autoCheckKey) as? Bool ?? true else { return }
            if let lastCheck, Date().timeIntervalSince(lastCheck) < 30 * 60 { return }
        }
        switch phase {
        case .downloading, .installing: return
        default: break
        }
        if !quiet { phase = .checking }
        lastCheck = Date()
        struct Downloads: Decodable { let mac: Release? }
        do {
            let result: Downloads = try await store.convex.query("appDownloads:downloads")
            if let mac = result.mac, Self.isNewer(mac.version, than: Self.currentVersion) {
                phase = .available(mac)
                await announce(mac)
            } else {
                phase = quiet ? .idle : .upToDate
            }
        } catch {
            phase = quiet ? .idle : .failed(error.localizedDescription)
        }
    }

    static let autoCheckKey = "nidus.updates.automatic"
    private static let announcedKey = "nidus.updates.announced"

    /// A Mac notification, once per version: "Update available". Clicking it opens Software Update.
    private func announce(_ release: Release) async {
        guard UserDefaults.standard.string(forKey: Self.announcedKey) != release.version else { return }
        let center = UNUserNotificationCenter.current()
        let settings = await center.notificationSettings()
        guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else { return }
        let content = UNMutableNotificationContent()
        content.title = "Update available"
        content.body = "Nidus for IT \(release.version) is ready to install. You have \(Self.currentVersion)."
        content.sound = .default
        content.userInfo = ["kind": Self.notificationKind]
        let request = UNNotificationRequest(identifier: "\(Self.notificationKind).\(release.version)", content: content, trigger: nil)
        if (try? await center.add(request)) != nil {
            UserDefaults.standard.set(release.version, forKey: Self.announcedKey)
        }
    }

    /// "1.15" < "1.15.1" < "1.16"; a pre-release suffix (`-beta`) counts as older than the plain version.
    static func isNewer(_ candidate: String, than current: String) -> Bool {
        func parts(_ v: String) -> (numbers: [Int], pre: Bool) {
            let core = v.split(whereSeparator: { $0 == "-" || $0 == "+" }).first.map(String.init) ?? v
            return (core.split(separator: ".").map { Int($0) ?? 0 }, v.contains("-"))
        }
        let a = parts(candidate), b = parts(current)
        for i in 0..<max(a.numbers.count, b.numbers.count) {
            let x = i < a.numbers.count ? a.numbers[i] : 0
            let y = i < b.numbers.count ? b.numbers[i] : 0
            if x != y { return x > y }
        }
        return !a.pre && b.pre
    }

    // MARK: Installing

    func install(_ store: SessionStore) {
        guard let release = available else { return }
        Task {
            do {
                try await performInstall(release, store: store)
            } catch {
                phase = .failed(error.localizedDescription)
            }
        }
    }

    private func performInstall(_ release: Release, store: SessionStore) async throws {
        phase = .downloading(0)
        struct Link: Decodable { let url: String; let fileName: String }
        struct Args: Encodable { let platform = "mac" }
        let link: Link = try await store.convex.mutation("appDownloads:downloadLink", Args())
        guard let url = URL(string: link.url) else { throw NidusError(message: "The download link is not valid.") }

        let work = FileManager.default.temporaryDirectory.appending(path: "NidusUpdate-\(UUID().uuidString)", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: work, withIntermediateDirectories: true)
        let file = work.appending(path: link.fileName)
        try await download(url, to: file, expected: release.size)

        phase = .installing
        let digest = try SHA256.hash(data: Data(contentsOf: file, options: .mappedIfSafe)).map { String(format: "%02x", $0) }.joined()
        guard digest.lowercased() == release.sha256.lowercased() else {
            throw NidusError(message: "The download didn't match the published release. Nothing was changed.")
        }

        let ext = file.pathExtension.lowercased()
        if ext == "pkg" {
            // An installer package runs in Apple's Installer, which asks for permission itself.
            NSWorkspace.shared.open(file)
            NSApp.terminate(nil)
            return
        }

        let source = work.appending(path: "source", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: source, withIntermediateDirectories: true)
        if ext == "dmg" {
            let mount = work.appending(path: "mount", directoryHint: .isDirectory)
            try FileManager.default.createDirectory(at: mount, withIntermediateDirectories: true)
            try run("/usr/bin/hdiutil", ["attach", file.path, "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", mount.path])
            guard let app = try FileManager.default.contentsOfDirectory(at: mount, includingPropertiesForKeys: nil).first(where: { $0.pathExtension == "app" }) else {
                try? run("/usr/bin/hdiutil", ["detach", mount.path, "-force"])
                throw NidusError(message: "The update has no app inside.")
            }
            try run("/usr/bin/ditto", [app.path, source.appending(path: app.lastPathComponent).path])
            try? run("/usr/bin/hdiutil", ["detach", mount.path, "-force"])
        } else if ext == "zip" {
            try run("/usr/bin/ditto", ["-x", "-k", file.path, source.path])
        } else {
            throw NidusError(message: "This kind of update file (\(ext)) can't be installed automatically.")
        }

        guard let newApp = try FileManager.default.contentsOfDirectory(at: source, includingPropertiesForKeys: nil).first(where: { $0.pathExtension == "app" }) else {
            throw NidusError(message: "The update has no app inside.")
        }
        try Self.verify(newApp)

        let current = Bundle.main.bundleURL
        let parent = current.deletingLastPathComponent()
        guard FileManager.default.isWritableFile(atPath: parent.path) else {
            // No permission to replace it here: hand the person the downloaded file instead.
            NSWorkspace.shared.activateFileViewerSelecting([file])
            throw NidusError(message: "Nidus can't replace itself in \(parent.path). The update is in Finder; drag it to Applications.")
        }
        try relaunch(replacing: current, with: newApp)
    }

    private func download(_ url: URL, to destination: URL, expected: Double) async throws {
        let (bytes, response) = try await URLSession.shared.bytes(from: url)
        guard (response as? HTTPURLResponse).map({ (200..<300).contains($0.statusCode) }) ?? false else {
            throw NidusError(message: "The update could not be downloaded.")
        }
        FileManager.default.createFile(atPath: destination.path, contents: nil)
        let handle = try FileHandle(forWritingTo: destination)
        defer { try? handle.close() }
        var buffer = Data()
        buffer.reserveCapacity(1 << 20)
        var received = 0.0
        for try await byte in bytes {
            buffer.append(byte)
            if buffer.count >= 1 << 20 {
                try handle.write(contentsOf: buffer)
                received += Double(buffer.count)
                buffer.removeAll(keepingCapacity: true)
                if expected > 0 { phase = .downloading(min(received / expected, 1)) }
            }
        }
        try handle.write(contentsOf: buffer)
    }

    /// The new app must be validly signed by this app's team, with this app's bundle id.
    static func verify(_ app: URL) throws {
        guard let bundle = Bundle(url: app), bundle.bundleIdentifier == Bundle.main.bundleIdentifier else {
            throw NidusError(message: "The update is a different app. Nothing was changed.")
        }
        var staticCode: SecStaticCode?
        guard SecStaticCodeCreateWithPath(app as CFURL, [], &staticCode) == errSecSuccess, let staticCode,
              SecStaticCodeCheckValidity(staticCode, SecCSFlags(rawValue: kSecCSCheckAllArchitectures), nil) == errSecSuccess
        else {
            throw NidusError(message: "The update's signature isn't valid. Nothing was changed.")
        }
        guard let team = teamIdentifier(of: staticCode), let ours = ownTeamIdentifier(), team == ours else {
            throw NidusError(message: "The update isn't signed by the same developer. Nothing was changed.")
        }
    }

    private static func teamIdentifier(of code: SecStaticCode) -> String? {
        var info: CFDictionary?
        guard SecCodeCopySigningInformation(code, SecCSFlags(rawValue: kSecCSSigningInformation), &info) == errSecSuccess,
              let dict = info as? [String: Any] else { return nil }
        return dict[kSecCodeInfoTeamIdentifier as String] as? String
    }

    private static func ownTeamIdentifier() -> String? {
        var code: SecCode?
        guard SecCodeCopySelf([], &code) == errSecSuccess, let code else { return nil }
        var staticCode: SecStaticCode?
        guard SecCodeCopyStaticCode(code, [], &staticCode) == errSecSuccess, let staticCode else { return nil }
        return teamIdentifier(of: staticCode)
    }

    /// Swaps the app after this process exits, then opens the new one.
    private func relaunch(replacing current: URL, with newApp: URL) throws {
        // Copy first, then swap names, so a failure leaves the old app in place.
        let script = """
        while /bin/kill -0 "$1" 2>/dev/null; do /bin/sleep 0.2; done
        /bin/rm -rf "$2.updating" "$2.old"
        /usr/bin/ditto "$3" "$2.updating" || { /usr/bin/open "$2"; exit 1; }
        /usr/bin/xattr -dr com.apple.quarantine "$2.updating" 2>/dev/null
        /bin/mv "$2" "$2.old" && /bin/mv "$2.updating" "$2" && /bin/rm -rf "$2.old"
        [ -d "$2" ] || /bin/mv "$2.old" "$2"
        /usr/bin/open "$2"
        """
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/bin/sh")
        process.arguments = ["-c", script, "nidus-update", String(ProcessInfo.processInfo.processIdentifier), current.path, newApp.path]
        try process.run()
        NSApp.terminate(nil)
    }

    @discardableResult
    private func run(_ tool: String, _ arguments: [String]) throws -> String {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: tool)
        process.arguments = arguments
        let pipe = Pipe()
        process.standardOutput = pipe
        process.standardError = pipe
        try process.run()
        process.waitUntilExit()
        let output = String(decoding: pipe.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
        guard process.terminationStatus == 0 else {
            throw NidusError(message: "The update could not be unpacked (\(URL(fileURLWithPath: tool).lastPathComponent)).")
        }
        return output
    }
}

/// Nidus for IT → Check for Updates… (also opened from the update banner).
struct SoftwareUpdateView: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.dismissWindow) private var dismissWindow
    private let updater = MacUpdater.shared

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                Image(nsImage: NSApplication.shared.applicationIconImage).resizable().frame(width: 56, height: 56)
                VStack(alignment: .leading) {
                    Text("Nidus for IT").font(.title2.weight(.semibold))
                    Text("You have version \(MacUpdater.currentVersion).").foregroundStyle(.secondary)
                }
            }
            switch updater.phase {
            case .idle, .checking:
                HStack { ProgressView().controlSize(.small); Text("Checking for updates…") }
            case .upToDate:
                Label("Nidus for IT is up to date.", systemImage: "checkmark.circle.fill").foregroundStyle(.green)
            case let .available(release):
                Text("Version \(release.version) is available.").font(.headline)
                if let notes = release.notes, !notes.isEmpty {
                    ScrollView { Text(notes).frame(maxWidth: .infinity, alignment: .leading).textSelection(.enabled) }
                        .frame(maxHeight: 160)
                        .padding(8)
                        .background(.background.secondary, in: .rect(cornerRadius: 8))
                }
                Text("Nidus quits, installs the update and opens again.").font(.callout).foregroundStyle(.secondary)
            case let .downloading(progress):
                ProgressView(value: progress) { Text("Downloading…") }
            case .installing:
                HStack { ProgressView().controlSize(.small); Text("Installing…") }
            case let .failed(message):
                Label(message, systemImage: "exclamationmark.triangle.fill").foregroundStyle(.orange)
            }
            HStack {
                Spacer()
                if updater.available != nil {
                    Button("Later") {
                        updater.dismissedVersion = updater.available?.version
                        dismissWindow(id: "updates")
                    }
                    Button("Install and Relaunch") { updater.install(store) }
                        .keyboardShortcut(.defaultAction)
                } else {
                    Button("Check Again") { Task { await updater.check(store, quiet: false) } }
                        .disabled(updater.phase == .checking)
                    Button("Done") { dismissWindow(id: "updates") }.keyboardShortcut(.defaultAction)
                }
            }
        }
        .padding(24)
        .frame(width: 440)
        .task {
            if updater.available == nil { await updater.check(store, quiet: false) }
        }
    }
}

/// Shown across the top of the main window while an update waits.
struct MacUpdateBanner: View {
    @Environment(SessionStore.self) private var store
    @Environment(\.openWindow) private var openWindow
    private let updater = MacUpdater.shared

    var body: some View {
        if let release = updater.available, release.version != updater.dismissedVersion {
            HStack {
                Image(systemName: "arrow.down.circle.fill").foregroundStyle(Color.accentColor)
                Text("Nidus for IT \(release.version) is available.").font(.callout)
                Spacer()
                Button("Later") { updater.dismissedVersion = release.version }
                Button("Update…") { openWindow(id: "updates") }.buttonStyle(.borderedProminent)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
            .background(.bar)
            .overlay(alignment: .bottom) { Divider() }
        }
    }
}
