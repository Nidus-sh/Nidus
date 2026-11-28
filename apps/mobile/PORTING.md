# Porting the Swift app to Expo

`apps/mobile` replaces the SwiftUI app in `apps/ios` on iPhone, iPad and Android.
The UI is **Expo UI** (`@expo/ui` universal components: SwiftUI on iOS, Jetpack
Compose / Material 3 on Android) inside expo-router native stacks and native tabs.
Data is live: every screen subscribes with `useLive` (`src/lib/data.ts`).

Ticked rows are written and typecheck; rows marked (sim) also ran on the iOS simulator against dev Convex.

## Foundation
- [x] Backend picker, Better Auth client (password, 2FA code, Microsoft PKCE, demo, signup confirm)
- [x] Session (SecureStore per backend, Convex JWT via `setAuth`, access + modules)
- [x] Brand theme (company / personal colors, contrast rules)
- [x] Native tabs + per-tab stacks with shared record routes
- [x] Icons (SF Symbols / Material Symbols)
- [x] Wide layout (iPad, Duo unfolded, Android tablets): responsive sidebar shell (`src/components/wide-shell.tsx`)
- [x] Session migration from the Swift app's Keychain item (`modules/nidus-native`, `src/lib/session.tsx`)

## Screens (Swift file → route)
- [x] SignInView → `sign-in`
- [x] CreateCompanyView → `create-company`
- [x] ChangePasswordView → `change-password-required`, `account/password`
- [x] HomeView → `(home)/index` (acknowledgment sheet → `acknowledge/[id]`)
- [x] AccountView, MyColorsView, NotificationSettingsView, SecurityView (TOTP, passkeys) → `account/*`
- [x] AssetListView, AssetDetailView, AssetExtraSections, AssetFormView
- [x] CustodySheets (assign, return, move, add to project), ReturnToLessor, LabelSheet
- [x] StockListView, StockDetailView, StockMoveSheet, CountSessionView
- [x] PeopleListView, PersonDetailView
- [x] LocationListView, LocationDetailView, LocationContents sheets
- [x] InboxView, SearchView
- [x] CatalogViews (categories, fields, location/stock forms, reorder, inventory activity)
- [x] DiscoveryView, DiscoveryDeviceView, SupportView, LinkTicketSheet
- [x] InvoiceListView, InvoiceDetailView, InvoiceUploadSheet, InvoiceReviewSheet
- [x] ReceiptViews (list, request, detail, send copy, in-person sign)
- [x] DataViews (reports, exports, import)
- [x] ProjectViews, MileageViews, TimeViews, PlaceSearch
- [x] AdminViews (users, groups, alerts, audit, branding, entra, integrations, directory, feature requests, owner recovery)
- [x] PlanBillingView, BillingBanner (StoreKit 2 native module + Stripe web checkout)

## Device features
- [x] Scanner (expo-camera: QR and barcodes, typed entry, pick and continuous modes)
- [x] Photo capture and attachments (R2 upload via `files.ts` URLs)
- [x] Push (expo-notifications: APNs token + provisioning-profile gateway on iOS, FCM token on Android) + tap routing
- [x] GPS trips (expo-location background task) + Live Activity (expo-widgets) / Android ongoing notification
- [x] On-device invoice reading: `modules/invoice-reader` wraps `apps/ios/Core/Invoices/OnDeviceInvoiceReader.swift` (symlinked, so keep that file); Android uses the company AI key
- [x] Offline drafts (trips and time saved while offline)
- [x] Recents

## Server work for Android
- [x] `/.well-known/assetlinks.json` on nidus.sh (App Links for `/mobile/sso/callback`, `/start/confirm`)
- [x] FCM sender in `pushNode.ts` (`lib/fcm.ts` HTTP v1 alongside APNs)
- [x] Google Play Billing verification next to `appStore.ts` (`packages/shared/src/playBilling.ts`, `packages/convex/convex/playBilling.ts`, `/play/notifications`)
