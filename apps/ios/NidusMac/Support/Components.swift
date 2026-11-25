import AppKit
import CoreImage.CIFilterBuiltins
import SwiftUI

// MARK: - Pickers

/// Locations, loaded once per sheet. `nil` selection means none.
struct LiveLocationPicker: View {
    @Environment(SessionStore.self) private var store
    let title: String
    @Binding var selection: ConvexID?
    var allowNone = true
    @State private var locations: [Location] = []

    var body: some View {
        Picker(title, selection: $selection) {
            if allowNone || selection == nil { Text(allowNone ? "None" : "Choose…").tag(ConvexID?.none) }
            // Archived locations are hidden, except the one already chosen.
            ForEach(locations.filter { !$0.isArchived || $0.id == selection }) { location in
                Text(String(repeating: "   ", count: location.depth) + location.name).tag(ConvexID?.some(location.id))
            }
        }
        .task { locations = (try? await store.convex.locations())?.sorted { $0.path.localizedStandardCompare($1.path) == .orderedAscending } ?? [] }
    }
}

/// A date that may be left blank: "Set Date" adds it, "Clear" takes it away.
struct OptionalDateRow: View {
    let title: String
    @Binding var isOn: Bool
    @Binding var date: Date

    var body: some View {
        LabeledContent(title) {
            HStack(spacing: 8) {
                if isOn {
                    DatePicker(title, selection: $date, displayedComponents: .date)
                        .labelsHidden()
                        .datePickerStyle(.stepperField)
                    Button("Clear") { isOn = false }
                        .help("Leave \(title.lowercased()) blank")
                } else {
                    Button("Set Date") { isOn = true }
                }
            }
        }
    }
}

struct CategoryPicker: View {
    @Environment(SessionStore.self) private var store
    let title: String
    @Binding var selection: ConvexID?
    /// "asset" or "stock": only categories that hold that kind.
    var holding: String = "asset"
    var allowNone = false
    @State private var categories: [Category] = []

    var body: some View {
        Picker(title, selection: $selection) {
            if allowNone || selection == nil { Text(allowNone ? "None" : "Choose…").tag(ConvexID?.none) }
            // Archived categories are hidden, except the one already chosen.
            ForEach(categories.filter { ($0.kind == holding || $0.kind == "both") && (!$0.isArchived || $0.id == selection) }) { category in
                Text(category.name).tag(ConvexID?.some(category.id))
            }
        }
        .task { categories = (try? await store.convex.categories()) ?? [] }
    }
}

/// Search for a person (account holder or directory-only).
struct RecipientField: View {
    @Environment(SessionStore.self) private var store
    let title: String
    @Binding var selection: Recipient?
    @State private var search = ""
    @State private var results: [Recipient] = []

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let selection {
                LabeledContent(title) {
                    HStack {
                        Text(selection.displayName)
                        if let email = selection.email { Text(email).foregroundStyle(.secondary) }
                        Button("Change") { self.selection = nil }.buttonStyle(.link)
                    }
                }
            } else {
                TextField(title, text: $search, prompt: Text("Search people"))
                if !results.isEmpty {
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(results.prefix(8)) { person in
                            Button {
                                selection = person
                                search = ""
                                results = []
                            } label: {
                                HStack {
                                    Text(person.displayName)
                                    Text(person.email ?? person.detail ?? "").foregroundStyle(.secondary)
                                    Spacer()
                                    if person.isDirectoryOnly { StatusBadge(text: "Directory") }
                                }
                                .padding(.vertical, 4)
                                .contentShape(.rect)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(8)
                    .background(.background.secondary, in: .rect(cornerRadius: 8))
                }
            }
        }
        .task(id: search) {
            let term = search.trimmed
            guard term.count >= 2 else { results = []; return }
            try? await Task.sleep(for: .milliseconds(250))
            results = (try? await store.convex.recipients(term, limit: 12).recipients) ?? []
        }
    }
}

// MARK: - Extra fields

struct ExtraFieldRow: Identifiable, Hashable {
    let id = UUID()
    var label: String
    var value: String
}

struct ExtraFieldsEditor: View {
    @Binding var rows: [ExtraFieldRow]

    var body: some View {
        Section("Custom fields") {
            ForEach($rows) { $row in
                HStack {
                    TextField("Name", text: $row.label).frame(width: 160)
                    TextField("Value", text: $row.value)
                    Button { rows.removeAll { $0.id == row.id } } label: { Image(systemName: "minus.circle") }
                        .buttonStyle(.borderless)
                }
            }
            if rows.count < 20 {
                Button("Add Field", systemImage: "plus") { rows.append(ExtraFieldRow(label: "", value: "")) }
            }
        }
    }

    static func rows(_ fields: [ExtraField]) -> [ExtraFieldRow] { fields.map { ExtraFieldRow(label: $0.label, value: $0.value) } }
    static func fields(_ rows: [ExtraFieldRow]) -> [ExtraField] {
        rows.compactMap { row in
            guard let label = row.label.blankAsNil, let value = row.value.blankAsNil else { return nil }
            return ExtraField(label: label, value: value)
        }
    }
}

extension String {
    var blankAsNil: String? { nilIfBlank }
}

// MARK: - Labels

/// A printable QR label. An asset's QR content is exactly its asset tag; a location's is `LOC:CODE`.
struct QRLabelSheet: View {
    @Environment(\.dismiss) private var dismiss
    let code: String
    let title: String
    var subtitle: String?

    var body: some View {
        VStack(spacing: 20) {
            if let image = Self.render(code: code, title: title, subtitle: subtitle) {
                Image(nsImage: image)
                    .resizable()
                    .interpolation(.none)
                    .scaledToFit()
                    .frame(width: 480)
                    .background(.white)
                    .clipShape(.rect(cornerRadius: 8))
                    .shadow(radius: 3)
                Text("Scans as \(code)").font(.callout.monospaced()).foregroundStyle(.secondary)
                HStack {
                    Button("Save Image…") {
                        if let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
                           let png = rep.representation(using: .png, properties: [:]) {
                            MacFiles.save(png, suggestedName: "\(code).png")
                        }
                    }
                    Button("Print…") { Self.print(image, job: code) }
                        .keyboardShortcut("p", modifiers: .command)
                    Spacer()
                    Button("Done") { dismiss() }.keyboardShortcut(.defaultAction)
                }
            }
        }
        .padding(24)
        .frame(width: 540)
    }

    static func print(_ image: NSImage, job: String) {
        let view = NSImageView(image: image)
        view.frame = NSRect(origin: .zero, size: image.size)
        let info = NSPrintInfo.shared.copy() as! NSPrintInfo
        info.horizontalPagination = .fit
        info.verticalPagination = .fit
        info.jobDisposition = .spool
        let operation = NSPrintOperation(view: view, printInfo: info)
        operation.jobTitle = job
        operation.run()
    }

    /// 2:1 label at 600×300 points: QR on the left, caption on the right.
    static func render(code: String, title: String, subtitle: String?) -> NSImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(code.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage,
              let cg = CIContext().createCGImage(output, from: output.extent)
        else { return nil }
        let size = NSSize(width: 600, height: 300)
        return NSImage(size: size, flipped: true) { rect in
            NSColor.white.setFill()
            rect.fill()
            guard let context = NSGraphicsContext.current?.cgContext else { return false }
            context.interpolationQuality = .none
            context.saveGState()
            context.translateBy(x: 0, y: 300)
            context.scaleBy(x: 1, y: -1)
            context.draw(cg, in: CGRect(x: 20, y: 20, width: 260, height: 260))
            context.restoreGState()
            let titleStyle: [NSAttributedString.Key: Any] = [.font: NSFont.monospacedSystemFont(ofSize: 34, weight: .bold), .foregroundColor: NSColor.black]
            let bodyStyle: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 22), .foregroundColor: NSColor.darkGray]
            (code as NSString).draw(in: CGRect(x: 300, y: 70, width: 280, height: 90), withAttributes: titleStyle)
            (title as NSString).draw(in: CGRect(x: 300, y: 160, width: 280, height: 60), withAttributes: bodyStyle)
            if let subtitle {
                (subtitle as NSString).draw(in: CGRect(x: 300, y: 220, width: 280, height: 40), withAttributes: bodyStyle)
            }
            return true
        }
    }
}

// MARK: - Sheets

/// A standard sheet: a grouped form, Cancel and a primary action.
struct FormSheet<Content: View>: View {
    @Environment(\.dismiss) private var dismiss
    let title: String
    var action: String = "Save"
    var disabled: Bool = false
    var width: CGFloat = 520
    let runner: ActionRunner
    let submit: () async throws -> Void
    @ViewBuilder let content: Content
    /// The form's full content height, so the sheet opens tall enough to show every field.
    @State private var contentHeight: CGFloat = 0

    /// Grow with the form, up to what fits on screen; past that the form scrolls.
    private var formHeight: CGFloat {
        // A sheet can't be taller than the window it hangs from: leave room for the title and buttons.
        let window = NSApp.mainWindow?.contentLayoutRect.height ?? NSScreen.main?.visibleFrame.height ?? 800
        let limit = max(window - 150, 220)
        return contentHeight > 0 ? min(max(contentHeight, 120), limit) : 320
    }

    var body: some View {
        VStack(spacing: 0) {
            Text(title).font(.title3.weight(.semibold)).frame(maxWidth: .infinity, alignment: .leading).padding([.top, .horizontal], 20)
            Form { content }
                .formStyle(.grouped)
                .onScrollGeometryChange(for: CGFloat.self) { geometry in
                    geometry.contentSize.height + geometry.contentInsets.top + geometry.contentInsets.bottom
                } action: { _, height in
                    if abs(height - contentHeight) > 1 { contentHeight = height }
                }
                .frame(height: formHeight)
            HStack {
                if runner.busy { ProgressView().controlSize(.small) }
                Spacer()
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Button(action) {
                    Task {
                        if await runner.perform(submit) { dismiss() }
                    }
                }
                .keyboardShortcut(.defaultAction)
                .disabled(disabled || runner.busy)
            }
            .padding(16)
        }
        .frame(width: width)
        .runnerAlerts(runner)
    }
}

/// A one-field prompt, e.g. a reason or a note.
struct TextPromptSheet: View {
    let title: String
    let label: String
    var action = "Save"
    var initial = ""
    var multiline = false
    let submit: (String) async throws -> Void
    @State private var text = ""
    @State private var runner = ActionRunner()

    var body: some View {
        FormSheet(title: title, action: action, width: 440, runner: runner, submit: { try await submit(text.trimmed) }) {
            if multiline {
                TextField(label, text: $text, axis: .vertical).lineLimit(3...8)
            } else {
                TextField(label, text: $text)
            }
        }
        .onAppear { text = initial }
    }
}
