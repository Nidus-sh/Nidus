# Agent notes (Nidus)

Read this first. Notable decisions live in `DECISIONS.md`; add to it when you make one. Current state, open loose ends and the owner's preferences are in `AI_HANDOFF.md`; update it when you finish a chunk of work.

## Product and stack
- **Nidus** (https://nidus.sh): multi-tenant, white-label IT asset/inventory SaaS ("Built by IT, for IT").
- Web: TanStack Start (`apps/web`) on Cloudflare Worker **`nidus-web`**, routes `nidus.sh` and `*.nidus.sh/*` (one subdomain per company).
- Backend: Convex (`packages/convex`). Auth: Better Auth, session cookie scoped to `.nidus.sh`.
- Entra SSO per company; Intune/Datto device discovery; Freshdesk tickets.
- Directory people sync from Entra Graph (app-only `User.Read.All`), hourly cron (`crons.ts`).
- The Worker was renamed `itam-web` → `nidus-web`. Other internal names stay `itam` (`@itam/*`, `ITAM_*` env vars, `itam_company` cookie, `x-itam-company` header). Local company hosts use `nidus.localhost`.

## Clients: web/PWA and native iOS
- **The phone and tablet app is being rebuilt in Expo (`apps/mobile`, 2026-11-27, PR #184)** for iPhone, iPad and Android, reversing the 2026-11-08 removal now that the desktop is Electron. UI is `@expo/ui` (SwiftUI on iOS, Compose on Android); native code lives in `apps/mobile/modules/` (`nidus-native`: StoreKit 2, Keychain migration, APNs gateway; `invoice-reader`: symlinks `apps/ios/Core/Invoices/OnDeviceInvoiceReader.swift`, so keep that file). Same bundle id `sh.nidus.app.prod` so it installs over the Swift app; Android is `sh.nidus.app`. Version 2.0.0 in `app.config.ts` (bump `version` and `versionCode` per change, same feature/fix rules as below). Progress: `apps/mobile/PORTING.md`. Until it ships, the SwiftUI app below is still the one in the App Store.
- The phone app is native SwiftUI in `apps/ios/` (`apps/ios/Nidus.xcodeproj`). The same target runs on iPhone, iPad and iPhone Duo. The Mac app is a separate native macOS target, `NidusMac` ("Nidus for IT" in the Dock and Finder; `apps/ios/NidusMac/`, entitlements `apps/ios/Nidus-macOS.entitlements`, same bundle ids as iOS; shipped outside the Mac App Store with Developer ID, and it sells nothing: plans are bought on the website), with every web page except platform-operator pages. Code both apps use lives in `apps/ios/Core/` (Backend, billing, invoice reader and review, brand colors, push helpers); put shared code there and keep iOS-only modifiers behind `Core/SharedViews/PlatformShims.swift`. Mac Catalyst stays off. Layout follows the window's size, never the device idiom: tabs when compact, and a sidebar with a side-by-side list and record when wide (`Views/Shell/WideShell.swift`). Link to records with `RouteLink`, not `NavigationLink(value:)`. It is not in the pnpm workspace and CI does not build it. App icon: the web nest mark, rendered by `apps/ios/scripts/render-app-icon.swift`.
- Every change to the iOS or Mac app bumps its version in `apps/ios/Nidus.xcodeproj/project.xcproj` (project-level build settings, shared by the app, the Mac app and the `NidusWidgetsExtension` widget so their versions always match):
  - `CURRENT_PROJECT_VERSION` (build number): add 1 on every change, fix or feature.
  - `MARKETING_VERSION`: a new feature bumps the minor version and drops the patch (`1.0` → `1.1`, `1.1.2` → `1.2`). A bug fix only bumps the patch (`1.1` → `1.1.1` → `1.1.2`).
  - A change with both features and fixes counts as a feature. Bump once per change set, not once per file.
- GPS trips (`Views/Projects/TripTracker.swift`): one app-wide `TripTracker.shared` with a Live Activity (widget target `NidusWidgets/`, shared types and button intents in `Shared/TripActivity.swift`). Stops snap to a company location within about 200 ft unless the person turns off Account → GPS trips → Use company locations.
- iOS signs in with a Better Auth bearer token (`bearer` plugin plus `lib/mobileAuthPlugin.ts` for Microsoft). Release builds can reach only prod Convex; Debug builds can pick dev.
- Push alerts go to iOS through APNs (`push.ts`, `pushNode.ts` over HTTP/2, `lib/apns.ts`). Without `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY` and `APNS_BUNDLE_ID` on Convex, the `push` channel records `not_configured`. The app registers its token after sign-in (`Push/PushRegistration.swift`), with its APNs gateway read from the signed provisioning profile (never from `DEBUG`) and its bundle id, which is the push topic when it is a sibling of `APNS_BUNDLE_ID`.
- **Desktop (Mac, Windows, Linux) is `apps/desktop`**, an **Electron** app (version 2.0.0+) that shows the web app (nidus.sh and company subdomains) in its own window. It has the bundle id `sh.nidus.app.prod` so the Swift Mac app's updater installs it over itself. Navigation rules are in `src/urls.js` (`npm test`). On a Mac it reads invoices with Apple Intelligence through `native/invoice-reader` (it compiles `apps/ios/Core/Invoices/OnDeviceInvoiceReader.swift` unchanged). It installs its own updates (`src/updater.js`, offered by the web's `DesktopUpdateBanner`). The page reaches both through `window.nidusDesktop` (`src/preload.js`, typed in `apps/web/src/lib/desktop.ts`). It is outside the pnpm workspace with its own `package-lock.json`. `.github/workflows/desktop.yml` builds Windows and Linux; the Mac build is local: `npm run dist:mac` (Developer ID team 5NGS826ZP7, notary profile `nidus-notary`). The Rust + GPUI app was removed on 2026-11-26; do not reintroduce it.
- The Swift Mac app (`NidusMac`) is **retired** from 2.0.0: it stays only so its last copies can update to the Electron app. Add Mac features to the web app, not to `NidusMac`.
- Platform-operator features are **web only**.

## Deployments
- Convex **prod**: `tangible-hummingbird-508`. Convex **dev**: `flippant-puma-801`.
- Never deploy prod code or keys to dev, or dev to prod.
- Dev test login: company `acme` (password company, seeded demo data). Create more with `devSeed:createDevCompany`.
- Local dev Convex backend on port **3212** is shared by agents. Never touch 3210/3211. No broad `pkill`.

## CI/CD (GitHub Actions is the single deploy path)
- `.github/workflows/deploy.yml` runs on push to `main` (path-filtered to web/convex/shared/lockfile):
  1. **check**: typecheck shared/convex/web, tests convex/web.
  2. **Convex prod deploy** with secret `CONVEX_DEPLOY_KEY`. A guard fails the run unless the key starts with `prod:tangible-hummingbird-508|`.
  3. **Worker deploy** of `nidus-web` with secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, plus repo variable `VITE_POSTHOG_KEY`, which is inlined at build.
  4. **smoke**: GET nidus.sh and /sw.js.
- `.github/workflows/preview.yml` (same-repo PRs to `main`):
  - PR pushes deploy Convex to **dev** (`flippant-puma-801`) only. The prod key is never used.
  - The web app goes to the prod Worker **`nidus-web`** as a preview-only version: `wrangler versions upload --preview-alias preview` (never `wrangler deploy`), so it takes no `nidus.sh` traffic. URL: `https://preview-nidus-web.<account>.workers.dev`, one for all PRs (dev Convex is shared, last push wins). The job fails if the active deployment changed.
  - The version binds `nidus-files-dev` and sets `ITAM_FILES_SET=dev`, so it reads the Worker secrets `DEV_ITAM_FILES_SECRET`/`DEV_ITAM_FILES_ENCRYPTION_KEY` (`lib/file-secrets.ts`). Never upload secrets with a preview version: secrets are shared by all versions and the next prod deploy can inherit them.
  - Merge to `main` still goes through `deploy.yml` (Convex prod, then Cloudflare).
  - Limits: no company subdomains on preview, no SSO.
  - Password sign-in works there because dev Convex sets `ITAM_EXTRA_TRUSTED_ORIGINS=https://*.<account>.workers.dev` (`auth.ts`, `parseExtraTrustedOrigins`). Convex honours it only while `SITE_URL` is loopback, which is dev; never set it on prod. Without it Better Auth answers 403 `INVALID_ORIGIN`.

- Cloudflare's own Git build integration for `nidus-web` fails at the repo root ("run in the root of a workspace"). Disconnect it (Workers & Pages → nidus-web → Settings → Builds) so only GitHub Actions deploys.
- Manual deploy is a **fallback only**. Follow DECISIONS.md and the workflow steps: Convex first (`npx convex deploy` with the prod key), then the web build with `VITE_POSTHOG_KEY`, then `wrangler deploy` from `apps/web`.

## Rules
- Never push, open a PR, merge or deploy without Jonathen's explicit approval. Merge with `gh pr merge N --squash --delete-branch`.
- Deploy Convex before web.
- Never print or commit secrets: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `BETTER_AUTH_SECRET`, `ITAM_FILES_SECRET`, `ITAM_FILES_ENCRYPTION_KEY`, deploy keys, APNs keys, App Store keys (`APPSTORE_PRIVATE_KEY`), R2 API tokens (`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`), API tokens, Entra client secrets, company AI keys (`aiSettings.apiKey`).
- Never store uploaded images or invoices in Convex file storage (`ctx.storage.generateUploadUrl`/`store`). Use `lib/files.ts` (R2).
- Do not set `ITAM_SIGNUP_ENABLED` on prod. Company signup is closed.
- Keep the operator session on the shared cookie, as it works today.
- Branch `fix/role-check-hang` is never shipped.
- An asset's QR content is exactly its asset tag. Old tags resolve through `assetTagAliases`.
- Permanent asset delete is gated by the `catalog.softArchiveOnly` tenet, which is ON by default.
- Before a PR, run typecheck plus tests: `pnpm --filter <convex|web> typecheck` and `test`, plus `pnpm lint` (oxlint) and `pnpm audit --prod --audit-level high`. CI runs all four.

## Where things live
- `packages/convex/convex/`
  - `schema.ts`, `authz.ts`
  - `entra.ts`: SSO and Entra settings
  - `directory.ts` with `lib/directoryGraph.ts` and `lib/directoryPeople.ts`: people sync
  - `discovery.ts` with `lib/discovery*.ts`: Intune/Datto
  - `crons.ts`, `lib/assetTags.ts`, `lib/assetDelete.ts`
  - `lib/assignees.ts`: asset/stock holders that may be directory-only people (#65)
  - `lib/locationScope.ts`: per-user location scope (#66); use `requireScoped` for asset/stock endpoints
  - `stock.ts` `move` with `asAssets`: issue stock in an "Assets and stock" category as assigned assets, one per unit; `discovery.ts` `autoLinkSerialMatches` links a device whose serial is on exactly one asset, with no review
  - `imports.ts` with shared `csvImport.ts`: asset and stock CSV import (dry-run query, all-or-nothing commit)
  - `ai.ts` + `lib/aiConfig.ts`: each company's own Anthropic/OpenAI key (Nidus supplies no AI)
  - `invoiceImport.ts` + `invoiceImportRead.ts` (Node action, Anthropic and OpenAI SDKs): read an invoice, review in `components/invoice-review.tsx`. The iOS/Mac app reads on the device with Apple Foundation Models (`apps/ios/Nidus/Invoices/OnDeviceInvoiceReader.swift`) and saves with `invoiceImport:saveDeviceRead` (no company key)
  - `fiscal.ts` with `lib/fiscal.ts` and shared `fiscal.ts`: depreciation policy, fiscal year, cost center budgets (#70)
  - `dataExports.ts` with shared `dataExport.ts` and `xlsx.ts`: export center (background CSV or XLSX jobs in file storage, 7-day retention)
  - `reportSchedules.ts` with `lib/reportSchedules.ts`: scheduled reports (#71), run by the 15-minute cron as the owner
  - `monthEndReport.ts` with shared `monthEnd.ts`: month-end report (#72), an export kind with a `period`; scheduled monthly it covers the previous month
  - `lib/files.ts` + `files.ts`: uploaded photos/invoices/logos/favicons live in Cloudflare R2 (Worker `/files/*`, binding `FILES`), never Convex storage. See DECISIONS.md. Installers over 80 MB go straight to R2 with a presigned PUT (`/files/direct`, shared `r2Presign.ts`).
  - `receipts.ts` with `lib/receipts.ts` and shared `receipt.ts`: staff receipts (#74), recipient-signed (signed in, or from an emailed link with no sign-in at public `/sign-receipt`), hash-verified; page `/receipts`
  - `clientErrors.ts` with shared `errors.ts`: UI error codes (NX-…) reported by the browser; operator console Errors page
  - `bugReports.ts`: bug reports from any signed-in person (`/bug-reports`, user menu → Report a bug) with recent error codes and an R2 screenshot; operator console Bug reports page. `ITAM_BUG_REPORT_EMAIL` gets an email per report
  - `emails.ts`, `passwordReset.ts`, `lib/email/*`, `lib/emailLinksPlugin.ts`: Resend email, reset/invite/confirm links, security notices
  - `billing.ts` + `lib/billing.ts` with shared `billing.ts`: plans, add-ons, soft caps, nonprofit pricing, operator grants (#97). No billing row = legacy (unlimited). Gate with `requireEntitlement`; never block asset create on the cap. `tenants.ssoAddonEnabled` is a mirror on plan companies: change it only through `syncSsoMirror`
  - `stripe.ts` + `lib/stripe.ts` with shared `stripe.ts`: Stripe checkout, plan changes, portal, webhook (`/stripe/webhook`, refetches the subscription), nonprofit coupon and tax-status reconcile, trial end (#98). `billingTax.ts`: support-only tax exemption with the certificate in R2, **off** (`TAX_EXEMPT_ENABLED`) while Checkout uses Managed Payments (Stripe is the seller of record). No pay-by-invoice. Nonprofit pricing is **off** too (`NONPROFIT_ENABLED` in shared `billing.ts`); grants stay. Env `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (live key only on prod). Prices by lookup key; `stripe:syncCatalog` creates them
  - `appStore.ts` + `lib/appStore.ts` with shared `appStore.ts`: Apple in-app purchase, the iOS/Mac app's default way to pay (#100). Plans only, refetched from the App Store Server API (`/appstore/notifications`). One payer at a time with Stripe. Env `APPSTORE_ISSUER_ID`, `APPSTORE_KEY_ID`, `APPSTORE_PRIVATE_KEY`, `APPSTORE_BUNDLE_ID`. iOS: `apps/ios/Nidus/Billing/`
  - `companyModules.ts` + `lib/features.ts`: per-company optional modules (Admin → Features, #86), all off by default; use `requireFeature` in every module function
  - `projects.ts` + `lib/projects.ts`: projects, links, tasks, costs (#87–#89, #94); `mileage.ts`, `timeEntries.ts`, `vehicles.ts`, `approvals.ts` with shared approvals in `lib/entries.ts` (#90–#93); shared helpers in `packages/shared/src/projects.ts`
  - Modules from the Nov 2026 roadmap, each gated with `requireFeature`: `licenses.ts`, `contracts.ts` (renewals via the `renewals_due` alert rule), `lifecycle.ts` + `lib/lifecycle.ts` (checklists started by directory sync and SCIM), `maintenance.ts` (repairs, disposal certificates), `loaners.ts` (`loans_overdue` rule), `publicApi.ts` + `lib/webhooks.ts` (API keys, `/api/v1`, webhooks fed by `writeAudit`), `scim.ts` + `lib/scimModel.ts` (`/scim/v2`). Jamf/Kandji/Google discovery: `deviceSources.ts`, `lib/mdmSources.ts`, `lib/mdmFetch.ts`
  - `signup.ts` + `lib/signupPlugin.ts` with shared `signup.ts`: self-service signup (#99) at `/start`, emailed confirm link, 14-day Business trial by default; `onboarding.ts` is the dashboard checklist. `tenants.provision` is internal (tests and scripts only)
  - `demo.ts` + `lib/demoSeed.ts` + `lib/demoSignInPlugin.ts`: public demo company `demo.nidus.sh` (web `/demo`), shared Manager user, rebuilt nightly by cron. Run `demo:provision` once per deployment. Its data is the dev `acme` seed (`devSeed:run` uses the same `lib/demoSeed.ts`)
  - `appReview.ts`: company `appreview` for Apple's reviewers, Admin `apple@nidus.sh` with the password in Convex env `DEMO_REVIEW_PASSWORD`, Business trial and demo data. Run `appReview:provision` once per deployment. Prod also accepts sandbox purchases (review and TestFlight)
  - `lib/secretBox.ts`: integration, AI, TOTP and webhook secrets are sealed with `ITAM_SECRETS_KEY`; read them with `openSecret`, write with `sealSecret`
- `apps/web/src/lib/docs.ts` + `components/marketing/docs.tsx`: the user guide at `nidus.sh/doc` (#102). Update its page when a feature or UI label changes.
- `apps/web/src/routes/_app/`: app pages (assets, people, people.directory, discovery, inventory, admin/…). Workers config is in `apps/web/wrangler.jsonc`.
- `DECISIONS.md`: decision log and deploy notes.

## Pitfalls learned
- `convex codegen` fails locally ("anonymous-agent not found"), so `_generated/api.d.ts` is edited by hand. Expect merge conflicts there and in `schema.ts`.
- The `str()` helper in `lib/directoryGraph.ts` truncates to 200 chars. Never use it for tokens or long values; this bug broke Graph auth before.
- `npx convex data` reads dev unless you pass `--prod`.
- A new permission needs role rows: `authz:reseedRoles` adds them and runs in both deploy workflows after `convex deploy`.
- The service worker (`apps/web/public/sw.js`) turns on navigation preload, so a navigation it leaves alone must still answer with `event.preloadResponse`. Skipping `respondWith` sends the URL twice; the second Microsoft callback found its one-time state spent and showed `state_mismatch` (browsers that had visited nidus.sh).
- `wrangler deploy` reapplies `wrangler.jsonc` vars, so dashboard-only plain vars get dropped. Secrets set with `wrangler secret put` persist.
