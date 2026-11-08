# Nidus for iOS

Native SwiftUI client for Nidus. It replaces the removed Expo app (`apps/mobile`).

- Project: `apps/ios/Nidus.xcodeproj`, target and scheme `Nidus`, bundle id `sh.nidus.app`.
- Sources: `apps/ios/Nidus/`. The folder is synchronized with the target, so files added there are built automatically.
- Not part of the pnpm workspace. GitHub Actions does not build or ship it.

## Build

Open `apps/ios/Nidus.xcodeproj` in Xcode and run the `Nidus` scheme, or:

```bash
xcodebuild -project apps/ios/Nidus.xcodeproj -scheme Nidus \
  -destination 'generic/platform=iOS Simulator' build
```

Set your development team under Signing & Capabilities before you run on a device.

## Backend notes

- Convex prod is `tangible-hummingbird-508` and dev is `flippant-puma-801`.
- Auth is not wired yet. Better Auth no longer trusts any app scheme (`itam://` and `exp://` were removed). Pick company email/password with a bearer session or Microsoft SSO through `ASWebAuthenticationSession` first, then add the matching trusted origin in `packages/convex/convex/auth.ts`.
- Push: the `push` alert channel records `not_configured` until APNs registration and send are added.
- Scanning: read the types in `packages/shared/src/scan.ts` with AVFoundation, and run codes through the same rules as `normalizeScanCode` before lookup. An asset's QR content is exactly its asset tag.
- App icon source: `apps/web/public/android-chrome-512.png`.
