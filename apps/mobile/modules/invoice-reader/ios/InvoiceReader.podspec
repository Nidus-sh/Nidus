Pod::Spec.new do |s|
  s.name           = 'InvoiceReader'
  s.version        = '1.0.0'
  s.summary        = 'Reads invoices on the device with Apple Foundation Models.'
  s.description    = 'Wraps apps/ios/Core/Invoices/OnDeviceInvoiceReader.swift (shared with the Electron Mac app) as an Expo module.'
  s.author         = 'Nidus'
  s.homepage       = 'https://nidus.sh'
  s.license        = { :type => 'UNLICENSED' }
  s.platforms      = { :ios => '26.0' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
  # Same concurrency settings as the Swift app and the desktop helper (MainActor by default).
  s.pod_target_xcconfig = {
    'SWIFT_VERSION' => '6.0',
    'DEFINES_MODULE' => 'YES',
    'OTHER_SWIFT_FLAGS' => '$(inherited) -default-isolation MainActor -enable-upcoming-feature NonisolatedNonsendingByDefault -enable-upcoming-feature InferIsolatedConformances',
  }
end
