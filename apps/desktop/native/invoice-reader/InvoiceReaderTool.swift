// The Mac desktop app's invoice reader: a small command-line helper around the
// same on-device reader the phone app uses (apps/mobile/modules/invoice-reader/
// ios/OnDeviceInvoiceReader.swift, compiled in unchanged). Apple's on-device model
// reads the file; nothing is sent anywhere. Electron runs it (src/invoice-reader.js).
//
//   nidus-invoice-reader --check
//       {"available":true} or {"available":false,"reason":"…"}
//   nidus-invoice-reader <file> <content-type>   (stdin: {"assetCategories":[…],"stockCategories":[…]})
//       {"ok":true,"read":{…}} or {"ok":false,"message":"…"}; progress lines on stderr
import Foundation

/// The shared reader throws these; the iOS app defines its own in Core.
struct NidusError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

private struct Categories: Decodable {
    var assetCategories: [String]?
    var stockCategories: [String]?
}

private struct Success: Encodable {
    let ok = true
    let read: DeviceInvoiceRead
}

private func emit(_ object: [String: Any]) {
    let data = (try? JSONSerialization.data(withJSONObject: object)) ?? Data("{}".utf8)
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data("\n".utf8))
}

@main
struct InvoiceReaderTool {
    static func main() async {
        let args = Array(CommandLine.arguments.dropFirst())
        if args.first == "--check" {
            if let reason = OnDeviceInvoiceReader.unavailableReason {
                emit(["available": false, "reason": reason])
            } else {
                emit(["available": true])
            }
            return
        }
        guard args.count == 2 else {
            emit(["ok": false, "message": "Usage: nidus-invoice-reader <file> <content-type>"])
            exit(2)
        }
        let stdin = FileHandle.standardInput.readDataToEndOfFile()
        let categories = (try? JSONDecoder().decode(Categories.self, from: stdin)) ?? Categories()
        do {
            let data = try Data(contentsOf: URL(fileURLWithPath: args[0]))
            let read = try await OnDeviceInvoiceReader.read(
                data: data,
                contentType: args[1],
                assetCategories: categories.assetCategories ?? [],
                stockCategories: categories.stockCategories ?? []
            ) { line in
                FileHandle.standardError.write(Data("progress: \(line)\n".utf8))
            }
            let output = try JSONEncoder().encode(Success(read: read))
            FileHandle.standardOutput.write(output)
            FileHandle.standardOutput.write(Data("\n".utf8))
        } catch {
            emit(["ok": false, "message": error.localizedDescription])
            exit(1)
        }
    }
}
