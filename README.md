# Nidus

Multi-tenant IT asset and inventory management for tagged devices and quantity-based stock. Built by IT, for IT.

Each company lives on its own subdomain (e.g. `acme.nidus.sh`) with isolated assets, stock, people, branding, and Microsoft Entra ID SSO. Web, mobile (iOS, iPadOS, Android), and desktop (macOS, Windows, Linux) all share a single Convex backend.

- **Web**: TanStack Start on Cloudflare Workers (`apps/web`)
- **Mobile**: Expo with `@expo/ui` native SwiftUI and Jetpack Compose controls (`apps/mobile`)
- **Desktop**: Electron wrapper with macOS on-device invoice reading and auto-updates (`apps/desktop`)
- **Backend**: Convex with Better Auth, Entra ID SSO, RBAC, and Cloudflare R2 file storage (`packages/convex`)

## Key Capabilities

- **Assets & Inventory**: Tagged devices, quantity-based stock, custody history, QR/barcode scanning, offline counts, and Dymo LabelWriter QR printing.
- **Discovery & Integrations**: Microsoft Intune, Datto RMM, Jamf, Kandji, Google Workspace, Freshdesk tickets, Entra directory sync, and SCIM v2.
- **Operations & Finance**: Depreciation, cost center budgets, CSV/XLSX exports, scheduled & month-end reports, staff receipts, maintenance, loaners, licenses, contracts, lifecycle checklists, projects, and GPS mileage/time tracking.
- **Security**: Deny-by-default RBAC mapped from Entra security groups, per-company sealed integration secrets, full audit log, and platform operator console with TOTP/passkeys.

## Repository Layout

```text
apps/web            TanStack Start web app & Cloudflare Worker (nidus-web)
apps/mobile         Phone and tablet app (Expo: iOS, iPadOS, Android)
apps/desktop        Desktop app (Electron: macOS, Windows, Linux)
packages/convex     Convex schema, functions, HTTP actions, and Better Auth
packages/shared     Roles, permissions, validation, and shared domain logic
```

## Prerequisites

- **Node.js** 22 or newer
- **pnpm** 10.33.4 (`corepack enable && corepack prepare pnpm@10.33.4 --activate`)
- A **Convex** account (or a local anonymous Convex backend for development)
- Optional: A **Cloudflare** account (Workers + R2) for web deployment and a **Microsoft Entra ID** app registration for SSO

## Quick Start

```bash
pnpm install
cp apps/web/.env.example apps/web/.env
```

### 1. Start Convex

From `packages/convex`:

```bash
pnpm exec convex dev
```

This writes `CONVEX_DEPLOYMENT`, `CONVEX_URL`, and `CONVEX_SITE_URL` into `packages/convex/.env.local`. Copy the URLs into `apps/web/.env`.

To run locally without a Convex cloud account, start a local anonymous backend (`http://127.0.0.1:3210`, HTTP actions on `3211`):

```bash
cd packages/convex
CONVEX_AGENT_MODE=anonymous npx convex dev --once
```

### 2. Local Preview Without Entra ID

When `SITE_URL` is `localhost` or `127.0.0.1`, you can enable the local admin bypass on your dev Convex deployment:

```bash
cd packages/convex
pnpm exec convex env set ITAM_LOCAL_DEV_BYPASS true
pnpm exec convex env set SITE_URL http://127.0.0.1:43123
pnpm exec convex env set BETTER_AUTH_SECRET "$(openssl rand -base64 32)"
```

Restart `convex dev`. `/sign-in` will show **Continue as local admin** (`local-admin@nidus.localhost` / `local-admin-dev-only`). Never set `ITAM_LOCAL_DEV_BYPASS` on a deployed environment.

To populate demo data after signing in once:

```bash
cd packages/convex
pnpm exec convex run devSeed:run
pnpm exec convex run devSeedInvoices:run
```

### 3. Start the Web App

```bash
pnpm dev:web
```

The web app runs at [http://127.0.0.1:43123](http://127.0.0.1:43123). Set `ITAM_APEX_DOMAIN=nidus.localhost` and `VITE_APEX_DOMAIN=nidus.localhost` for local company subdomains (`http://acme.nidus.localhost:43123`), or append `?previewHost=acme.nidus.sh` on loopback.

## Environment Variables

### Web (`apps/web/.env` & Cloudflare Worker)

| Variable | Where | Purpose |
| --- | --- | --- |
| `VITE_CONVEX_URL` | Build-time (`apps/web/.env`) | Convex client URL (`https://….convex.cloud` or `http://127.0.0.1:3210`) |
| `VITE_CONVEX_SITE_URL` | Build-time (`apps/web/.env`) | Convex HTTP actions URL (`https://….convex.site` or `http://127.0.0.1:3211`) |
| `VITE_SITE_URL` | Build-time & Worker var | Public origin of the web app (locally `http://127.0.0.1:43123`) |
| `VITE_APEX_DOMAIN` | Build-time & Worker var | Apex domain for company subdomains (e.g. `nidus.sh` or `nidus.localhost`) |
| `VITE_POSTHOG_KEY` | Build-time (optional) | PostHog project key; unset disables analytics |
| `VITE_POSTHOG_HOST` | Build-time (optional) | PostHog host (defaults to `https://us.i.posthog.com`) |
| `CONTACT_TO_EMAIL` | Worker secret | Verified Cloudflare Email Routing recipient for `/api/contact` |
| `APPLE_TEAM_ID` | Worker secret (optional) | 10-character Apple Developer Team ID for `/.well-known/apple-app-site-association` |
| `ANDROID_APP_LINK_SHA256` | Worker env (optional) | Comma-separated SHA-256 signing fingerprints for `/.well-known/assetlinks.json` |
| `ITAM_FILES_SECRET` / `ITAM_FILES_ENCRYPTION_KEY` | Worker secrets | Signing and encryption keys for R2 file storage (`/files/*`) |

Vite inlines `VITE_*` variables at build time, so production builds must be compiled with the real production URLs.

### Convex Deployment (`packages/convex`)

Set via `pnpm exec convex env set <KEY> <VALUE>` (add `--prod` for production):

| Variable | Purpose |
| --- | --- |
| `SITE_URL` | Public web origin without a trailing slash (e.g. `https://nidus.sh`) |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32`. Rotating signs everyone out |
| `ITAM_SECRETS_KEY` | Encryption key for sealing per-company integration, AI, TOTP, and webhook secrets |
| `ITAM_PROD_CONVEX_DEPLOYMENT` | Production Convex deployment slug (set on prod only; enables live Stripe keys and App Store Production) |
| `ITAM_APEX_DOMAIN` | Apex domain for `{slug}.{apex}` links and host matching |
| `ITAM_PLATFORM_ADMIN_EMAIL` | Email allowed to bootstrap the first platform operator (only while none exists) |
| `ITAM_SIGNUP_ENABLED` | Optional (`true`) to allow self-service company signup |
| `ITAM_EMAIL_API_KEY`, `ITAM_EMAIL_FROM` | Optional Resend API key and sender address for outbound emails |
| `ITAM_BOOTSTRAP_ADMIN_GROUP_ID` | Optional Entra group object ID seeded as Admin on first setup |
| `MICROSOFT_TENANT_ID`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | Optional bootstrap Entra credentials for first sign-in (replaced once saved in `/admin/entra`) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Optional Stripe billing credentials (`sk_live_…` is allowed only on prod) |
| `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY`, `APNS_BUNDLE_ID` | Optional Apple Push Notification credentials for iOS push alerts |
| `FCM_SERVICE_ACCOUNT_JSON` | Optional Firebase Cloud Messaging credentials for Android push alerts |

### Mobile & Desktop Builds

- **Mobile (`apps/mobile`)**: Built with Expo / EAS (`apps/mobile/eas.json`). Provide `APPLE_TEAM_ID`, `EAS_PROJECT_ID`, `EXPO_PUBLIC_PROD_CONVEX_DEPLOYMENT`, and `EXPO_PUBLIC_DEV_CONVEX_DEPLOYMENT` via your shell or local `.env`. Pass `NIDUS_DEV_BACKENDS=1` to include the dev backend picker in dev builds.
- **Desktop (`apps/desktop`)**: Standalone npm package outside the pnpm workspace (`cd apps/desktop && npm test`). Local signed macOS builds (`npm run dist:mac`) require `APPLE_TEAM_ID` and `APPLE_KEYCHAIN_PROFILE` in your environment.

### GitHub Actions CI/CD

Workflows live in `.github/workflows/`:

- `deploy.yml`: Runs lint, audit, typecheck, and tests on `main`, deploys Convex prod (`secrets.CONVEX_DEPLOY_KEY`), and deploys the Cloudflare Worker `nidus-web` using `vars.PROD_CONVEX_DEPLOYMENT`.
- `preview.yml`: Deploys same-repo PRs to Convex dev (`secrets.CONVEX_DEV_DEPLOY_KEY`) and uploads a preview-only Worker version using `vars.DEV_CONVEX_DEPLOYMENT` (fork PRs are skipped).
- `desktop.yml`: Tests and builds macOS, Windows, and Linux Electron installers.

## Entra App Registration

Create a single-tenant app registration in your Microsoft Entra ID directory and add **Web** redirect URIs:

- `https://<apex>/api/auth/callback/microsoft`
- `https://<company-slug>.<apex>/api/auth/callback/microsoft`

Configure delegated Microsoft Graph permissions (`openid`, `profile`, `email`, `offline_access`, `User.Read`, `GroupMember.Read.All`) with admin consent, and emit the `groups` optional claim as **Group ID**. Map group object IDs to roles under `/admin/groups`.

## Checks

```bash
pnpm typecheck
pnpm test
pnpm lint
pnpm audit --prod --audit-level high
pnpm build:web
```

## License

Nidus is licensed under the **Business Source License 1.1 (`BUSL-1.1`)** — see [LICENSE](LICENSE) for full terms.

- You may copy, modify, create derivative works, redistribute, and make **non-production** use of the code.
- Any **production or commercial use** requires a separate commercial license (contact `hello@nidus.sh`).
- On **2030-12-04**, the license converts to the **Apache License, Version 2.0**.
