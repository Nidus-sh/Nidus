#!/bin/sh
# Builds the Mac invoice reader helper into apps/desktop/build/native/.
# Same concurrency settings as the iOS project (MainActor by default, approachable concurrency).
# Apple silicon only (Apple Intelligence needs it); macOS 27 or later at run time, like the Swift Mac app.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out="$here/../../build/native"
mkdir -p "$out"
xcrun swiftc -O -parse-as-library -swift-version 6 \
  -default-isolation MainActor \
  -enable-upcoming-feature NonisolatedNonsendingByDefault \
  -enable-upcoming-feature InferIsolatedConformances \
  -target arm64-apple-macos27.0 \
  -o "$out/nidus-invoice-reader" \
  "$here/InvoiceReaderTool.swift" \
  "$here/../../../mobile/modules/invoice-reader/ios/OnDeviceInvoiceReader.swift"
echo "Built $out/nidus-invoice-reader"
