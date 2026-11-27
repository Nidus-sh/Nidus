import ExpoModulesCore
import Foundation

/// The shared reader throws these; the Swift app defined its own in Core.
struct NidusError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

/// `invoice-reader`: Apple's on-device model reads an invoice file. Nothing is sent anywhere.
public final class InvoiceReaderModule: Module {
    public func definition() -> ModuleDefinition {
        Name("InvoiceReader")
        Events("onProgress")

        /// Null when the reader can run on this device, else why it can't.
        Function("unavailableReason") { () -> String? in
            OnDeviceInvoiceReader.unavailableReason
        }

        Constant("readBy") { OnDeviceInvoiceReader.readBy }

        /// Reads a local file (`file://…`) and returns the read as JSON text (`DeviceInvoiceRead`).
        AsyncFunction("read") { (fileUri: String, contentType: String, assetCategories: [String], stockCategories: [String]) async throws -> String in
            guard let url = URL(string: fileUri) else { throw NidusError(message: "The invoice file could not be opened.") }
            let data = try Data(contentsOf: url)
            let read = try await OnDeviceInvoiceReader.read(
                data: data,
                contentType: contentType,
                assetCategories: assetCategories,
                stockCategories: stockCategories
            ) { [weak self] line in
                self?.sendEvent("onProgress", ["message": line])
            }
            let json = try JSONEncoder().encode(read)
            return String(decoding: json, as: UTF8.self)
        }
    }
}
