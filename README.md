# Nidus

Multi-tenant IT asset management for tagged devices and quantity-based stock. The product is Nidus. Companies live on subdomains of `nidus.sh`, such as `acme.nidus.sh`. The marketing site and the operator console live on the apex: marketing at `https://nidus.sh`, the console at `https://nidus.sh/platform`. `admin.nidus.sh` and `platform.nidus.sh` open the same console and cannot be claimed as companies.

Each company has its own catalog, stock, Entra app registration, and branding. The web app is TanStack Start on Cloudflare Workers. The field app is Expo. Both use one Convex backend. Sign-in is Microsoft Entra ID through Better Auth, limited to organization directories. Permissions are calculated in Convex from that company's Entra security group object IDs.

The web app can create, search, and archive assets, record auditable stock movements, and review Intune and Datto devices. The Expo app scans tags, runs an offline count that syncs later, shows assigned assets and acknowledgments, confirms transfers and receipts, takes or chooses asset photos, prints Dymo labels, and registers for push alerts. Hourly discovery sync does not create an official asset. A person approves that on the web. A barcode does not create one either.

## Layout

```
apps/web            TanStack Start client
apps/mobile         Expo field client
packages/convex     Convex schema, functions, and Better Auth HTTP routes
packages/shared     Roles, permission names, and shared unions
```

Convex functions live in `packages/convex/convex`. The package exports `@itam/convex/api` and `@itam/convex/dataModel`.

## Prerequisites

- Node.js 22 or newer
- pnpm 10.33.4 (`corepack enable && corepack prepare pnpm@10.33.4 --activate`)
- A Convex account for a cloud dev deployment, or the local anonymous backend described below
- An Entra app registration in the organization tenant (placeholders are enough to boot the UI)

## Install

```bash
pnpm install
```

## Environment

Copy the committed examples if you want a fresh file. The examples already contain placeholder Convex URLs so the UI can boot before a deployment exists.

```bash
cp apps/web/.env.example apps/web/.env
cp apps/mobile/.env.example apps/mobile/.env
```

### Web (`apps/web/.env`)

| Variable | Purpose |
| --- | --- |
| `VITE_CONVEX_URL` | Convex client URL (`https://….convex.cloud`, or `http://127.0.0.1:3210` for the local backend) |
| `VITE_CONVEX_SITE_URL` | Convex HTTP actions URL (`https://….convex.site`, or `http://127.0.0.1:3211`) |
| `VITE_SITE_URL` | Public origin of this web app. Locally `http://127.0.0.1:43123` |
| `VITE_POSTHOG_KEY` | Optional PostHog project key for web analytics. Unset means analytics is a complete no-op. Never commit a real key |
| `VITE_POSTHOG_HOST` | Optional PostHog host. Defaults to `https://us.i.posthog.com` |

Vite inlines `VITE_*` at build time. A production Worker build must be produced with the real Convex URLs. Do not expect to swap them only in the Worker dashboard after the bundle is built.

### Mobile (`apps/mobile/.env`)

| Variable | Purpose |
| --- | --- |
| `EXPO_PUBLIC_CONVEX_URL` | Same value as `VITE_CONVEX_URL` |
| `EXPO_PUBLIC_CONVEX_SITE_URL` | Same value as `VITE_CONVEX_SITE_URL` |
| `EXPO_PUBLIC_AUTH_BASE_URL` | The **web** origin (`VITE_SITE_URL`), not the Convex site URL |
| `EXPO_PUBLIC_EAS_PROJECT_ID` | Optional. EAS project id for push token registration, used when `app.json` has no `extra.eas.projectId`. Without either, the Alerts screen says push is off and in-app alerts still work. See [Push](#push) |

A phone cannot reach `127.0.0.1` on your computer. Use a tunnel or the machine's LAN address for `SITE_URL` and `EXPO_PUBLIC_AUTH_BASE_URL` together. The Android emulator reaches the host at `10.0.2.2`.

### Convex deployment

Set these on the deployment (`pnpm exec convex env set …` from `packages/convex`). They are not Worker variables.

| Variable | Purpose |
| --- | --- |
| `SITE_URL` | Same origin as `VITE_SITE_URL`, without a trailing slash. The Entra redirect URI is `{SITE_URL}/api/auth/callback/microsoft` |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32`. Rotating it signs everyone out. This is not edited in the admin UI |
| `ITAM_BOOTSTRAP_ADMIN_GROUP_ID` | Optional. Object ID of the security group that should become Admin the first time roles are seeded |
| `ITAM_TRUST_EXPO_DEV` | Optional. `true` also trusts `exp://` when `SITE_URL` is not localhost. Localhost trusts Expo dev by default |
| `ITAM_EXTRA_TRUSTED_ORIGINS` | Dev-only. Comma-separated exact Expo Go origins such as `exp://abc-8081.exp.direct`, for testing Expo Go against prod without `ITAM_TRUST_EXPO_DEV`. Only `exp://` entries with a host and no `*` are used; http, https and wildcards are ignored. Remove it when testing is done (`convex env remove ITAM_EXTRA_TRUSTED_ORIGINS --prod`) |
| `ITAM_SIGNUP_ENABLED` | Optional. `true` keeps the public company signup form open after the first company exists. While unset, signup stays open only until a customer company exists. A saved platform tenet overrides this |
| `ITAM_PLATFORM_ADMIN_EMAIL` | Email allowed to create the first platform operator, and only while none exists. Later operators are invited from the console. Leave unset to keep that bootstrap closed |
| `ITAM_APEX_DOMAIN` | Apex for `{slug}.{apex}` links and host matching in Convex. Empty settings use this, then `nidus.sh`. For local company hosts set `nidus.localhost`. Match `VITE_APEX_DOMAIN` on the web app |
| `EXPO_ACCESS_TOKEN` | Optional. Expo access token for the account that owns the EAS project. When set, urgent and assignment alerts are also sent through the Expo push API. The in-app notification is written either way. See [Push](#push) |
| `INTUNE_DIRECTORY_ID`, `INTUNE_CLIENT_ID`, `INTUNE_CLIENT_SECRET` | Optional bootstrap for Intune, only for the company whose Entra directory matches `INTUNE_DIRECTORY_ID` (or `MICROSOFT_TENANT_ID` when the directory var is unset). A saved Intune row replaces them |
| `DATTO_API_URL`, `DATTO_API_KEY`, `DATTO_API_SECRET`, `DATTO_USERNAME`, `DATTO_PASSWORD`, `DATTO_COMPANY_SLUG` | Optional Datto bootstrap for the one company slug in `DATTO_COMPANY_SLUG`. Ignored when that slug is unset |
| `ITAM_DISCOVERY_DRY_RUN` | Optional. `fixtures` syncs sample devices. `fail` records a failed sync. Unset calls Graph and Datto. Localhost preview (`ITAM_LOCAL_DEV_BYPASS`) also uses sample devices |
| `FRESHDESK_DOMAIN`, `FRESHDESK_API_KEY`, `FRESHDESK_WEBHOOK_SECRET`, `FRESHDESK_COMPANY_SLUG`, `FRESHDESK_ASSET_TAG_FIELD` | Optional Freshdesk bootstrap for the one company slug in `FRESHDESK_COMPANY_SLUG`. Ignored when that slug is unset. A saved Freshdesk row replaces them |
| `ITAM_FRESHDESK_DRY_RUN` | Optional. `fixtures` imports sample tickets and does not call Freshdesk. `fail` records a failed sync. Unset calls the Freshdesk API for new tickets only. Localhost preview (`ITAM_LOCAL_DEV_BYPASS`) also uses sample tickets |
| `ITAM_NOTIFY_DRY_RUN` | Optional. `fixtures` records alert deliveries without calling email, Teams, or Expo. `fail` records a failed delivery. Localhost preview also uses fixtures |
| `ITAM_TEAMS_COMPANY_SLUG`, `ITAM_TEAMS_WEBHOOK_URL` | Optional Teams webhook bootstrap for one company slug. A saved row on `/admin/alerts` replaces them |

`SITE_URL` and `BETTER_AUTH_SECRET` stay deployment env vars. Microsoft app values do not, once an admin has saved them.

### Bootstrap Microsoft env (first sign-in only)

Set these only so the first admin can sign in. `common`, `organizations`, and `consumers` are rejected. The tenant value must be the organization directory GUID.

| Variable | Purpose |
| --- | --- |
| `MICROSOFT_TENANT_ID` | Directory (tenant) GUID |
| `MICROSOFT_CLIENT_ID` | Entra application (client) ID |
| `MICROSOFT_CLIENT_SECRET` | Entra client secret |

After an admin with `admin.access` saves **Entra sign-in** (`/admin/entra`), those three are ignored. New sign-ins read the Convex `integrationConfigs` row for provider `entra`. You can remove the three variables from the deployment. Rotate the client secret in Entra, then paste the new value into the admin screen. Leave the secret field blank to keep the saved secret. The UI never shows the full secret.

Until that row exists, sign-in keeps using the env values. A saved row that is missing a valid tenant, client id, or client secret does not fall back to those env vars for sign-in. Fix it in the admin screen.

The first push can succeed before any of this is set. Microsoft sign-in fails closed until either the bootstrap env vars or saved Entra settings are present.

## Entra app registration

Create an app registration in the organization tenant only (supported account types: this organization). Microsoft does not accept a wildcard hostname. Register every URI below as platform **Web**.

Production (`SITE_URL` is `https://nidus.sh`):

- `https://nidus.sh/api/auth/callback/microsoft` (apex, including Find your company, and the Expo callback)
- `https://www.nidus.sh/api/auth/callback/microsoft` and `https://app.nidus.sh/api/auth/callback/microsoft` if sign-in can start on those marketing hosts
- `https://{slug}.nidus.sh/api/auth/callback/microsoft` for that company, for example `https://acme.nidus.sh/api/auth/callback/microsoft`

Better Auth sets the redirect URI from the browser host (`x-forwarded-host`) when that host is `nidus.sh` or one label under it. `SITE_URL` is the fallback when the host is not on that list, and it is still the Expo `baseURL`. The session cookie `Domain` is `nidus.sh` when `SITE_URL` is not loopback, so a sign-in that starts on the apex is visible on the company host. Loopback keeps a host-only cookie.

- The Expo app starts OAuth on `SITE_URL`, then returns through the `itam://` scheme. That scheme is unchanged.
- Delegated Microsoft Graph permissions: `openid`, `profile`, `email`, `offline_access`, `User.Read`, `GroupMember.Read.All`. Grant admin consent. `GroupMember.Read.All` is what the group-overage lookup uses.
- Optional claim: `groups` as **Group ID** (object IDs, not names), emitted on the access token. If the claim is missing or overage is flagged, Nidus calls Graph instead.
- Optional claim: `email`, if you want an address stored on the person row. Email is never used to authorize.
- Create a client secret. For the first sign-in, store it as `MICROSOFT_CLIENT_SECRET`. After an admin can open `/admin/entra`, paste it there and remove the env var. Do not put `BETTER_AUTH_SECRET` in that screen. The admin screen lists the exact redirect URIs for the saved apex and that company's slug.

Map group **object IDs** on Administration after an Admin can sign in. If nobody can reach that screen, set `ITAM_BOOTSTRAP_ADMIN_GROUP_ID` and call the role seed (the web app seeds on the first admin mapping save; you can also run `npx convex run authz:ensureSystemRoles` once while the roles table is empty). The bootstrap group uses the saved organization tenant when Entra settings exist, otherwise `MICROSOFT_TENANT_ID`.

## Convex

From `packages/convex`:

```bash
pnpm exec convex dev
```

That writes `CONVEX_DEPLOYMENT`, `CONVEX_URL`, and `CONVEX_SITE_URL` into `packages/convex/.env.local` (gitignored). Copy the two URLs into the web and mobile env files, set the deployment variables above, and leave `convex dev` running.

`convex dev` also regenerates `packages/convex/convex/_generated`. Those files are committed so the packages typecheck before a deployment is linked. After schema changes, run `pnpm exec convex dev --once` (or leave `convex dev` running) so the deployment matches the code.

This environment had no Convex login (`npx convex whoami` is not a command in Convex 1.48). The schema was pushed with:

```bash
cd packages/convex
CONVEX_AGENT_MODE=anonymous npx convex dev --once
```

That starts a local backend at `http://127.0.0.1:3210` (HTTP actions at port 3211). Use those URLs in `.env.local` when you are on that backend. A normal `npx convex dev` after `npx convex login` creates a cloud deployment instead. Do not force anonymous mode once you are logged in; it would rebind `.env.local`.

To open the UI without a Microsoft tenant, set these on that Convex deployment while `SITE_URL` is localhost or `127.0.0.1`:

```bash
pnpm exec convex env set ITAM_LOCAL_DEV_BYPASS true
pnpm exec convex env set SITE_URL http://127.0.0.1:43123
pnpm exec convex env set BETTER_AUTH_SECRET "$(openssl rand -base64 32)"
```

Restart `convex dev` after the env change. `/sign-in` then shows **Continue as local admin** beside Microsoft. The button signs in `local-admin@nidus.localhost` with password `local-admin-dev-only`, writes the Nidus user and Admin grant, and does not call Microsoft Graph. Microsoft tenant, client id, and secret are not required for that button. The password is a local preview value, not a production secret. Unset `ITAM_LOCAL_DEV_BYPASS` (or point `SITE_URL` at any other host) and the control disappears; email/password stays disabled and sign-in is Microsoft only. Do not set the flag on a deployed site.

To fill the preview company with lived-in demo data, sign in once as the local admin, then run:

```bash
pnpm exec convex run devSeed:run            # locations, categories, people, assets with custody history, stock, tickets, discovery, notifications
pnpm exec convex run devSeedInvoices:run    # sample PDF invoices that match the seeded purchases, linked to assets and stock
```

Both run only while `ITAM_LOCAL_DEV_BYPASS` is on with a localhost `SITE_URL`. `devSeed:run` refuses a company that already has assets. Seeded people are accounts for people in the local fake directory, so the hourly directory sync keeps them active. `devSeedInvoices:clear` removes only the seeded invoices, their files, and links.

Local company links stay on loopback when `ITAM_APEX_DOMAIN` and `VITE_APEX_DOMAIN` are `nidus.localhost`. `http://acme.nidus.localhost:43123` then resolves in the browser. Leave both unset to use `nidus.sh`. `localhost` and `127.0.0.1` are still the marketing site either way. `?previewHost=acme.nidus.sh` on loopback demos a company host without DNS.

Check the public health query after the backend is up:

```bash
npx convex run system:health
```

## Web

```bash
pnpm dev:web
```

The app listens on [http://127.0.0.1:43123](http://127.0.0.1:43123).

- `/sign-in` starts the Microsoft authorization-code flow with PKCE.
- A signed-in user with no mapped group lands on `/access-denied`.
- `/dashboard` and the other shells require a session. Navigation items appear only for permissions the Convex access query returns.
- `/admin/groups` maps an Entra group object ID to Admin, Manager, Tech, Inventory, or Viewer.
- `/admin/entra` saves the Entra tenant, application id, client secret, authority, and scopes. Admins only.
- `/admin/integrations` saves Intune, Datto, and Freshdesk for this company. Secrets are write-only.
- `/support` lists linked Freshdesk tickets, issue classification, and replacement reviews. Five qualifying tickets in 90 days open a review. The asset stays in its current status.
- `/discovery` is the approval queue: new devices, proposed links, conflicts, ignored candidates, approvals, and devices missing from a source. Approving creates or links an asset. Sync does not.
- `/dashboard` shows tasks, asset KPIs, alerts, reliability, and integration health for the permissions you have. Archived assets stay out of the active counts.
- `/reports` runs the six report families, saves your own filters, and downloads Excel (SpreadsheetML) or PDF. Financial rows need a purchase date and cost.
- `/admin/alerts` edits alert rules and the Teams webhook. `/admin/audit` shows this company's audit log and a recovery posture check.
- The marketing site lives on the apex only: `/`, `/features`, `/features/asset-inventory`, `/features/mobile-scanning`, `/features/custody-audit`, `/features/reports-alerts`, `/pricing`, `/security`, `/about`, and `/contact`. On a company or platform host those paths redirect to that host's app. `/start` reserves a company. `/sign-in` finds one by slug.
- SEO: titles, descriptions, canonical, Open Graph, Twitter, and JSON-LD come from `apps/web/src/lib/seo.ts`, using `VITE_SITE_URL` as the canonical origin. `/robots.txt` and `/sitemap.xml` are server routes. Every non-apex host, `/platform`, sign-in, and app paths send `X-Robots-Tag: noindex, nofollow`. "Request access" opens a `mailto:` to `CONTACT_EMAIL` (`hello@nidus.sh`); that mailbox must exist before launch. Preview a company host locally with `?previewHost=acme.nidus.sh`.
- Platform → Tenants → **Provision** takes company name, slug, owner name, and owner email (no Entra). The owner gets a temporary password and must change it after the first sign-in. With `ITAM_EMAIL_API_KEY` and `ITAM_EMAIL_FROM` set it is emailed; until then it is shown once in the portal. **TODO: set up outbound email.** The tenant page has **Reset owner temp password** (shown once the same way) and a separate **Set up SSO** dialog for the paid Entra add-on. See [DECISIONS.md](DECISIONS.md) (Temporary owner passwords and operator SSO setup).
- A user signed in with a temporary password sees only “Choose a new password” until they change it (`POST /api/auth/company/change-password`).
- `/platform` on the apex is the operator console (overview, tenants, tenets, operators, audit). `admin.nidus.sh` and `platform.nidus.sh` redirect `/` to that console. `/platform/sign-in` is email, password, and a verification app or a passkey. The first operator still comes from `ITAM_PLATFORM_ADMIN_EMAIL`. A ready operator invites the rest.

Production build and Worker deploy:

```bash
pnpm build:web
pnpm --filter @itam/web deploy
```

`apps/web/wrangler.jsonc` uses compatibility date `2026-10-23`, `nodejs_compat`, and Workers traces. It attaches the custom domain `nidus.sh` and the route `*.nidus.sh/*`. The Worker name stays `itam-web`. `wrangler@4.152.0` ships an older `workerd` that stops at `2026-10-19`, so the workspace overrides `workerd` to `1.20261023.1`. Auth itself runs on Convex HTTP actions. The Worker only proxies `/api/auth`.

Before the first deploy, the `nidus.sh` zone has to be on the same Cloudflare account, with proxied DNS for the apex and for `*.nidus.sh`. The wildcard route does not create that DNS record. A production web build must be produced with `VITE_SITE_URL=https://nidus.sh` and `VITE_APEX_DOMAIN=nidus.sh`, because Vite inlines those values. Set `SITE_URL` on Convex to `https://nidus.sh` with no trailing slash. Do not deploy until those records exist. The steps are in [DECISIONS.md](DECISIONS.md).

## Mobile

```bash
pnpm dev:mobile
```

The Expo app asks for the company slug, then signs in with company email and password (`POST /api/auth/company/sign-in` through the Better Auth Expo client). “Continue with Microsoft” appears only when that company has the SSO add-on configured (`companyUsers.signInOptions`). The session is stored in `expo-secure-store`. After a temporary password the app opens the change-password screen first. Scan looks up an asset tag, serial, `SKU:` code, or `LOC:` code in the signed-in company and does not create a record. Counts keep lines on the device until sync. A typed code works when the camera is unavailable. Transfer confirmation compares expected and actual quantities. Sync and a shortfall do not change on-hand by themselves; an approved adjustment does.

`/inventory` on the web is the same flow without a phone: type a code into the offline count, sync it, and review the discrepancy list. Stock and location labels show the payload a scanner reads.

### Counts

A count stays on the device until **Sync**. Sync sends lines in batches of 40 (`COUNT_SYNC_BATCH_SIZE`). The draft is saved after every batch, so if the connection drops the screen shows how many lines are left and **Resume sync** sends only the rest. Resending a batch is safe: the server skips lines it already has. A synced line is locked; scanning that code again adds a new line. A draft holds up to 2,000 lines.

After a full sync, the counts screen lists the session's discrepancies (or **Show all lines**) and each line has **Photos** for condition or discrepancy photos. Photos need a connection, because the line must exist on the server first; offline, the screen says so instead of trying.

### Move

**Move** has a **Scan** button next to the SKU, from and to location, asset tag, and found-at fields. It uses the same scanner as Scan. A `SKU:` or `LOC:` label fills its own field without the prefix; a label scanned into the wrong field (for example a location label into SKU) is refused with a message. Typing still works.

### Push

Push needs a development or store build; Expo Go on Android does not receive remote push. Three things must be set, and none are set in this repo:

1. An EAS project id: `extra.eas.projectId` in `apps/mobile/app.json` (written by `eas init`) or `EXPO_PUBLIC_EAS_PROJECT_ID`. Without it the Alerts screen says push is off.
2. `EXPO_ACCESS_TOKEN` on the Convex deployment, for the Expo account that owns that project.
3. FCM credentials (Android) and an APNs key (iOS) uploaded to EAS for that project.

The app shows alerts while it is open (banner and sound, no badge) and creates an Android `alerts` channel before asking for the token. Each push carries `data.href` and `data.notificationId`. Tapping a push, including one that launched the app, opens the asset when `href` is `/asset/<id>` or `/assets/<id>`, and the in-app **Alerts** inbox for anything else. Admin and platform links never open in the phone app.

### Labels and scanning

The phone scanner reads QR, Code 128, Code 39, EAN-13, EAN-8, UPC-A, UPC-E, Data Matrix, and PDF417. Every scanned or typed code goes through the shared `normalizeScanCode` (trims, strips control characters and AIM prefixes, uppercases, canonicalizes `LOC:` and `SKU:`). A code held in view is read once; it is read again after it leaves view for two seconds or after **Scan again**. The scanner has a torch toggle, and it explains a denied camera permission (with a Settings link when the phone will not ask again) or a camera that fails to start. Typing a code always works.

**Print label** prints a QR label for Dymo LabelWriter stock. Sizes: `30334` (2-1/4" x 1-1/4", default), `30336` (1" x 2-1/8"), `30252` (1-1/8" x 3-1/2"), `30347` (1" x 1-1/2"), and `30333` (1/2" x 1", 2-up: pick the driver's 30333 paper and each 1" x 1" page prints one pair for an item, a QR-only label plus a label with the name in large type and the code under it; copies print more pairs; no brand). The QR is on the left; the tag, `SKU:`, or `LOC:` code, the name, and the company brand are on the right.

- Web: asset detail, `/inventory`, and `/locations` (one location or all of them). Pick the size and copies, then in the browser print dialog choose the Dymo printer, set the paper size to the same label, margins **None**, scale **100%**, and turn off **Fit to page**. The size choice is remembered in the browser.
- Phone: the asset screen and stock or location scan results. **Print label** opens AirPrint (iOS) or the Android print service, which needs a printer or print plugin that can reach the Dymo. Otherwise use **Share PDF** and open the PDF in Dymo Connect. The size choice is remembered on the device.

No cloud print service or Dymo SDK is used. See [DECISIONS.md](DECISIONS.md#labels-and-scanning).

### Photos

Each asset has one **Photos** gallery on the phone and on the web asset page. On the phone use **Take photo** or **Choose from library**; on the web use **Add photo**. Photos are resized to at most 1600 px on the long edge as JPEG (quality 0.8) before upload, and uploads need a connection. The preview is the photo marked **Preview**: the newest photo unless someone picked one with **Set as preview**. Anyone who can record photos (`assets.write`, `inventory.write`, or `assets.assign`) can add photos or set the preview; viewers see the gallery. Photos cannot be deleted yet.

## Checks

```bash
pnpm typecheck
pnpm test
pnpm build:web
```

`pnpm test` runs the Convex tests (deny by default, tenant isolation, Entra secret redaction, the localhost preview bypass, discovery, custody, operations, support, reporting, and the platform operator: two-factor gate, passkey enroll and sign-in, tenet defaults, audited enforcement, console actions, operator sign-in rate limit, reserved subdomains, and host resolution) and the web brand-theme check. There is no ESLint config.

Acknowledgment email is optional. Set `ITAM_EMAIL_API_KEY` and `ITAM_EMAIL_FROM` on the Convex deployment to send. Without them, the assignment still requests an in-app acknowledgment and does not record a sent message. See [DECISIONS.md](DECISIONS.md).

## Staging

Use a separate Convex deployment, a separate Worker, and a separate Entra redirect URI. Do not share `BETTER_AUTH_SECRET` or the Entra client secret between staging and production. The client secret lives in that deployment's Entra settings after migration, not only in env vars.

Open choices and the inferred schema are in [DECISIONS.md](DECISIONS.md).
