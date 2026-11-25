import AppKit
import SwiftUI
import UniformTypeIdentifiers

// MARK: - Loading

/// Loads a value, shows progress and errors, and reloads on ⌘R (`Reloader`) or `id` changes.
struct Loaded<Value, Content: View>: View {
    @Environment(Reloader.self) private var reloader
    var id: AnyHashable = 0
    let load: () async throws -> Value
    @ViewBuilder let content: (Value, _ reload: @escaping () async -> Void) -> Content

    @State private var value: Value?
    @State private var error: String?

    init(id: AnyHashable = 0, load: @escaping () async throws -> Value, @ViewBuilder content: @escaping (Value, @escaping () async -> Void) -> Content) {
        self.id = id
        self.load = load
        self.content = content
    }

    var body: some View {
        Group {
            if let value {
                content(value) { await fetch() }
            } else if let error {
                ErrorState(message: error) { Task { await fetch() } }
            } else {
                ProgressView().controlSize(.large).frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .task(id: TaskKey(id: id, tick: reloader.tick)) { await fetch() }
    }

    private struct TaskKey: Hashable { let id: AnyHashable; let tick: Int }

    private func fetch() async {
        do {
            value = try await load()
            error = nil
        } catch is CancellationError {
        } catch {
            if value == nil { self.error = error.localizedDescription }
        }
    }
}

struct ErrorState: View {
    let message: String
    var retry: (() -> Void)?

    var body: some View {
        ContentUnavailableView {
            Label("Couldn't load", systemImage: "exclamationmark.triangle")
        } description: {
            Text(message)
        } actions: {
            if let retry { Button("Try Again", action: retry) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// Runs an action, showing a failure in an alert. Use `busy` for progress.
@Observable
final class ActionRunner {
    var busy = false
    var error: String?
    var notice: String?

    func run(_ work: @escaping () async throws -> Void) {
        Task { await perform(work) }
    }

    @discardableResult
    func perform(_ work: () async throws -> Void) async -> Bool {
        busy = true
        defer { busy = false }
        do {
            try await work()
            return true
        } catch is CancellationError {
            return false
        } catch {
            self.error = error.localizedDescription
            return false
        }
    }
}

extension View {
    /// Shows `runner.error` and `runner.notice` as alerts.
    func runnerAlerts(_ runner: ActionRunner) -> some View {
        self
            .alert("Something went wrong", isPresented: Binding(get: { runner.error != nil }, set: { if !$0 { runner.error = nil } })) {
                Button("OK") { runner.error = nil }
            } message: { Text(runner.error ?? "") }
            .alert("Done", isPresented: Binding(get: { runner.notice != nil }, set: { if !$0 { runner.notice = nil } })) {
                Button("OK") { runner.notice = nil }
            } message: { Text(runner.notice ?? "") }
    }
}

// MARK: - Layout

/// A titled page with an optional subtitle, used as the root of most sections.
struct PageHeader: View {
    let title: String
    var subtitle: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.largeTitle.weight(.semibold))
            if let subtitle { Text(subtitle).foregroundStyle(.secondary) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A rounded card for dashboard tiles and detail panels.
struct Card<Content: View>: View {
    var title: String?
    var systemImage: String?
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let title {
                Label {
                    Text(title).font(.headline)
                } icon: {
                    if let systemImage { Image(systemName: systemImage) }
                }
            }
            content
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.background.secondary, in: .rect(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(.separator.opacity(0.5)))
    }
}

struct KPI: View {
    @Environment(\.brand) private var brand
    let title: String
    let value: String
    var systemImage: String
    var action: (() -> Void)?

    var body: some View {
        Button { action?() } label: {
            VStack(alignment: .leading, spacing: 6) {
                Image(systemName: systemImage).foregroundStyle(brand.highlight).font(.title3)
                Text(value).font(.title.weight(.semibold)).monospacedDigit()
                Text(title).foregroundStyle(.secondary)
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(.background.secondary, in: .rect(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(.separator.opacity(0.5)))
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .disabled(action == nil)
    }
}

/// A label/value row in a detail form; hidden when the value is empty.
struct Field: View {
    let label: String
    let value: String?

    init(_ label: String, _ value: String?) {
        self.label = label
        self.value = value
    }

    var body: some View {
        if let value, !value.isEmpty {
            LabeledContent(label) { Text(value).textSelection(.enabled) }
        }
    }
}

struct StatusBadge: View {
    let text: String
    var tone: Tone = .neutral

    enum Tone { case neutral, good, warn, bad, info }

    var body: some View {
        Text(text)
            .font(.caption.weight(.medium))
            .padding(.horizontal, 7)
            .padding(.vertical, 2)
            .background(color.opacity(0.15), in: .capsule)
            .foregroundStyle(color)
    }

    private var color: Color {
        switch tone {
        case .neutral: .secondary
        case .good: .green
        case .warn: .orange
        case .bad: .red
        case .info: .blue
        }
    }

    static func tone(forStatus status: String) -> Tone {
        switch status {
        case "in_stock", "active", "approved", "signed", "done", "completed", "ok", "succeeded", "available", "returned", "paid": .good
        case "in_repair", "pending", "submitted", "on_hold", "proposed", "expiring", "reserved", "checked_out", "requested", "running", "queued": .warn
        case "lost", "rejected", "declined", "conflict", "failed", "overdue", "expired", "cancelled": .bad
        case "assigned", "planned", "new": .info
        default: .neutral
        }
    }
}

/// A filter switch in the toolbar: an icon button that stays highlighted while it's on.
struct FilterToggle: View {
    let title: String
    let systemImage: String
    @Binding var isOn: Bool

    var body: some View {
        Toggle(isOn: $isOn) { Label(title, systemImage: systemImage) }
            .toggleStyle(.button)
            .help(isOn ? "\(title): on" : title)
    }
}

/// Text with a link-style action that opens a route.
struct RouteButton: View {
    @Environment(Navigator.self) private var navigator
    let title: String
    let route: MacRoute

    init(_ title: String, _ route: MacRoute) {
        self.title = title
        self.route = route
    }

    var body: some View {
        Button(title) { navigator.open(route) }
            .buttonStyle(.link)
    }
}

/// Context menu items for a record: open here or in a new window.
struct OpenMenu: View {
    @Environment(Navigator.self) private var navigator
    @Environment(\.openWindow) private var openWindow
    let route: MacRoute

    var body: some View {
        Button("Open") { navigator.open(route) }
        Button("Open in New Window") { openWindow(id: "record", value: route) }
    }
}

// MARK: - Formatting

enum Fmt {
    static func date(_ ms: Double?) -> String {
        guard let ms else { return "—" }
        return Date(timeIntervalSince1970: ms / 1000).formatted(date: .abbreviated, time: .omitted)
    }

    /// A day stored as UTC midnight (fiscal ranges), shown as that calendar day.
    static func utcDate(_ ms: Double) -> String {
        var style = Date.FormatStyle(date: .abbreviated, time: .omitted)
        style.timeZone = TimeZone(identifier: "UTC")!
        return Date(timeIntervalSince1970: ms / 1000).formatted(style)
    }

    static func dateTime(_ ms: Double?) -> String {
        guard let ms else { return "—" }
        return Date(timeIntervalSince1970: ms / 1000).formatted(date: .abbreviated, time: .shortened)
    }

    static func relative(_ ms: Double?) -> String {
        guard let ms else { return "—" }
        return Date(timeIntervalSince1970: ms / 1000).formatted(.relative(presentation: .named))
    }

    static func money(_ minor: Double?, _ currency: String?) -> String {
        guard let minor else { return "—" }
        return formatMinor(minor, currency ?? "USD")
    }

    static func number(_ value: Double?) -> String {
        guard let value else { return "—" }
        return value.formatted(.number.precision(.fractionLength(0...2)))
    }

    /// "2026-11-17" day strings.
    static func day(_ day: String?) -> String {
        guard let day, let date = dayFormatter.date(from: day) else { return day ?? "—" }
        return date.formatted(date: .abbreviated, time: .omitted)
    }

    static let dayFormatter: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    static func dayString(_ date: Date) -> String { dayFormatter.string(from: date) }

    static func ms(_ date: Date) -> Double { (date.timeIntervalSince1970 * 1000).rounded() }

    /// UTC midnight of the calendar day `date` shows here, the way the web stores a picked day
    /// (purchase date, warranty end). Saving local time would shift the day for people west of UTC.
    static func utcMidnight(_ date: Date) -> Double { date.utcMidnightMillis }

    /// The local date to show in a date picker for a day stored as UTC midnight.
    static func localDay(fromUTC ms: Double) -> Date { ms.localDayFromUTC }

    /// A stored day (UTC midnight), or "—".
    static func storedDay(_ ms: Double?) -> String {
        guard let ms else { return "—" }
        return utcDate(ms)
    }

    static func title(_ raw: String) -> String {
        let spaced = raw.replacingOccurrences(of: "_", with: " ")
        return spaced.prefix(1).uppercased() + spaced.dropFirst()
    }

    /// Minor units from text like "1,299.00".
    static func minor(from text: String) -> Double? {
        let cleaned = text.replacingOccurrences(of: ",", with: "").trimmingCharacters(in: .whitespaces)
        guard !cleaned.isEmpty, let value = Double(cleaned) else { return nil }
        return (value * 100).rounded()
    }

    static func major(_ minor: Double?) -> String {
        guard let minor else { return "" }
        return String(format: "%.2f", minor / 100)
    }
}

extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}

// MARK: - Alerts

enum MacAlert {
    /// An alert shown once the current sheet has closed, for news that outlives it.
    @MainActor static func later(_ title: String, _ message: String) {
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(400))
            let alert = NSAlert()
            alert.messageText = title
            alert.informativeText = message
            if let window = NSApp.keyWindow ?? NSApp.mainWindow {
                alert.beginSheetModal(for: window) { _ in }
            } else {
                alert.runModal()
            }
        }
    }
}

// MARK: - Files

enum MacFiles {
    /// Saves data with a Save panel. Returns the URL written, or nil if cancelled.
    @discardableResult
    static func save(_ data: Data, suggestedName: String) -> URL? {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedName
        panel.canCreateDirectories = true
        guard panel.runModal() == .OK, let url = panel.url else { return nil }
        do {
            try data.write(to: url)
            return url
        } catch {
            NSAlert(error: error).runModal()
            return nil
        }
    }

    /// Downloads a URL and offers to save it.
    static func download(_ url: URL, suggestedName: String) async throws {
        let (data, response) = try await URLSession.shared.data(from: url)
        guard (response as? HTTPURLResponse).map({ (200..<300).contains($0.statusCode) }) ?? true else {
            throw NidusError(message: "The download failed.")
        }
        save(data, suggestedName: suggestedName)
    }

    /// Picks one file. `types` limits what can be chosen.
    static func pick(_ types: [UTType]) -> URL? {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = types
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        return panel.runModal() == .OK ? panel.url : nil
    }

    static func contentType(of url: URL) -> String {
        UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
    }
}
