# Nidus for iOS and Mac

Native SwiftUI client for Nidus. It replaces the removed Expo app (`apps/mobile`).

- Project: `apps/ios/Nidus.xcodeproj`, target and scheme `Nidus`, bundle id `sh.nidus.app`.
- Sources: `apps/ios/Nidus/` (iPhone and iPad), `apps/ios/NidusMac/` (native Mac app, target and scheme `NidusMac`), and `apps/ios/Core/` (built by both). Folders are synchronized with their targets, so files added there are built automatically.
- Not part of the pnpm workspace. GitHub Actions does not build or ship it.

## Build

Open `apps/ios/Nidus.xcodeproj` in Xcode and run the `Nidus` scheme, or:

```bash
xcodebuild -project apps/ios/Nidus.xcodeproj -scheme Nidus \
  -destination 'generic/platform=iOS Simulator' build
```

Set your development team under Signing & Capabilities before you run on a device.

## Mac app

```bash
xcodebuild -project apps/ios/Nidus.xcodeproj -scheme NidusMac -destination 'platform=macOS' build
```

Every web page except platform-operator pages. See DECISIONS.md, "Native Mac app".

Release (outside the Mac App Store): Product → Archive with the `NidusMac` scheme in Xcode, then from the repo root:

```bash
pnpm mac:dmg
```

It exports the newest NidusMac archive with Developer ID, builds the branded DMG on the Desktop, signs and notarizes it, and shows it in Finder. `pnpm mac:dmg --archive` archives first (no Xcode clicks); `--help` lists the rest. Notarizing needs a keychain profile made once with `xcrun notarytool store-credentials nidus-notary --apple-id YOUR_APPLE_ID_EMAIL --team-id 5NGS826ZP7`; without it the DMG is made but not notarized. It needs `brew install create-dmg`. Then publish the DMG in the platform console (Get apps → Mac) with the app's version (`MARKETING_VERSION`, e.g. `1.16`). Installed copies find it within three hours (and notify the person), or at once from Nidus for IT → Check for Updates…, and update themselves. The window background is `scripts/dmg/background.tiff`; change it in `scripts/render-dmg-background.swift` and regenerate (see the script's header), keeping the icon positions in `make-dmg.sh` in step with the arrow.

## Screens

Home, Assets, Inventory, People and Search tabs on the system (Liquid Glass) tab bar; every other module (discovery, support, invoices, categories, locations, counts, reports, exports, import, admin) is listed on Home. Account holds My colors and Security. See DECISIONS.md, "iOS app screens and tab bar" and "Person colors on iOS".

- `Nidus/Backend/API.swift`, `API+Modules.swift`: typed Convex calls and models.
- `Nidus/Views/AppShell.swift`: tabs, router, shared views. `Views/Brand.swift`: colors and contrast.
- `Nidus/Scan/`: AVFoundation scanner and the `normalizeScanCode` port. `Views/LabelView.swift`: QR labels.

## Backend notes

- Convex prod is `tangible-hummingbird-508` and dev is `flippant-puma-801`.
- Sign-in: company email/password and Microsoft (via `ASWebAuthenticationSession` and the `nidus://sso` handoff). Details are in DECISIONS.md under "iOS sign-in and backend selection".
- Backend: **Debug** builds (`sh.nidus.app.dev`, "Nidus Dev") show a Production/Development picker on the sign-in screen and default to Development. **Release** builds contain only Production (`NIDUS_DEV_BACKENDS` is unset). Switching is only possible while signed out, and each backend keeps its own Keychain session.
- Dev Microsoft sign-in needs the local web server (`pnpm dev:web`, port 43123) and the Simulator.
- Push: the `push` alert channel records `not_configured` until APNs registration and send are added.
- Scanning: AVFoundation reads the types in `packages/shared/src/scan.ts`; codes go through `ScanCode.normalize` (same rules as `normalizeScanCode`) before `scan:identify`. An asset's QR content is exactly its asset tag.
- App icon: the web's nest mark (`apps/web/src/components/brand-mark.tsx`) drawn at 1024 px in brand colors, with dark and tinted variants. Regenerate with `swift apps/ios/scripts/render-app-icon.swift apps/ios/Nidus/Assets.xcassets/AppIcon.appiconset apps/ios/Nidus/Assets.xcassets/LaunchMark.imageset` (the second folder also renders the launch screen mark).
