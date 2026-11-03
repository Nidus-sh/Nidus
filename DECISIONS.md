# Decisions

The source PDF is v1.1 dated 22 October 2026. It confirms the stack, Entra-only organization sign-in, deny-by-default authorization, optional serials, approval before an official asset exists, and the milestone split. Sections 3–9 and 11–12 are not in the file (it jumps from §2 to §10). §14 lists items that are still open. Where the spec is proposed or missing, this milestone implements the approach below.

## Product name and domain

The product name is **Nidus**. The apex domain is **nidus.sh**. A company is `{slug}.nidus.sh` (for example `acme.nidus.sh`). “IT asset management” stays a description of what the product does. Tenant white-label fields (`brandName`, colors, logo) are unchanged and still override the default mark on that company’s host.

The marketing site is the apex: `https://nidus.sh`, and also `www.nidus.sh` and `app.nidus.sh`. The operator console stays at **`https://nidus.sh/platform`**. Moving the only entry to `admin.nidus.sh` would split the operator session from the marketing origin without a boundary the path does not already have. `admin.nidus.sh` and `platform.nidus.sh` remain aliases: those hosts resolve as the operator console and `/` redirects to `/platform`. Those slugs are reserved so a customer cannot claim them.

The default apex, when platform settings and env are empty, is `nidus.sh`. `ITAM_APEX_DOMAIN` on Convex and `VITE_APEX_DOMAIN` on the web app override it and must be the same string. A saved signup apex wins over the env var. Local company hosts set both to `nidus.localhost`, which browsers resolve to loopback, including the port from `SITE_URL`. `localhost`, `127.0.0.1`, and `::1` are the marketing apex regardless of the configured domain. On loopback, `?previewHost=acme.nidus.sh` still demos a company host.

`tenants.provision` rejects `RESERVED_COMPANY_SLUGS`. That list includes `www`, `app`, `admin`, `api`, `platform`, `auth`, `mail`, `status`, `docs`, and the other infrastructure and route names in `packages/shared/src/company.ts` (`account`, `billing`, `cdn`, `console`, `nidus`, `oauth`, `sso`, `staging`, `support`, and so on). `www` and `app` render the marketing site. `admin` and `platform` render the console. Every other reserved label is ignored and is not a company.

Package names (`@itam/*`), Convex table names, the `itam_` cookie and `x-itam-company` header, `ITAM_*` env vars, the Worker name `itam-web`, the health service id `itam`, and the Expo scheme `itam://` stay. Renaming them would churn generated clients, sessions, and the paused field app. They are not shown to users. Everything user-visible on web and Convex is Nidus on `nidus.sh`: titles, mail, TOTP issuer, passkey and Better Auth app name, and the nest mark. The local company apex is `nidus.localhost` (`local-admin@nidus.localhost`). Focus is web and PWA first; Expo comes after that is all set (see `AGENTS.md`). The mobile display name is Nidus Field, but its icons, slug, bundle ids, and scheme are unchanged for now, because changing them breaks the installed field app and its deep links.

### Auth cookies and Entra redirect URIs

Better Auth `baseURL` is dynamic. Allowed hosts are the apex, one label under it, loopback, and `*.localhost`. The protocol follows `x-forwarded-proto` (the Worker sets that from the browser URL). The fallback, when the host is not allowed, is `SITE_URL`. Production `SITE_URL` is `https://nidus.sh` with no trailing slash.

Trusted origins are the site, the Expo schemes, the operator hosts (`nidus.sh`, `www`, `app`, `platform`, `admin`), and `https://*.nidus.sh`. Company hosts are trusted so sign-in can return to `https://{slug}.nidus.sh/dashboard`. Operator passkeys still reject a company host. The relying party id stays the apex.

When `SITE_URL` is not loopback, Better Auth sets `Domain=nidus.sh` on its cookies (`crossSubDomainCookies`). A session started on the apex is then sent to the company host. Loopback and `*.localhost` stay host-only, because browsers will not store a parent Domain on those names. The `itam_company` cookie uses the same Domain only when the request host is the apex or a subdomain of it.

Microsoft Entra does not accept a wildcard hostname. Each company app registration (platform **Web**) must include every URI that can start sign-in:

- `https://nidus.sh/api/auth/callback/microsoft`
- `https://www.nidus.sh/api/auth/callback/microsoft` and `https://app.nidus.sh/api/auth/callback/microsoft` if sign-in starts on those hosts
- `https://{slug}.nidus.sh/api/auth/callback/microsoft`

`{SITE_URL}/api/auth/callback/microsoft` is the same as the apex URI when `SITE_URL` is `https://nidus.sh`. It is also the Expo callback. The admin screen lists the exact set for the saved apex and that slug. Local preview keeps `http://127.0.0.1:43123/api/auth/callback/microsoft` while `SITE_URL` is loopback.

### Cloudflare DNS the owner must apply

Do not deploy until this is done. The `nidus.sh` zone must be on the same Cloudflare account as the Worker.

1. Add the zone `nidus.sh` to Cloudflare and use the nameservers Cloudflare assigns at the registrar.
2. Proxied (orange-cloud) DNS for the apex. The custom domain in `apps/web/wrangler.jsonc` can create the apex record on deploy. A record must exist and be proxied before traffic is cut over.
3. Proxied wildcard DNS: name `*`, target the same Worker or a dummy proxied A/AAAA (`192.0.2.1` is enough when the route is attached). `*.nidus.sh/*` does **not** create this record. Without it, `acme.nidus.sh` does not reach the Worker. One label only; `www.acme.nidus.sh` is ignored by the app.
4. SSL/TLS mode Full (strict). The custom domain and the wildcard route both need the zone on this account.
5. Convex: `SITE_URL=https://nidus.sh`, `ITAM_APEX_DOMAIN=nidus.sh` (or leave it unset and do not save a different apex).
6. Production web build: `VITE_SITE_URL=https://nidus.sh` and `VITE_APEX_DOMAIN=nidus.sh`. Vite inlines `VITE_*`. Wrangler `vars` repeat them for runtime reads and do not replace a bundle built with other values.
7. On each company’s Entra app registration, add the Web redirect URIs listed above. Grant admin consent for the existing Graph scopes.

`wrangler.jsonc` declares the custom domain `nidus.sh` and the route `*.nidus.sh/*` with `zone_name` `nidus.sh`. This change does not deploy.

## Schema (inferred from missing §11)

Convex document IDs are the permanent identity. Asset tags are a separate unique business key, enforced later by the create mutation plus `assets.by_asset_tag` (indexes are not uniqueness constraints). Serial numbers are not a column on `assets`.

Suggested tables were all created. These extra tables were added:

| Table | Why |
| --- | --- |
| `userGroupMemberships` | Last resolved Entra group object IDs, so a mapping change can recompute grants without another Graph call |
| `userRoleGrants` | The calculated role set. Source is `entra_group`, `local_dev` for the localhost preview admin, or `signup_bootstrap` for the first signer of a new company |
| `assetSourceRecords` | Intune/Datto payload and stable external id, kept off the Nidus-owned asset |
| `reliabilityReviews` | The five-in-90 review from §1, plus an optional recurring-incident count |
| `attachments` | Asset and count-line photos and documents. Bytes are in Convex `_storage` |
| `companyCredentials` | Company-scoped email/password hash for non-SSO sign-in, one row per company user. See Entra SSO add-on and company password sign-in |

Field choices:

- **Serials.** `assetSerials.serialRaw` keeps the entered text. `serialNormalized` is trim, uppercase, and strip whitespace and hyphens (`normalizeSerial`). A device may have more than one serial; `isPrimary` marks the match key. Source is `itam`, `intune`, `datto`, or `import`.
- **Money.** `purchaseCostMinor` is an integer in minor units plus `purchaseCurrency`. No floats.
- **Custom fields.** `categoryFields` describes type, requiredness, allowed values, default, and validation. Values on an asset are `{ key, valueJson }` so the Convex schema stays static.
- **External payloads.** Only `assetSourceRecords.payloadJson` and `discoveryCandidates.payloadJson`. `assetSourceRecords.assetId` stays empty until a person links or creates the asset.
- **Discovery.** Status `pending | approved | ignored | conflict`. A decision is `approve_create | approve_link | ignore | reject` and is a separate `discoveryApprovals` row written in the same mutation as the asset or link. Sync never writes that row.
- **Absence.** `absentSince` on source records and candidates, and `assets.sourceAbsentSince` when every linked source is missing. Missing devices are flagged. Status and archive are left alone.
- **Custody.** `custodyAssignments` keeps history (`active | returned | cancelled`) and `suggestedFromIntune`. `assets.assigneeId` is updated in the same mutation as the assignment, the pending acknowledgment, and the audit row. `suggestedFromIntune` is true only when IT confirms the person matched from a linked Intune primary user. A manual assignment stores false. See Custody handoff below.
- **Acknowledgments.** Status `pending | signed | declined | expired`. `typed_name_v1` stores the typed name and timestamp. `drawn_stroke_v1` stores that plus normalized stroke points. The legal text is a version string (`assignment-ack-v1`), not a copy of the policy. `acknowledgments.respond` is required, and the signer must be the assignee. `emailDelivery` records the email workflow. `emailMessageId` is set only after a provider accepts the message.
- **People.** Created only when directory sync succeeds (sign-in), or by the localhost preview bypass, never from a device record. `lifecycle` is `active | offboarding | offboarded`. Email and UPN are stored and are not authorization keys. The Better Auth user id is the session subject. The Entra object id (`oid`) is stored separately because Better Auth 1.6.33 still uses the pairwise `sub` as the account id.
- **Tickets.** `tickets` plus `ticketAssetLinks`. Origin `webhook_new | manual` matches “new tickets only” plus a manual link. Link source `asset_tag | manual | sidebar`. Subject, status, requester, URL, and `rawJson` are the Freshdesk record. Classification, the link, and the replacement review are Nidus-owned. A qualifying ticket is one whose classification is not `duplicate` or `not_asset`. Unclassified tickets count, so the review can open before a person classifies them. Free-text tag matching accepts a canonical asset tag only when the token contains a digit or a separator (`-`, `.`, `_`, `/`). An explicit Freshdesk custom field is trusted once it canonicalizes. Unmatched tags are stored on the ticket and do not create an asset.
- **Reliability.** Confirmed rule is five qualifying tickets in a rolling 90 days (`qualifyingTicketCount` on `reliabilityReviews`). That opens one review per asset. Dismiss and recommend-replacement record a decision and leave asset status and archive untouched. A later ticket does not reopen a decided review. **Provisional recurring-issue heuristic** (the §14 three-in-90 subtype, not a confirmed trigger): three or more qualifying tickets in that same window that share one of `hardware`, `software`, or `access` set `recurringIncidentCount` to that count. Unclassified tickets do not form a subtype. The signal is shown on Support when the asset is still under five qualifying tickets. It does not open, dismiss, or replace a review, and it does not retire or archive the asset.
- **Notifications.** Channels `in_app | email | teams | push`, severity `info | urgent`, optional `digestKey`. No sender in this milestone.
- **Integrations.** `integrationConfigs` holds provider settings per company. `integrationSyncRuns` records start, finish, status, and stats. Providers include `entra`, `intune`, `datto`, `freshdesk`, `teams`, and `email`. Entra, Intune, Datto, and Freshdesk store secrets in `secretValue` so an admin can rotate them without a redeploy. Queries that serve the admin UI return only a configured flag and the last 4 characters. Intune may instead reuse the company’s Entra app (`credentialSource: "entra"`) and then keeps no second secret. Datto’s `secretValue` is a JSON object of API key, API secret, and password. Freshdesk’s `secretValue` is a JSON object of API key and webhook secret. `settingsJson` holds the domain, optional asset-tag field, and `ingestSince`. `INTUNE_*` env vars bootstrap only the company whose directory matches `INTUNE_DIRECTORY_ID` (or `MICROSOFT_TENANT_ID` when the Intune directory is unset). `DATTO_*` env vars bootstrap only the company named by `DATTO_COMPANY_SLUG`. `FRESHDESK_*` env vars bootstrap only the company named by `FRESHDESK_COMPANY_SLUG`. A saved row wins and does not fall back to env. The first time Freshdesk is enabled, `ingestSince` is that moment. Sync and the new-ticket webhook insert tickets created at or after that watermark and skip ids already stored. They do not patch subject, status, or classification on a stored ticket. A person can still link an older ticket by id (manual or Freshdesk sidebar). With only env credentials and no saved watermark, live sync looks back two hours so a cron overlap can import new tickets without a historical backfill.
- **Audit.** `auditEvents` stores action, actor, entity table, entity id, and JSON before/after. Group mapping changes and grant replacement write a row in the same mutation.
- **Locations.** `parentId` plus a materialized `path` string an editor must maintain. Kind is `office | room | shelf | bin | other`.
- **Location scope.** `userRoleGrants.locationScope` is `all | assigned_locations`. It is stored and not enforced. §14 still has organization-specific location scopes open.
- **Stock.** `stockItems` (SKU), `stockBalances` (per location), `stockMovements` (`receipt | issue | return | transfer | adjustment | count`) with an optional idempotency key scoped to the company. `stock.move` writes the movement, the balance, and the audit row in one mutation. Receipt and return add quantity at the destination. Issue stores a negative quantity at the source. Transfer stores the positive amount moved and updates both locations. Adjustment stores the signed delta. A negative result is rejected and leaves no movement. A physical count does not call `stock.move`. See Operations below.
- **Lists.** Queries take at most 50 rows (`LIST_CAP`) and return `capped`. No pagination cursor yet.

`system.health` returns `{ ok: true, service: "itam" }`. `system.localDevBypass` is also unauthenticated and returns only `{ enabled }` so the sign-in page can show the localhost preview control. Neither query returns tenant, asset, or directory data.

## Roles and permissions (proposed)

§14 says organization-specific roles are not agreed. The seeded set is the one named for this milestone:

| Role | Permissions |
| --- | --- |
| Admin | Every permission, including `admin.access` |
| Manager | Every permission except `admin.access` |
| Tech | `assets.read`, `assets.write`, `assets.assign`, `inventory.read`, `discovery.read`, `people.read`, `support.read`, `support.write`, `notifications.read` |
| Inventory | `assets.read`, `inventory.read`, `inventory.write`, `notifications.read` |
| Viewer | Read across assets, inventory, people, support, reports, and notifications |

`seedSystemRoles` inserts missing roles and permission rows only. Later edits in the database are kept. The first call may be unauthenticated **only while `roles` is empty**. It inserts this fixed matrix and, if set, `ITAM_BOOTSTRAP_ADMIN_GROUP_ID`. It does not accept a caller-supplied group. After that, `admin.access` is required.

Deny by default: no grant means `getMyAccess` is `denied` and every other function throws. Archived users get no grants. `getMyAccess` is the one authenticated function that does not require a permission, so a blocked user can see why.

Group ids on mapping writes must be GUIDs. The tenant id is the organization tenant from saved Entra settings when that row has a valid tenant GUID, otherwise `MICROSOFT_TENANT_ID`. It is never a client argument. Changing or removing a mapping recomputes grants for users who already have that group, inside the same mutation, and writes an audit row.

## Directory sync

On app load, and every 15 minutes after that (`MEMBERSHIP_REFRESH_MS`), the client calls `entra.refreshMyAccess`. Fifteen minutes is the proposed interval from the open session-refresh item in §14.

Group resolution:

1. Read `groups` on the Microsoft access token when it is present and the token does not flag overage (`_claim_names.groups` or `hasgroups`).
2. Otherwise `POST https://graph.microsoft.com/v1.0/me/getMemberObjects` with `{ securityEnabledOnly: true }`.
3. Object id comes from the token `oid`, otherwise Graph `GET /me?$select=id,displayName,userPrincipalName,mail`.

The JWT is decoded and not signature-checked again. Better Auth already exchanged the authorization code. `tid` must match the configured tenant. `iss` must be `https://login.microsoftonline.com/{tid}/v2.0`, the same issuer without `/v2.0`, or `https://sts.windows.net/{tid}/`. A tenant or issuer mismatch revokes Entra grants. A Graph or token failure does **not** revoke existing grants (availability). More than 500 groups throws before any write, so existing grants stay as they were.

Tokens are not returned to the client.

## Authentication packages

Pinned because `@convex-dev/better-auth@0.12.5` accepts `better-auth` `>=1.6.11 <1.7.0`:

- `better-auth` 1.6.33
- `@better-auth/expo` 1.6.33
- `@convex-dev/better-auth` 0.12.5

Better Auth 1.7.12 is current and changes the Microsoft account id from pairwise `sub` to stable `oid`. This repo stays on 1.6.33 so the Convex component keeps working. Nidus stores `oid` itself and never authorizes by email or `sub`.

The supported integration is the published component: `app.use(betterAuth)` from `@convex-dev/better-auth/convex.config`, `getAuthConfigProvider()` in `auth.config.ts`, and `authComponent.registerRoutes`. The Better Auth instance is created inside Convex (`createAuth`). TanStack Start proxies `/api/auth/$` with `convexBetterAuthReactStart`. The web client is same-origin (no `crossDomain` plugin), so the session cookie is first-party on the Worker and not a third-party cookie on `convex.site`.

`registerRoutes` calls `createAuth({})` synchronously while the module is analyzed, before a request exists. `@convex-dev/better-auth` 0.12 does not await `createAuth`, so the Microsoft provider is an async factory that Better Auth resolves when it builds the request context. That static call may use placeholders so a fresh `convex dev` can push. A real request still requires `SITE_URL` and `BETTER_AUTH_SECRET` on the deployment.

Email and password on Better Auth stay disabled unless `ITAM_LOCAL_DEV_BYPASS` is `true` and `SITE_URL` has hostname `localhost` or `127.0.0.1`, or `ITAM_PLATFORM_ADMIN_EMAIL` is set for the platform operator. Company email/password sign-in does not use those routes either: it is a separate Better Auth plugin endpoint (`POST /api/auth/company/sign-in`) backed by company-scoped credentials. See Entra SSO add-on and company password sign-in. That local gate shows **Continue as local admin** on `/sign-in` and creates a Better Auth session for `local-admin@nidus.localhost` only. `refreshMyAccess` then writes the Nidus user and an Admin grant with source `local_dev`, and does not call Microsoft Graph or read an Entra token. Other emails are rejected on the email routes. Microsoft sign-in stays available. Any other host, or the flag unset, keeps email/password disabled. The preview password is not a production secret. `BETTER_AUTH_SECRET` stays env-only. Better Auth still constructs the Microsoft provider during email sign-in, so a missing Entra row uses the static placeholder client while this gate is open. It does not fall back to env credentials. More generally, when Entra is not configured at all (no saved settings and no bootstrap env vars), or the request's company has no SSO add-on (`ssoAddonEnabled` in `packages/convex/convex/lib/sso.ts`), `loadMicrosoftProviderOptions` resolves that same inert placeholder instead of throwing, on every request and regardless of the local gate — otherwise Better Auth's per-request provider resolution would return HTTP 500 for every auth route (email/password, operator, company password, TOTP, passkeys). A saved-but-invalid Entra row still fails closed. Microsoft sign-in itself also fails closed: the auth `before` hook rejects Microsoft sign-in/callback attempts whenever the resolved provider is the placeholder, so placeholder credentials are never sent to Microsoft and never create a session. When Entra is configured and the add-on is on, the real saved/env settings are used unchanged. Company owner recovery does not turn this flag on. It is a separate exchange, described under Owner recovery.

The Microsoft provider options in 1.6.33 are `clientId`, `clientSecret`, `tenantId`, `authority`, `prompt`, `scope` (string array), and `mapProfileToUser`. PKCE is not a separate flag: `createAuthorizationURL` always sends `code_verifier`. Scopes requested: `openid`, `profile`, `email`, `offline_access`, `User.Read`, `GroupMember.Read.All`. `prompt` is `select_account`. The provider is built with `disableDefaultScope` so the saved scope list is the request, not that list plus Better Auth's defaults.

## Entra app settings

Admins with `admin.access` read and update the Entra app at `/admin/entra` (`entraConfig.getSettings` / `entraConfig.updateSettings`). The screen stores the organization tenant GUID, application client id, authority (`https://login.microsoftonline.com` only), and the scopes already requested at sign-in (`openid`, `profile`, `email`, `offline_access`, `User.Read`, `GroupMember.Read.All`). The client secret is write-only: an empty value leaves the saved secret in place, and the query returns `clientSecretConfigured` plus the last 4 characters, never the secret.

`createAuth` uses a saved entra row when `tenantId`, `clientId`, and `secretValue` are valid. That row wins over `MICROSOFT_TENANT_ID`, `MICROSOFT_CLIENT_ID`, and `MICROSOFT_CLIENT_SECRET`. Those three env vars are only the bootstrap path when no entra row exists, so the first admin can sign in and open the screen. After a save, new sign-ins do not need them. `BETTER_AUTH_SECRET` is not editable here. `SITE_URL` stays an env var. It is the Better Auth fallback origin. On nidus.sh the redirect URI is the browser host when that host is allowed, which is why each Entra app lists the apex and the company host. See Product name and domain.

An invalid saved row does not fall back to env credentials. Sign-in fails closed until an admin corrects it. Token refresh reads the effective organization tenant (saved tenant when the row has a valid GUID, otherwise the bootstrap env tenant) and still rejects a `tid` or issuer from any other tenant. Changing the tenant therefore drops the previous tenant on the next refresh. Group object-id mappings are unchanged by this screen and stay stamped with the tenant that was effective when they were saved.

Every save writes `admin.entra_settings_updated`. `beforeJson` and `afterJson` store `clientSecret: "set" | "cleared"` and `clientSecretLast4` only. The audit helper refuses to write a snapshot that still contains the full secret. `readRuntime` is internal and is the only function that returns the secret, so `createAuth` can build the provider. The public mutation takes a new secret as an argument and returns only the last 4 characters and whether it changed.

`ConvexBetterAuthProvider`'s published `AuthClient` type collapses `useSession().data` to `never` for this plugin tuple. Web and mobile pass the real client through a cast at that boundary only.

`expectAuth` is left off on `ConvexQueryClient`. Samples that set it block every query until a token exists, which would hide `system.health` on the signed-out screen.

### Protected-route reload and return path

On a full page load, `getMyAccess` can resolve as `signed_out` before the Better Auth session attaches to the Convex client. The access gate (`apps/web/src/components/access-gate.tsx`, via `accessGateDecision` in `apps/web/src/lib/access-gate-state.ts`) therefore shows its loading state while `useConvexAuth()` is loading, while access is still undefined, or while the query still says `signed_out` but the client is already authenticated. Only a settled unauthenticated `signed_out` redirects to sign-in. The `_app` route guard applies the same return-path capture when its server token check fails.

A genuinely signed-out user is sent to `/sign-in?redirect=<path>` carrying the current protected path. `sanitizeReturnPath` (`packages/shared/src/return-path.ts`, shared so the Entra callback builder in `packages/shared/src/apex.ts` uses the same rule) keeps only a root-relative same-origin path: absolute URLs, protocol-relative `//` (and `///`), backslash variants, an encoded slash or backslash right after the leading slash (`%2f`, `%5c`), whitespace or control characters, over-long values, and the `/sign-in` path itself all fall back to `/dashboard`. After sign-in the user lands on that path, default `/dashboard`: the already-authenticated `/sign-in` guard redirects there, the local preview bypass and owner-recovery flows assign it directly, and Microsoft sign-in passes it to `signInCallbackUrl`, which appends the sanitized path to the correct company origin so the Entra callback still returns to that company's host. Tenant isolation and operator console auth (`/platform/sign-in`, its TOTP and passkey flows, and `/platform` redirects) are unchanged; operator sign-in does not consume the company return path.

## Expo and one redirect URI

Better Auth's Expo guide sets `baseURL` to the Expo dev server. That would require a second Entra redirect URI and a second Better Auth origin. Here `SITE_URL` is the only Better Auth `baseURL`. The Expo client's `baseURL` is that same web origin (`EXPO_PUBLIC_AUTH_BASE_URL`). OAuth finishes at the browser host’s `/api/auth/callback/microsoft` when that host is the apex or one label under it, and otherwise at `{SITE_URL}/api/auth/callback/microsoft`. The Expo plugin still returns through `itam://`. Trusted origins are the site, `https://*.nidus.sh` (or the configured apex), `itam://`, `itam://*`, and `exp://` when the site is local or `ITAM_TRUST_EXPO_DEV=true`. The session cookie domain is the public apex. See Product name and domain.

Session storage is `expo-secure-store` with prefix `itam`. The field app scans the barcode types listed under [Labels and scanning](#labels-and-scanning), looks the code up in the signed-in company, keeps count lines in on-device storage until sync, and keeps a photo gallery on each asset (see [Photos](#photos)). Push registration is skipped until `EXPO_PUBLIC_EAS_PROJECT_ID` is set. Sending a push still requires `EXPO_ACCESS_TOKEN` on Convex.

## Cloudflare Workers

`apps/web/wrangler.jsonc`: compatibility date `2026-10-23`, `nodejs_compat`, observability logs, and traces. `wrangler@4.152.0` pins `workerd@1.20261019.1`, and that binary rejects `2026-10-23`. The workspace overrides `workerd` to `1.20261023.1`, which accepts today's date. Worker entry is `@tanstack/react-start/server-entry`. Auth URLs are read from `import.meta.env.VITE_*` because module-scope Worker bindings are not reliable for these Vite-inlined values. Better Auth stays on Convex so its Node-oriented code is not executed inside `workerd`. The Worker only proxies `/api/auth`. `wrangler.jsonc` also attaches the custom domain `nidus.sh` and the route `*.nidus.sh/*`. The zone and the proxied wildcard DNS record are described under Product name and domain. The Worker name stays `itam-web`.

## Tenancy

One Convex deployment hosts many customer companies. `tenants` is the company. Every customer row carries `tenantId`, and every query and mutation loads the company from the signed-in user. Clients do not pass a tenant id. A document id from another company returns the same not-found error as a missing row.

Microsoft's directory GUID stays on `tenants.entraDirectoryId` and on `entraTenantId` for users and group mappings. The Entra admin API argument is still named `tenantId` and still means that directory GUID.

Signup is `tenants.provision`. It is public while `ITAM_SIGNUP_ENABLED=true`, and also while no customer company exists yet. The localhost preview company (`slug` `local-preview`) does not count. Without the Entra SSO add-on, provision requires the primary contact name and email plus an owner password, and creates the bootstrap owner (a `users` row, a `companyCredentials` row, an Admin grant with source `signup_bootstrap`, and `tenants.ownerUserId`). With the add-on, provision instead writes the company and its Entra `integrationConfigs` row, creates no password user, and does not return the client secret; the first successful directory sync for that directory, when the company still has zero users and zero group mappings, receives an admin grant with source `signup_bootstrap`. Later Entra group replacement does not delete that grant. Map groups and archive the bootstrap user when you want group-only admin. See Entra SSO add-on and company password sign-in.

`MICROSOFT_TENANT_ID` still bootstraps one directory company and, with `ITAM_BOOTSTRAP_ADMIN_GROUP_ID`, one admin group mapping. After that company exists, a directory sync for any other GUID is rejected unless that GUID already belongs to a company created by signup. Changing the saved directory id does not open a second company for the old env GUID.

A person belongs to one company. There is no organization switcher.

White-label fields live on `tenants`: `name`, `brandName`, `primaryColor`, `accentColor`, and optional `logoStorageId`. Defaults are `#143531` and `#1f8a7b`. `tenants.previewBySlug` returns branding for an active customer company so the sign-in screen can theme itself. `local-preview` is not public. Admins edit branding at `/admin/branding`. The same web and mobile binaries serve every company.

Sign-in selects the company with the `x-itam-company` header or the `itam_company` cookie. The Microsoft OAuth `state` is stored in `signInStates` so the callback, including the Expo proxy, loads that company's app registration. More than one Entra row and no slug fails closed. Company email/password sign-in uses the same company selection (host, header, or cookie, never the request body) on `POST /api/auth/company/sign-in`.

The localhost preview admin remains `ITAM_LOCAL_DEV_BYPASS=true` and a localhost `SITE_URL`. That user is attached to `local-preview` and is not a customer tenant.

## Product tenets inside each company

- Intune and Datto suggest a match. Hourly sync writes `discoveryCandidates` and `assetSourceRecords` only. `discovery.decide` creates or links an official asset when a person with `discovery.approve` confirms. A stored Intune user principal name is not an assignment. `custody.intuneSuggestion` reads it. `custody.assign` writes `suggestedFromIntune: true` only when `acceptIntuneSuggestion` is true and the assignee is that matched directory person. Any other confirm attempt is rejected and writes nothing.
- Source absence is a flag. Sync sets `absentSince` and `assets.sourceAbsentSince`. It does not retire, archive, or delete the asset. Serial matching is one active asset in the same company, after `normalizeSerial`. Two matches, a missing serial, or a field disagreement stays a queue item. Intune wins the precedence flag when Intune and Datto disagree; neither value is written onto the asset until approval. Approving a new asset is rejected when that serial already exists, including on an archived asset. Catalog create can still store a repeated serial because the tag is the identity. The same source device cannot be approved twice.
- Roles are deny-by-default. Email and display name never authorize. Group object ids map to the shared role matrix, and grants are stored per company. `acknowledgments.respond` lets a person sign only their own pending acknowledgment.
- Archive is soft. Stock `move` writes `stockMovements`, `stockBalances`, and `auditEvents` in one mutation. Issue quantity is stored negative. Transfer quantity is the amount moved and is not added into on-hand by summing the ledger. A repeated idempotency key returns the original movement. A negative balance rejects the whole mutation.
- Serials are optional and are not unique identity. The asset tag is unique per company. The same tag may exist in another company. The Convex id is the permanent identity.
- Nidus-owned fields stay on `assets`. External payloads stay on `assetSourceRecords` and `discoveryCandidates`.
- Count sync stores unknown codes as `unresolved` and does not create assets, stock, or locations. It records expected versus counted and does not change on-hand. A repeated client session and line key is skipped. IT approves an adjustment in a separate mutation, which writes an `adjustment` movement, the balance, and an audit row. An asset condition noted on a count is a human observation with an audit row when the actor has `assets.write`.
- Acknowledgment evidence is `typed_name_v1` or `drawn_stroke_v1`. Both store the signer name and timestamp. Drawn strokes are optional. §14 still has the legal signature format open.
- Push send uses `EXPO_ACCESS_TOKEN`. Without it, the in-app notification still exists. The field app skips token registration when `EXPO_PUBLIC_EAS_PROJECT_ID` is unset.
- Acknowledgment email uses `ITAM_EMAIL_API_KEY`, `ITAM_EMAIL_FROM`, and optional `ITAM_EMAIL_API_URL` (default `https://api.resend.com/emails`, JSON `{ from, to, subject, text }` and response `{ id }`). Without a key and a from address, delivery stays `not_configured` and `emailMessageId` stays empty. The in-app and mobile sign path still completes the handoff.

## Custody handoff (M4)

`custody.assign` is the IT confirmation. One mutation inserts the `custodyAssignments` row (`status: active`), inserts a `pending` acknowledgment, sets `assets.assigneeId` and `status: assigned`, writes the in-app notification, records `emailDelivery`, and writes `custody.assigned`. That records who holds the asset. It does not complete the handoff.

An individual employee handoff is complete only when that assignee signs. `signAcknowledgment` stores the signature payload and `signedAt`, sets `custodyAssignments.acknowledgedAt`, and writes `custody.acknowledgment_signed`. Until `acknowledgedAt` is set, queries report `handoffComplete: false`. Declining does not complete the handoff and does not return, archive, or retire the asset.

`returnToStock` sets the assignment to `returned`, clears `assigneeId`, expires a still-pending acknowledgment, and leaves the assignment row in place. A later assignment is a new row. Archive remains a separate catalog action and is rejected while the asset is assigned. Offboarding (`people.setLifecycle`) sets `returnRequestedAt` on active assignments and does not change asset status, assignee, or archive. People are the company directory (Entra sign-in or the localhost preview user), never a row created from an Intune device.

Local preview exercises assign, pending acknowledgment, sign, and return with the local admin. No Entra mailbox is required. Email stays `not_configured` until the email env vars are set.

Catalog inferences: asset tags are trimmed, uppercased, and spaces become hyphens (`^[A-Z0-9][A-Z0-9._/-]{0,39}$`). Status `assigned` is only written by custody. Catalog edit is rejected while an asset is assigned. Archived custom-field values are dropped on the next edit. Location scope on grants is still stored and not enforced.

## Operations (M5)

Transfers and counts extend the M2 ledger. They do not add a second balance.

`stock.confirmTransfer` is the stock confirmation. It requires `inventory.write`. The confirmed quantity is the amount moved, through `stock.move`'s transfer path, so the movement, both balances, and `stock.moved` still commit together. Expected versus confirmed is a `discrepancies` row in that same mutation when they differ. If the confirmed quantity would make on-hand negative, the mutation writes the discrepancy and the audit row and does not write a movement. A repeated idempotency key returns the original result. `stock.move` itself still rejects a negative balance and leaves no movement and no audit.

`assets.transferLocation` requires `assets.write`. One mutation writes `assetTransfers`, updates `assets.locationId`, and writes `catalog.asset_transferred`. The assignee and status stay as they are, including an active custody assignment. `expectedFromLocationId` is the system location the person was shown. `actualFromLocationId` is where they found it. A mismatch is a discrepancy in the same mutation. The destination still updates unless the asset is already there, in which case only the discrepancy is stored.

`counts.sync` requires `inventory.write` or `assets.write`. Lines stay in browser `localStorage` or on-device storage until sync. A typed code is enough; the camera is optional. `LOC:` sets the count location. `SKU:` counts stock. An asset tag counts that asset. Unknown codes stay `unresolved`. Nothing in sync creates an asset, stock item, or location, and nothing in sync changes `stockBalances`. Variances, unknown codes, and ambiguous codes become `discrepancies` rows with the actor and timestamp.

`discrepancies.resolve` with `dismiss` changes only the discrepancy status. `adjust` requires `inventory.write`, only accepts a stock count line, and calls `stock.move` as an `adjustment` for the counted-minus-expected delta. If on-hand changed after the count, the adjustment is rejected and the balance stays. A repeated adjust returns the original movement. Stock discrepancies are dismissed only with `inventory.write`. Asset discrepancies can be dismissed with `assets.write`. Tech can capture counts and confirm asset locations. Inventory can confirm stock transfers and approve adjustments. Viewer can read.

Labels are the scan payload: the asset tag, `SKU:{sku}`, and `LOC:{code}`. Queries `operations.list`, `counts.list`, `counts.get`, and `discrepancies.list` are company-scoped. A document from another company is not found.

## Reporting, alerts, and recovery (M7)

§2 names dashboards, six report families, Excel and PDF exports, and alerts. §3–§9 are missing from the PDF, and §14 leaves depreciation, quiet hours, escalation, report scheduling, and backup RPO/RTO open. The defaults below are provisional.

Report families are asset inventory, custody and acknowledgments, stock balances, discovery queue, reliability reviews, and financial forecast. `reports.read` is required to run or export them. Tech and Inventory do not have that permission. Saved filters belong to the signed-in person inside their company. A document id from another company, including a location filter, is not found. The on-screen table stops at 50 rows. An export stops at 200. There is no emailed report schedule.

Financial rows use straight-line depreciation over 36 months from `purchaseDate`, residual value zero, integer minor units, and no currency conversion. Assets missing a purchase date, cost, or currency stay in the report as missing purchase data and are left out of the totals. Warranty alerts and the financial snapshot use a 30-day window. The forecast column is the book value 12 months later. Archived assets are excluded until the filter asks for them. Depreciation does not archive, retire, or write off an asset.

Dashboard cards follow the same permissions: asset KPIs need `assets.read`, reliability needs `support.read`, integration health needs `reports.read` or `admin.access`, and the financial snapshot needs `reports.read`. A person can hide a card they are allowed to see. Counts ignore archived assets and report that excluded number beside the active count. Integration health is the last Intune, Datto, or Freshdesk sync for this company and does not return secrets.

Alert rules live at `/admin/alerts`. The six rules are warranty expiring (info, people with `reports.read`), open five-in-90 reviews (urgent, `support.read`), acknowledgment reminders (urgent, the assignee only), discovery backlog (info, `discovery.read`), source absence (urgent, `discovery.read`), and a failed Intune, Datto, or Freshdesk run (urgent, `admin.access`). Fan-out loads users by `tenantId` and checks that grant. A summary names tags from this company only. Archived assets are not included. Reminders fire at 24 hours and again at 72 hours, then stop. There is no manager page and no third reminder. Quiet hours are 20:00–06:59 UTC. Info email and Teams wait. Urgent alerts, including acknowledgment reminders, still send. The daily digest runs at 07:15 UTC and emails one summary of unread info alerts. Urgent rows are not folded into the digest. The same digest key does not send twice in a UTC day.

Outbound email reuses `ITAM_EMAIL_API_KEY`, `ITAM_EMAIL_FROM`, and `ITAM_EMAIL_API_URL`. Teams is an https incoming-webhook URL on the company's `teams` integration row, write-only after save. `ITAM_TEAMS_WEBHOOK_URL` applies only when `ITAM_TEAMS_COMPANY_SLUG` matches and no row is saved. A saved row does not fall back to env. Mobile push still uses `EXPO_ACCESS_TOKEN` and the existing Expo token table. `ITAM_NOTIFY_DRY_RUN=fixtures`, or the localhost preview bypass, records deliveries as `dry_run` and does not call those providers. `fail` records `failed`. The in-app row is written either way. Sample alerts are allowed only in the fixture mode and do not create assets. The field app registers `ExponentPushToken[itam-local-preview]` when push delivery is `dry_run` and no Expo project id is set.

Excel export is SpreadsheetML (Excel 2003 XML), not OOXML `.xlsx`. PDF export is a text-only PDF. Both are generated in the query so the Worker does not need a zip or PDF library.

Recovery checks at `/admin/audit` are an in-app posture snapshot for that company. Provisional RPO is 24 hours and RTO is 8 hours. `within_rpo` means the latest company audit event is inside 24 hours and every attachment in the scan has a Convex storage id. `gap` means the audit is older or a file row has no storage id. `no_activity` means the company has no assets and no audit yet. The check does not call Convex's backup API, does not copy file bytes off the deployment, and does not archive or delete anything. Convex managed backups remain the system-of-record restore, including `_storage`. Operators confirm those backups in the Convex dashboard. The local anonymous backend has no offsite copy.

## Platform operator and public signup

The product rules above stay the behavior when no platform settings row exists. A platform operator can change them. Customer users sign in with company email and password, or with Microsoft Entra when their company has the SSO add-on (see Entra SSO add-on and company password sign-in). The company owner may also enroll the recovery path below. The localhost preview admin is unchanged and is not a platform operator.

Provisional choices:

- The first operator is still created only while `platformOperators` is empty, and only for `ITAM_PLATFORM_ADMIN_EMAIL`. A ready operator can invite more from the console, up to 20 rows. The invite returns a one-time setup code. Only the PBKDF2 hash is stored, and the code is not copied into audit JSON. The invitee sets a 12–128 character password, not equal to the email, on `POST /api/auth/operator/sign-in`. Revoke cannot target the signed-in operator or the last active operator. A revoked operator loses the setup hash, the TOTP secret, and passkeys. Operators are still not company users.
- Operator email and password uses `POST /api/auth/operator/sign-in`, not Better Auth `/sign-in/email`. `/sign-in/email` remains for the localhost preview admin. An active operator is rejected on that route. The auth hook still rejects every other address on the email routes. Microsoft callback routes are not email routes.
- Two-factor is a TOTP secret on `platformOperators`, not the Better Auth two-factor plugin. The secret is returned once from `beginTotpEnrollment` and is omitted from later queries. A password sign-in clears `totpVerifiedAt` and `passkeyVerifiedAt`. The console accepts a verification from the last 12 hours.
- Passkeys are an additional operator sign-in, not a replacement. `better-auth@1.6.33` has no passkey plugin, and the `@convex-dev/better-auth@0.12.5` component schema has no passkey table, so WebAuthn is implemented for operators only. Credentials live on `platformPasskeys` (COSE public key, counter, nickname). The Better Auth adapter, Entra, and customer email rules are unchanged. Registration requires a signed-in operator who has already enrolled TOTP, so password plus the verification app remains the recovery path if every passkey is revoked or the device is lost. The browser is asked for a resident key when it supports one (`residentKey: preferred`, user verification required). Attestation must be `none`; other formats are rejected. A successful assertion sets `passkeyVerifiedAt`, which satisfies the console gate for 12 hours without a TOTP code on that sign-in. `/api/auth/operator-passkey/verify` checks the assertion and then opens a Better Auth session for the operator's linked user. Password sign-in still requires a fresh TOTP code. The relying party id is the apex (`nidus.example`, or `nidus.localhost` in local preview). Loopback uses relying party id `localhost`, and only while the apex itself is local. `?previewHost=` may point that loopback browser at the platform host. A company host or any other origin fails closed. Auth cookie origins are the apex plus `www`, `app`, `platform`, and `admin`, and the local preview hosts. Company subdomains are not trusted for that check. The console lists nickname, created, and last used, and can rename or revoke. It does not return the public key. Enroll, rename, revoke, and sign-in write `auditEvents` with `actorOperatorId`.
- Platform operators are not inserted into `users` and do not receive company grants. `entra.refreshMyAccess`, directory sync, and the local preview admin path refuse an operator subject.
- Global tenets live in `platformSettings` (`key: "global"`). A company may store a partial override. Signup (open or closed, and the apex) is global only. Unset fields keep the defaults in this file: human approval, no auto-retire on absence, five qualifying tickets in 90 days, reviews do not retire, recurring signal at 3, acknowledgment required, Intune primary user is a suggestion, count sync does not create records, adjustments need approval, soft archive, optional serial, unique tag, quiet hours 20:00–06:59 UTC, digest 07:15 UTC, reminders at 24h and 72h.
- `signup.publicEnabled: null` keeps `ITAM_SIGNUP_ENABLED=true` or “open while no customer company exists”. A saved true or false wins over the env var.
- The apex is the saved setting, then `ITAM_APEX_DOMAIN`, then `nidus.sh`. The web Worker matches hosts with `VITE_APEX_DOMAIN` (same fallback). See Product name and domain for reserved slugs, the console URL, and local `nidus.localhost`.
- Turning a safety tenet off changes enforcement: discovery can create the asset, an absent unassigned asset can be retired and archived, a reliability review can set status `retired` without archiving, an assignment can be recorded without a pending acknowledgment, Intune can assign the matched person, count sync can materialize a location, stock item, or asset, a stock variance can post the adjustment, and `assets.purge` can delete an unassigned asset. Tag uniqueness cannot be turned off because the tag index is the business key.
- The digest cron checks every 15 minutes and sends once the UTC digest slot has passed. `digestCompany` itself stays immediate so a manual run is not held for the slot.
- A tenet or company-status change writes `auditEvents` with `actorOperatorId`. The client secret and the TOTP secret are not copied into that JSON.
- `/` on the apex is the public marketing site and uses the default Nidus brand. It does not invent customers, quotes, or prices. `/start` provisions a company through `tenants.provision` and shows `https://{slug}.{apex}`; its optional “Add Microsoft Entra single sign-on (paid add-on)” checkbox is unticked by default. `/signup` redirects there. `/sign-in` finds a company by slug and shows the email/password form, “Continue with Microsoft”, or both, according to that company's add-on state (`companyUsers.signInOptions`). With the add-on, the first Entra user on that company still receives `signup_bootstrap`; without it, the bootstrap owner from signup does. Tenant white-label branding is separate and still applies on a company host.
- Pending is not a stored status. It means an active customer company with zero non-archived users, waiting for the first directory sign-in. Suspended is `status === "suspended"`. `local-preview` is preview and is not managed from the operator tenant actions.
- There is no public price list. An operator may set a plan label, `standard` or `internal`, and optional user and asset ceilings from 1 to 5000. Unset means no ceiling. A ceiling is enforced only when set, on asset create and on a new directory user. Existing companies stay unlimited until an operator sets one. The localhost preview is not capped from that screen.
- Console lists page a bounded scan (200 companies, 500 users or assets) until cursors exist. Queries return `capped` when the scan fills.
- Operator password sign-in is `POST /api/auth/operator/sign-in`. The password and any setup code stay in that HTTP body. Better Auth `/sign-in/email` is rejected for an active operator, and that rejection is recorded with `runMutation` so the attempt window commits even though the hook then throws. `/sign-up/email` stays available for the bootstrap email. TOTP confirm, verify, and replace are `POST /api/auth/operator/confirm-totp`, `/verify-totp`, and `/replace-totp`. The code is compared outside the mutation. The commit mutation returns a status instead of throwing, so a bad code still stores the window. The same backoff as owner recovery applies: five failures in 15 minutes wait 30 seconds, eight wait 2 minutes, twelve wait 15 minutes. Attempts during a wait are not counted. Failures and locks return “Operator sign-in failed.” A lock writes `platform.sign_in_locked` with `{scope, retryAt}` and no password or code. Keys are the email, the client IP, and the operator id when one is known. `confirmTotp` and `verifyTotp` remain for tests and now return a status as well.

## Owner recovery

Each customer company has one owner. On a company with the Entra SSO add-on, Microsoft Entra stays the sign-in for everyone else, including the owner on an ordinary day; on other companies the ordinary sign-in is company email and password. Owner recovery is the break-glass path when the ordinary sign-in is misconfigured, unavailable, or the owner is locked out of it.

Ownership:

- `tenants.ownerUserId` points at one user in that company. Email and the primary contact on signup are not the owner.
- The first directory user who receives `signup_bootstrap` becomes the owner in that same sync. A company created before this field existed picks up that user on their next directory sync. `replaceEntraAccess` still keeps the `signup_bootstrap` grant.
- A company whose first admin came from `ITAM_BOOTSTRAP_ADMIN_GROUP_ID` has no signup grant, so it has no owner until an Admin claims it. Claim is allowed only while no active owner exists, including when the stored owner is archived or gone.
- The current owner can transfer ownership to another active Admin in the same company. Transfer clears the previous recovery secret and password hash. The new owner enrolls their own. A non-owner cannot enroll, and ownership is not a second role that grants recovery to every Admin.
- The localhost preview company and platform operators are not company owners. Platform email, TOTP, and passkeys are unchanged.

Credentials live on `ownerRecovery`, one row per company, not on `platformOperators` and not in the Better Auth credential account. Better Auth 1.6.33 can do email and password, and it has a two-factor plugin, but this repo does not use that plugin. `@convex-dev/better-auth@0.12.5` does not ship the two-factor tables, which is why platform TOTP is already a column on `platformOperators`. A global Better Auth email is also one account for the whole deployment, so the same address could not be a recovery login for two companies. The password hash is PBKDF2-SHA256 (100,000 iterations) on the company row. The TOTP secret uses the same helper as the platform operator. Both are write-only. `beginTotpEnrollment` returns the secret once. Later queries return flags only. Audit JSON is refused if it still contains the password, the hash, or the TOTP secret.

Sign-in is `POST /api/auth/owner-recovery/sign-in`. The company comes from `x-itam-company`, the `itam_company` cookie, or the company host, the same routing Microsoft sign-in already uses. The body does not choose the company. The password and the current TOTP code are checked before a session exists. The session is then a Better Auth session for that owner's existing Entra-linked user (`users.betterAuthUserId`). A matching email on another company's host does not open that session. `/sign-in/email` stays limited to the localhost preview admin. An active platform operator is rejected on that route. Microsoft callback routes are not email routes.

The owner enrolls from **Administration → Owner recovery** while signed in (Entra, or a later recovery session). The company sign-in page keeps **Continue with Microsoft** as the primary control. **Owner recovery** is a disclosure under it, and the password form is shown when that company has recovery enrolled. Saving the password and confirming the verification code are `POST /api/auth/owner-recovery/password` and `POST /api/auth/owner-recovery/confirm-totp`. Disabling recovery deletes the hash and the TOTP secret and leaves Entra grants in place. `refreshMyAccess` still tries Microsoft after a recovery session. A token or Graph failure does not revoke grants, which is the existing availability rule, so the owner keeps the roles they already had.

Convex function logs do not store argument values or return values. The dashboard log processor and `npx convex logs` show console lines, the exception string, timing, and the request id. Log streams record `function_args_bytes` and `function_returns_bytes` only, and HTTP actions omit the argument size. The execution record's `success` field is an HTTP status for HTTP actions and null for queries, mutations, and actions. An older dashboard type still declares `arguments: string[]`, and exception text is logged. The password and one-time code are therefore not passed as Convex function arguments. The browser posts them to the existing auth Worker route, which proxies the body to the Convex HTTP action. That action compares them with `verifyPassword` and `totpMatches` after an internal query returns the stored hash and secret. The follow-up mutation receives the company, the email or session id, the client IP when the request has one, and whether the comparison matched. The stored PBKDF2 hash is an argument of the internal save, not the plaintext password. `beginTotpEnrollment` still returns the secret once to the signed-in owner so they can scan it. That return value is not part of the log schema above. Audit JSON is still refused if it contains the password, the hash, or the secret.

Failed sign-in attempts, whether the password or the one-time code is wrong, are counted per company+email and, when `cf-connecting-ip`, `x-real-ip`, or `x-forwarded-for` is present, per client IP. Enrollment confirmation uses the same window for the owner and for the client IP. Five failures inside 15 minutes impose a 30 second wait, eight impose 2 minutes, and twelve impose 15 minutes. The wait is measured from the latest counted failure and never exceeds the 15 minute window. Attempts made during a wait are not counted, so a caller cannot keep sliding the window forward. When the stamps age out, the owner can sign in again without an administrator clearing a flag. Crossing into a wait writes `owner.recovery_locked` with `tenantId`, `actorUserId`, and `{scope, retryAt}`. The sign-in response stays the generic failure.

Operator password sign-in uses the same window, on its own keys. See the platform operator section.

Audits, each with `tenantId` and `actorUserId`: `owner.assigned`, `owner.transferred`, `owner.recovery_password_set`, `owner.recovery_totp_verified`, `owner.recovery_enrolled`, `owner.recovery_disabled`, `owner.recovery_signed_in`, and `owner.recovery_locked`.

For an SSO company, this path does not cover a company that has never completed a directory sync: provision creates no user there, and the owner enrolls recovery while Entra works. A non-SSO company has its owner from signup, so that owner can enroll recovery from their first password sign-in. The field app has no recovery screen.

## Entra SSO add-on and company password sign-in

Microsoft Entra single sign-on is a paid add-on, not a requirement. No billing is integrated yet: the flag below is the entitlement billing can drive later, and no charge is made when it is set.

Entitlement and migration:

- `tenants.ssoAddonEnabled` is the entitlement. An explicit value wins. The field is optional so existing rows need no backfill: a company created before the field existed that already has an Entra directory (`entraDirectoryId`) is treated as enabled (`ssoAddonEnabled` in `packages/convex/convex/lib/sso.ts`), so nobody with SSO configured is locked out. Saving Entra settings in Administration → Entra stamps `true`, which is also how an existing password company turns the add-on on. `companyUsers.signInOptions` exposes the resolved state to the sign-in page, and the operator company detail shows the same resolved value.
- Signup (`/start`, `tenants.provision`) has an optional, unticked-by-default “Add Microsoft Entra single sign-on (paid add-on)” checkbox. Unticked, the company is provisioned with normal sign-in only and no Entra row. Ticked, the add-on is recorded and the existing Entra setup flow continues: directory, client id, and secret at signup, then the redirect-URI and callback guidance in Administration → Entra after the first Microsoft sign-in. Callers that still pass Entra details without the flag (operator provisioning, older clients) default the add-on on, preserving the previous behavior.

Company password sign-in (non-SSO):

- Passwords live on `companyCredentials`, one row per company user, as a write-only PBKDF2 hash (the same helper as owner recovery). A global Better Auth credential account is one account per email for the whole deployment, so it cannot isolate tenants; the company row can. The same email in two companies is two users, two rows, and two passwords.
- Sign-in is `POST /api/auth/company/sign-in` (the `companySignInPlugin` Better Auth plugin, alongside the operator and owner-recovery plugins). The company comes from the host, the `x-itam-company` header, or the `itam_company` cookie — never the body. The password is compared outside Convex function arguments, the commit mutation records the attempt window (same backoff tiers as owner recovery: five failures in 15 minutes wait 30 seconds, eight wait 2 minutes, twelve wait 15 minutes), and success creates a Better Auth session. A not-yet-materialized user gets a Better Auth user with a synthetic per-user email (`{userId}@company-users.nidus.local`); the real email stays on the Nidus user and credential. `/sign-in/email` remains limited to the localhost preview admin and operator rules, and platform/operator auth is untouched.
- `entra.refreshMyAccess` checks `companyUsers.passwordAccess` before any Graph work: a password user keeps their stored grants and no Microsoft token is read. The localhost preview admin and the operator refusal still run first, in that order.

Direct roles:

- Admins manage people at Administration → Users (`companyUsers.listUsers` / `createUser` / `setUserRole` / `resetUserPassword`, all requiring `admin.access`). New grants use the new `userRoleGrants.source` value `direct`. The seeded roles (Admin, Manager, Tech, Inventory, Viewer) are assignable directly, the company owner must keep Admin, and duplicate emails inside one company are rejected. Users created this way are settled immediately (`lastMembershipSyncAt` is stamped at creation; no directory sync is pending).
- Once SSO is enabled and configured, those mutations refuse: people come from Entra and roles come from group mappings, as before.

SSO-only decision:

- Once the add-on is enabled **and** a directory is configured, non-owner users sign in with Microsoft only: password sign-in and direct user management turn off. Until then — including “add-on requested but not yet configured” — password sign-in stays available so a company is never left without a working sign-in. The owner email+TOTP recovery path is always available regardless, and owner TOTP enrollment is unchanged.

## Web UI

The web app uses shadcn/ui on Tailwind CSS v4, with the Radix base and the existing `new-york` registry style. Components live in `apps/web/src/components/ui`. `apps/web/components.json` points the CLI at `src/styles/app.css` and the `~` alias. The Nidus palette stays in that CSS file as OKLCH variables. A `.dark` class on `html` switches the same variables. The choice is `itam-theme` in local storage (`light`, `dark`, or `system`) and is applied before paint by a small script in the document head. Marketing, company sign-in, onboarding, the operator console, and the signed-in shell all expose that control. Platform and marketing do not read a company brand. The default mark is the nest SVG. A company logo still replaces it on that company’s shell and sign-in.

Company colors still come from `tenants.primaryColor` and `tenants.accentColor`. On the signed-in shell and on `/sign-in` once `tenants.previewBySlug` returns a company, those hex values are written onto the shadcn variables for that subtree: `--primary` and `--sidebar` from the primary color, `--ring` and `--sidebar-primary` from the accent. Foreground variables are chosen for WCAG AA (4.5:1). If neither near-black nor white text clears that bar, the fill is shifted only as far as needed. The default primary `#143531` is unchanged. The default accent `#1f8a7b` is darkened slightly where it is used as a text background, because the raw hex misses 4.5:1. Neutral surfaces (`--background`, `--card`, `--muted`, `--accent` hover) stay on the Nidus theme, including in dark mode, so a company color does not repaint the whole page. The saved hex in Convex is still the value the admin typed.

Brand-color fixes (2026-10-27): `--sidebar-primary` is both a fill and the brand-name text on `--sidebar`, so its fill is also shifted until it clears 4.5:1 against the sidebar (previously even the defaults measured 2.92:1 and white-on-white was 1:1). `--ring` and `--sidebar-ring` are no longer the raw accent: they are shifted until they clear 3:1 against both the light and the dark page (and, for the sidebar ring, the sidebar), so a light or dark accent cannot make focus indicators vanish. `--sidebar-accent` goes through the same readable-pair shift as the other fills. `brandCssVars` emits only the eleven brand variables; it never writes `--destructive`, `--background`, or other semantic/neutral variables, and urgent/open/gap status badges use the fixed `destructive` variant instead of the tenant-tinted `default` variant. Hex input is canonicalized to lowercase `#rrggbb` on both sides (`normalizeHexColor` in shared code, `requireColor` on Convex, and a normalized submit in the branding form), so shorthand the picker/preview accepts (`#abc`, `aabbcc`) persists instead of failing on save; an empty color on save resets to the Nidus default, and the form has an explicit Reset colors action. Saving branding still patches only name, brand name, and the two colors, so the logo is preserved (covered by `branding.test.ts`).

Forms stay on the existing submit handlers and `Field` layout. They are not rewritten onto react-hook-form. Selects that used an empty option use a sentinel inside the Radix select, because a Radix item value cannot be `""`. Required selects that can no longer use native constraint validation disable the submit control until a value is chosen. The signature canvas, QR markup, and scan-label text stay as they are. `apps/mobile` is unchanged.

## Analytics (PostHog)

The web app (`apps/web`) may send explicit product analytics to PostHog via `posthog-js`. The mobile app sends none. Analytics is off unless a build sets `VITE_POSTHOG_KEY` (`VITE_POSTHOG_HOST` defaults to `https://us.i.posthog.com`); without the key, every helper in `apps/web/src/lib/analytics.ts` is a complete no-op, and builds, tests, and local development need no key and make no analytics network calls. Initialization happens only in the browser, in an effect, never at module top level, so server and Cloudflare Worker rendering never load the SDK.

Privacy rules, enforced by the single allow-list helper `track()` in `apps/web/src/lib/analytics.ts`:

- Autocapture is off, session recording is off, and Do Not Track is respected (`respect_dnt` plus an explicit check). Only manual `$pageview` events on route changes (pathname only, query and hash stripped) and the allow-listed events are ever sent: `signup_started`, `signup_completed` (only `ssoAddon: boolean`), `sign_in_succeeded` (only `method: "password" | "microsoft" | "passkey"`), `asset_created`, and `user_added`. Unknown events throw; unlisted properties are stripped; invalid values fail closed and are not sent.
- People are identified by the opaque Nidus user id only — never email or display name — with `person_profiles: "identified_only"`. The only tenant value sent is the company slug as the `company` group key (plus the `ssoAddon` boolean where noted). Asset names, serial numbers, tags, end-user emails, and free text are never event properties. Form field values are never captured.
- The platform operator console (`/platform` and everything under it) is never tracked: initialization, pageviews, events, and identify all no-op there. Operator (passkey/TOTP) sign-in is therefore never reported as a customer `sign_in_succeeded`.
- Customer sign-in success is reported only from the company sign-in page (password form and Microsoft button). Owner-recovery and localhost-preview sign-ins are not reported. Signup is reported from `/start` on submit (`signup_started`) and on successful provisioning (`signup_completed`).

## Labels and scanning

- One camera component, `apps/mobile/src/scan/barcode-scanner.tsx`, serves Scan and Counts (`ScannerScaffold` now just renders it). Move uses it through `ScanField` (one Scan button per field); `scanValueForField` unwraps `SKU:`/`LOC:` for their own field and refuses them elsewhere. Barcode types: `qr`, `code128`, `code39`, `ean13`, `ean8`, `upc_a`, `upc_e`, `datamatrix`, `pdf417` (`SCAN_BARCODE_TYPES` in `packages/shared/src/scan.ts`).
- `normalizeScanCode` is shared and pure. The phone runs it before lookup and Convex `identifyInCompany` runs it again, so a keyboard-wedge or typed code gets the same treatment. Codes longer than 80 characters are rejected.
- Repeat reads: `gateScan` reports a code once while it stays in view and again after it has been out of view for `SCAN_REPEAT_GAP_MS` (2 s), or immediately after **Scan again**. A different code is reported right away. This lets Counts scan the same SKU for each unit without a camera held still adding dozens.
- Labels are generated in shared code (`packages/shared/src/labelPrint.ts`) as one HTML document with one label per page and an `@page` rule of the exact label size with zero margin. The QR is an inline SVG from `uqr`. Only payloads matching `/^[A-Za-z0-9:._/-]{1,80}$/` are encoded; every text field is HTML-escaped. Sizes, laid out landscape with the QR on the left:

  | Stock | Dymo size | Page |
  | --- | --- | --- |
  | 30334 (default) | 2-1/4" x 1-1/4" | 2.25in x 1.25in |
  | 30336 | 1" x 2-1/8" | 2.125in x 1in |
  | 30252 | 1-1/8" x 3-1/2" | 3.5in x 1.125in |
  | 30347 | 1" x 1-1/2" | 1.5in x 1in |

- Web printing prints that document from a hidden iframe with `window.print()`. Browsers do not let a page choose the printer or paper, so the user picks the Dymo driver, the matching paper size, margins None, scale 100%, and turns off fit to page. Copies (up to 50 per label, 500 per sheet) print as separate pages.
- Phone printing uses `expo-print`: `printAsync` with the page size in points (inches x 72) for AirPrint or the Android print service, and `printToFileAsync` plus `expo-sharing` (`application/pdf`, `com.adobe.pdf`) to hand a PDF to Dymo Connect when the Dymo is not reachable by AirPrint. Most LabelWriters are USB or Dymo-app only, so Share PDF is the usual path.
- No cloud print service and no Dymo SDK or Dymo web service. Nothing leaves the device except through the OS print or share sheet.

## Photos

- One attachment kind, `photo`, covers what used to be called condition photos. The UI says **Photos**, **Take photo**, and **Choose from library**.
- `assets.previewAttachmentId` is optional, so existing assets need no migration. `attachments.setPreview` uses the same permissions (`assets.write`, `inventory.write`, or `assets.assign`), company check, and audit trail as `attachments.record`, and writes `catalog.attachment_preview_set`. It accepts only a `photo` attachment owned by the same asset in the same company.
- The preview resolves in one place (`convex/lib/photos.ts`): the chosen photo if it still belongs to the asset, otherwise the newest photo, otherwise none. `attachments.listForOwner` returns newest first with `isPreview` on each row, and includes a chosen preview even when it is older than the newest 20. `assets.get` returns `previewPhotoUrl`.
- Phone and browser both resize to 1600 px on the long edge, JPEG 0.8, before upload. The phone checks `expo-network` first and reports offline instead of a raw network error. Uploads are not queued offline.
- There is no delete or replace API, so the gallery cannot remove a photo. The asset list and scan results do not show thumbnails yet; that would cost a storage URL per row.

## Mobile field app (counts, count photos, push)

- The mobile app has field work only: scan, counts, move, assets, photos, alerts, labels. No platform operator or admin screens, and push taps never open admin or platform routes.
- Offline count sync is batched at 40 lines (`planCountSyncBatches`, `runCountSyncBatches` in `packages/shared/src/offlineCount.ts`). Batch keys are `{sessionKey}:{firstLineKey}:{count}`, so a resent batch has the same key, and the server dedupes on `clientLineKey` per session. The draft records `syncedLineKeys` after each batch and is saved before the next, which makes sync resumable after an app kill. Synced lines are locked so the device never disagrees with the server about a sent line. Drafts saved before this change load with no synced lines. The web offline count uses the same functions.
- `counts.sync` keeps the session's location when a later batch omits it, so discrepancies from later batches carry the location.
- Count photos attach to `countLines` through the existing attachments API (owner table `countLines`). They are taken after sync because a line needs a server id; there is no offline photo queue. `counts.reviewLines` lists the whole session for review, discrepancies first, capped at 200 rows (`truncated` is returned).
- Push messages are built in one place, `buildFieldPushMessages` in `packages/shared/src/pushRoute.ts`, used by alert dispatch and assignment push. They use channel `alerts`, high priority, default sound, and `data: {href, notificationId}`. `fieldRouteForPush` maps only `/asset(s)/<id>` to the asset screen and everything else to the inbox.
- The app reads the EAS project id from `extra.eas.projectId`, then `EXPO_PUBLIC_EAS_PROJECT_ID`. No id is committed; the slug and scheme are unchanged until the owner decides on the rename.

## What this milestone does not do

- No CI. §14 still asks for a CI strategy.
- No live Teams or alert email unless that provider is configured. Acknowledgment email is sent only when `ITAM_EMAIL_API_KEY` and `ITAM_EMAIL_FROM` are set. Otherwise the row stays `not_configured`. Alert email uses the same two variables. Teams alerts use the company webhook. `ITAM_NOTIFY_DRY_RUN=fixtures`, or the localhost preview bypass, keeps those calls off and still writes the in-app alert. `ITAM_NOTIFY_DRY_RUN=fail` records a failed delivery without a network call. Intune and Datto sync runs when that company’s connector is enabled. Freshdesk sync and the new-ticket webhook run when that company’s connector is enabled. `ITAM_LOCAL_DEV_BYPASS`, or `ITAM_DISCOVERY_DRY_RUN=fixtures`, fills the discovery queue with sample devices and does not call Graph or Datto. `ITAM_DISCOVERY_DRY_RUN=fail` records a visible discovery failure without a network call. `ITAM_FRESHDESK_DRY_RUN=fixtures`, or the localhost preview bypass, loads sample tickets and does not call Freshdesk. `ITAM_FRESHDESK_DRY_RUN=fail` records a visible Freshdesk failure without a network call. A sample replay may add a missing tag link. It does not rewrite the stored ticket. Reports are on demand. There is no emailed report schedule and no currency conversion.
- No automatic asset create, retire, archive, or custody assignment while platform tenets are unset. Those switches default to the rules above. An operator can turn a switch off from `/platform/settings`; the change is audited and then enforced. Discovery approval remains the path from a source device to an asset until that tenet is changed. Intune primary user stays a suggestion until IT submits the assignment, unless the operator turns the suggestion-only switch off. A Freshdesk review leaves the asset as it is unless the operator allows a review to set status `retired`.
- No pagination cursors and no location-scope enforcement.
- §14 still has the legal signature format open. Stored evidence is `typed_name_v1` or `drawn_stroke_v1`.
