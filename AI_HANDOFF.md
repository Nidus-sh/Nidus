# AI handoff: current state of Nidus (2026-12-01)

For any AI agent picking up work here. Read `AGENTS.md` first (stack, rules, where things live) and `DECISIONS.md` for the why behind features. This file is what those don't say: where things stand **right now**, the owner's preferences, and open loose ends. Update it when you finish a chunk of work.

## Snapshot

- `main` is at `44954c9`, "Bump cross-spawn (#194)". #170, #172 and #173 are merged (PRs #191–#193).
- Branch `fix/web-bugs-174` (one commit): the #174 web fixes. Branch `fix/expo-bugs-175` (from `main`, one commit, plus this file): the #175 Expo checks, app 2.1.2 (51). Neither is pushed yet. Both append to the end of `DECISIONS.md`, so the second to merge needs a trivial conflict fix there.
- **Swift iOS/Mac app**: deleted from the repo on 2026-11-27 (`apps/ios`). The App Store still has its 1.25 (47) until the Expo app ships; restore from git history to hotfix it.
- **Desktop app** (`apps/desktop`, Mac, Windows and Linux): **Electron** since 2026-11-26, version 2.0.0, bundle id `sh.nidus.app.prod`. It wraps the web app. On a Mac it reads invoices on the device and uses the iPhone camera, and it updates itself. The Rust + GPUI app was removed and the Swift `NidusMac` is retired (all uncommitted until Jonathen commits it). It has its own npm lockfile, outside the pnpm workspace. Builds reach users through operator uploads to R2, because the repo is private and GitHub release files return 404 to outsiders.
- **Phone app** (`apps/mobile`, Expo, iPhone/iPad/Android): rebuild of the Swift app, merged in PR #184 (2026-11-28). Version 2.1.2 (51). Every row in `apps/mobile/PORTING.md` is written, and a parity check against the Swift app found no remaining gaps (2026-11-27: added Create a company, lease-return Undo, Siri trip shortcuts, iPad keyboard shortcuts, a photo viewer, and fixed the Inbox crash from `Intl.RelativeTimeFormat`, which Hermes lacks); the iOS dev client (`sh.nidus.app.devbuild`) builds and runs on the simulator against dev Convex. Not yet done: Android device run, StoreKit and Play Billing purchase tests, App Store / Play submission. Android push needs Convex env `FCM_SERVICE_ACCOUNT_JSON` (or `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY`); Play purchases need `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` (or `GOOGLE_PLAY_CLIENT_EMAIL`, `GOOGLE_PLAY_PRIVATE_KEY`) and `GOOGLE_PLAY_PACKAGE_NAME`.
- Web and Convex ship only through GitHub Actions on merge to `main` (`deploy.yml`). PRs get a preview build on dev Convex (`preview.yml`).

## Uncommitted work in the main checkout (not mine to discard)

- Untracked: `.agents/`, `.claude/`, `.github/hooks/`, `.grok/`, `apps/web/public/favicon-16.png`, `favicon-48.png`, `apps/web/scripts/`, `marketing-ads/`, `nidus-appstore-header-1920x1080.png`, `skills-lock.json`.
- Leave all of this alone unless Jonathen asks. Don't commit it as part of an unrelated change.
- Settings layout redo (2026-11-26, uncommitted, Jonathen disliked the old look): the old left-label-column + card + bordered-list-inside-the-card layout is gone. Every settings group now uses `components/settings-section.tsx` (`SettingsSection`: title and description above, controls in one card; `flush` + `SettingsRow` for switch lists with the switch on the right). Converted: Profile (all tabs, plus `dashboard-cards-editor.tsx` and `notification-preferences.tsx`), admin AI, alerts, API, branding, Entra (plus `directory-sync-card.tsx`), features, finance, integrations, owner recovery, the new-asset form, `mdm-source-form.tsx`, `favicon-settings.tsx`. Use it for any new settings page. Desktop shows the web app, so it changes too.

## Branches and worktrees

- Worktree `.claude/worktrees/asset-overage` on `feat/asset-overage` (`e9f5dab`). That work already shipped as #140 (squash). The worktree is stale and can be cleaned up when Jonathen agrees.
- Local `backup/desktop-gpui-other`: an alternate GPUI desktop 0.2.0 (`views/` folder). The GPUI app is retired, so this can be deleted when Jonathen agrees.
- Remote feature branches from merged PRs (#158–#165) are still on origin.
- `fix/role-check-hang` is never shipped.

## Recently shipped (newest first; details in DECISIONS.md)

1. **New assets pull from inventory first** (#166, iOS/Mac 1.25 build 47): New Asset on web, iOS, and Mac starts on an inventory picker filtered to Tagged assets / Assets and stock items (Quantity stock excluded and rejected by `assets.create`), with inline New item creation (`both` categories) and a Standalone asset option for one-off/fixed/leased Tagged assets. Pre-fills tag/name/category/cost/location, links `assets.stockItemId`, and deducts 1 unit when on hand at the chosen location without blocking at 0. Existing assets can also be connected/relinked/disconnected via `assets.linkInventory` with a stock choice (`none`, `add` +1, or `pull` -1) and optional lease buyout (`markOwned`). Seed data updated with 6 `both` hardware categories (17 SKUs) and `devSeed:reseed`.
2. **Stock issued as assets** (#165): `stock.move` with `asAssets` for "Assets and stock" categories. Discovery auto-links a device whose serial is on exactly one active asset (`autoLinkSerialMatches`), whatever the human-approval tenet says.
2. **iOS subscription terms and legal links** on the plan screen, for App Review guideline 3.1.2 (#164).
3. **Mac/iOS form fixes** (New Asset, invoice items) to match the web (#163).
4. **Faster first load** (`initialAuthTokenReuse`), a connection notice, Ctrl K fixes, marketing CTA cleanup (#161).
5. **Asset ownership** (owned/leased/rented/vendor-managed), lease returns, category templates (#159).
6. **PR previews can sign in** on dev via `ITAM_EXTRA_TRUSTED_ORIGINS` (#160), and previews became preview-only Worker versions (#158).
7. **Pay-per-asset overage** through a Stripe Billing Meter (#140), App Review company `appreview` (#141), marketing pages rebuilt on the design kit.

## How Jonathen likes things

- **No slide-over panels** for record details. Use full detail routes (list renders `<Outlet />` when the child matches, like `assets.tsx` and `people.tsx`). Small create dialogs and phone bottom sheets are fine.
- **Never push, open a PR, merge or deploy without his explicit OK.** Approval for one action doesn't cover the next. Merge with `gh pr merge N --squash --delete-branch`.
- Write in plain, short sentences: in UI copy, docs and DECISIONS.md.
- Record each notable decision in `DECISIONS.md` under a dated `##` heading, with the reasoning and the files involved.
- When a feature or UI label changes, update the user guide (`apps/web/src/lib/docs.ts`).
- Keep web and the phone app in parity. A web feature usually needs the `apps/mobile` screens too. The desktop shows the web app.

## Open loose ends

- **#172 cron ceilings and read limits** (branch `fix/cron-ceilings-n-plus-one`, 2026-11-30): see DECISIONS.md. Shipped 2026-12-01 (PR #192); the `seatsUsed` and `assetCount` backfills are done on dev and prod. Exact asset status counts past 8,000 active assets would need stored counters (not done).
- **Same branch, 2026-12-01**: company pages could not fetch or frame signed `nidus.sh/files` links since the #187 CSP (month-end invoices all missing, likely uploads and PDF previews too); the CSP now allows the apex. Month-end invoice files now follow the invoice date unless the item was given out. `cross-spawn` pinned to 7.1.2 (critical advisory via expo).
- **#173 backend logic fixes** shipped 2026-12-01 (PR #193). Adds the `loans.by_asset_and_status` index; there's no backfill.
- **#175** still needs its device check: run the Expo app on an iPhone and an Android phone (sign-in, 403 vs 401, offline trip with photos, sign-out cleanup, scan torch, invoice read). The invoice reader change also ships in the next desktop build (same Swift file).
- **#170 backend hardening** shipped 2026-11-30 (PR #191). `secrets:encryptExisting` ran on dev and prod; every stored secret is now `enc:v2:`.
- `ITAM_EXTRA_TRUSTED_ORIGINS` was removed from prod Convex on 2026-12-01. It stays on dev for PR previews.
- **Stripe overage setup**: `npx convex run stripe:syncCatalog` (and with `--prod`) must have run once after the overage deploy. Check before touching billing. Paying customers were to get 30 days' notice of the new overage charge.
- **picomatch audit ignore** (`pnpm.auditConfig.ignoreGhsas`, GHSA-fc5q-39xc-vjpf): remove it once a patched picomatch or tinyglobby ships.
- **Cloudflare's own Git build** for `nidus-web` should stay disconnected, so only GitHub Actions deploys.
- **Electron desktop 2.0** has been packaged (Linux AppImage and tar.gz, and an unsigned Mac app) but not run in a window yet. The Mac build needs a Developer ID Application certificate in the keychain before `npm run dist:mac` can sign and notarize it. The `.deb` only builds on Linux (macOS gtar fails), which CI handles. Its installers (about 115–120 MB) go through the direct-to-R2 installer upload (DECISIONS.md, 2026-11-26). The `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` Worker secrets are set (2026-12-01, Jonathen says the token and CORS are done); the first real upload over 80 MB is the test.
- **Windows signing**: the Windows installer stays unsigned (SmartScreen warns) until Jonathen sets up Azure Trusted Signing and adds the `AZURE_TENANT_ID`/`AZURE_CLIENT_ID`/`AZURE_CLIENT_SECRET` secrets and `AZURE_SIGNING_ENDPOINT`/`_ACCOUNT`/`_PROFILE`/`_PUBLISHER` variables (top of `.github/workflows/desktop.yml`). Desktop 2.0.1 (2026-11-30) fixes the `.exe`-less download and the Windows caption buttons; it needs a Windows build uploaded on Platform console → Apps.
- Freshdesk and Datto are hidden on the marketing pages until confirmed working.
- Tax exemption (`TAX_EXEMPT_ENABLED`) and nonprofit pricing (`NONPROFIT_ENABLED`) are off on purpose. Company signup is closed (`ITAM_SIGNUP_ENABLED` must not be set on prod).

## Working tips

- `convex codegen` fails locally, so edit `packages/convex/convex/_generated/api.d.ts` by hand when you add a module. Expect merge conflicts there and in `schema.ts`.
- `npx convex data` and `npx convex run` hit **dev** unless you pass `--prod`. Never cross dev and prod code or keys.
- The shared local Convex backend is on port 3212. Don't touch 3210/3211, and don't run broad `pkill`.
- Dev test login: company `acme` (password sign-in, seeded demo data).
- New permission: add role rows. `authz:reseedRoles` runs in both deploy workflows.
- Before a PR: `pnpm --filter convex typecheck`, `pnpm --filter web typecheck`, both `test`s, `pnpm lint`, `pnpm audit --prod --audit-level high`.
- Files and images go to R2 (`lib/files.ts`), never Convex storage.
- Never print or commit secrets (full list in `AGENTS.md`).
