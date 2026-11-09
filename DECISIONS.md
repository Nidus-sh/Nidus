# Decisions

The source PDF is v1.1 dated 22 October 2026. It confirms the stack, Entra-only organization sign-in, deny-by-default authorization, optional serials, approval before an official asset exists, and the milestone split. Sections 3–9 and 11–12 are not in the file (it jumps from §2 to §10). §14 lists items that are still open. Where the spec is proposed or missing, this milestone implements the approach below.

## Product name and domain

The product name is **Nidus**. The apex domain is **nidus.sh**. A company is `{slug}.nidus.sh` (for example `acme.nidus.sh`). “IT asset management” stays a description of what the product does. Tenant white-label fields (`brandName`, colors, logo) are unchanged and still override the default mark on that company’s host.

The marketing site is the apex: `https://nidus.sh`, and also `www.nidus.sh` and `app.nidus.sh`. The operator console stays at **`https://nidus.sh/platform`**. Moving the only entry to `admin.nidus.sh` would split the operator session from the marketing origin without a boundary the path does not already have. `admin.nidus.sh` and `platform.nidus.sh` remain aliases: those hosts resolve as the operator console and `/` redirects to `/platform`. Those slugs are reserved so a customer cannot claim them.

The default apex, when platform settings and env are empty, is `nidus.sh`. `ITAM_APEX_DOMAIN` on Convex and `VITE_APEX_DOMAIN` on the web app override it and must be the same string. A saved signup apex wins over the env var. Local company hosts set both to `nidus.localhost`, which browsers resolve to loopback, including the port from `SITE_URL`. `localhost`, `127.0.0.1`, and `::1` are the marketing apex regardless of the configured domain. On loopback, `?previewHost=acme.nidus.sh` still demos a company host.

`tenants.provision` rejects `RESERVED_COMPANY_SLUGS`. That list includes `www`, `app`, `admin`, `api`, `platform`, `auth`, `mail`, `status`, `docs`, and the other infrastructure and route names in `packages/shared/src/company.ts` (`account`, `billing`, `cdn`, `console`, `nidus`, `oauth`, `sso`, `staging`, `support`, and so on). `www` and `app` render the marketing site. `admin` and `platform` render the console. Every other reserved label is ignored and is not a company.

Package names (`@itam/*`), Convex table names, the `itam_` cookie and `x-itam-company` header, `ITAM_*` env vars, the Worker name `itam-web`, and the health service id `itam` stay. Renaming them would churn generated clients and sessions. They are not shown to users. Everything user-visible on web and Convex is Nidus on `nidus.sh`: titles, mail, TOTP issuer, passkey and Better Auth app name, and the nest mark. The local company apex is `nidus.localhost` (`local-admin@nidus.localhost`). The Expo field app was removed on 2026-11-08; the native iOS app lives in `apps/ios/` (see [Native iOS app replaces Expo](#native-ios-app-replaces-expo-2026-11-08)).

### Auth cookies and Entra redirect URIs

Better Auth `baseURL` is dynamic. Allowed hosts are the apex, one label under it, loopback, and `*.localhost`. The protocol follows `x-forwarded-proto` (the Worker sets that from the browser URL). The fallback, when the host is not allowed, is `SITE_URL`. Production `SITE_URL` is `https://nidus.sh` with no trailing slash.

Trusted origins are the site, the operator hosts (`nidus.sh`, `www`, `app`, `platform`, `admin`), and `https://*.nidus.sh`. Company hosts are trusted so sign-in can return to `https://{slug}.nidus.sh/dashboard`. Operator passkeys still reject a company host. The relying party id stays the apex.

When `SITE_URL` is not loopback, Better Auth sets `Domain=nidus.sh` on its cookies (`crossSubDomainCookies`). A session started on the apex is then sent to the company host. Loopback and `*.localhost` stay host-only, because browsers will not store a parent Domain on those names. The `itam_company` cookie uses the same Domain only when the request host is the apex or a subdomain of it.

Microsoft Entra does not accept a wildcard hostname. Each company app registration (platform **Web**) must include every URI that can start sign-in:

- `https://nidus.sh/api/auth/callback/microsoft`
- `https://www.nidus.sh/api/auth/callback/microsoft` and `https://app.nidus.sh/api/auth/callback/microsoft` if sign-in starts on those hosts
- `https://{slug}.nidus.sh/api/auth/callback/microsoft`

`{SITE_URL}/api/auth/callback/microsoft` is the same as the apex URI when `SITE_URL` is `https://nidus.sh`. The admin screen lists the exact set for the saved apex and that slug. Local preview keeps `http://127.0.0.1:43123/api/auth/callback/microsoft` while `SITE_URL` is loopback.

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

The configured tenant comes from the signed-in user's company (`users.tenantId` → `tenants.entraDirectoryId`). On a first Microsoft sign-in there is no Nidus `users` row yet, so `entraConfig.readEffectiveTenant` returns `unlinked` and `refreshMyAccess` reads the access token first, then finds the company by the token's `tid` (`entraConfig.resolveSignInDirectory`). That company must be active (not suspended or archived) and have the SSO add-on enabled and a directory saved; otherwise the sign-in is denied with no user row written. The tenant/issuer check and `applyDirectorySync` then run as usual, create the user, and apply group-mapped roles (or `signup_bootstrap` when the company has no users and no mappings). `applyDirectorySync` also refuses a company without the SSO add-on. "No organization tenant id configured" now means only that the user's company has no directory saved. `recordDirectoryFailure` logs to the Convex console when there is no user row to annotate.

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

## One redirect URI

`SITE_URL` is the only Better Auth `baseURL`. OAuth finishes at the browser host’s `/api/auth/callback/microsoft` when that host is the apex or one label under it, and otherwise at `{SITE_URL}/api/auth/callback/microsoft`. Trusted origins are the site and `https://*.nidus.sh` (or the configured apex). The session cookie domain is the public apex. See Product name and domain.

## Cloudflare Workers

`apps/web/wrangler.jsonc`: compatibility date `2026-10-23`, `nodejs_compat`, observability logs, and traces. `wrangler@4.152.0` pins `workerd@1.20261019.1`, and that binary rejects `2026-10-23`. The workspace overrides `workerd` to `1.20261023.1`, which accepts today's date. Worker entry is `@tanstack/react-start/server-entry`. Auth URLs are read from `import.meta.env.VITE_*` because module-scope Worker bindings are not reliable for these Vite-inlined values. Better Auth stays on Convex so its Node-oriented code is not executed inside `workerd`. The Worker only proxies `/api/auth`. `wrangler.jsonc` also attaches the custom domain `nidus.sh` and the route `*.nidus.sh/*`. The zone and the proxied wildcard DNS record are described under Product name and domain. The Worker name stays `itam-web`.

## Tenancy

One Convex deployment hosts many customer companies. `tenants` is the company. Every customer row carries `tenantId`, and every query and mutation loads the company from the signed-in user. Clients do not pass a tenant id. A document id from another company returns the same not-found error as a missing row.

Microsoft's directory GUID stays on `tenants.entraDirectoryId` and on `entraTenantId` for users and group mappings. The Entra admin API argument is still named `tenantId` and still means that directory GUID.

Signup is `tenants.provision`. It is public while `ITAM_SIGNUP_ENABLED=true`, and also while no customer company exists yet. The localhost preview company (`slug` `local-preview`) does not count. Without the Entra SSO add-on, provision requires the primary contact name and email plus an owner password, and creates the bootstrap owner (a `users` row, a `companyCredentials` row, an Admin grant with source `signup_bootstrap`, and `tenants.ownerUserId`). With the add-on, provision instead writes the company and its Entra `integrationConfigs` row, creates no password user, and does not return the client secret; the first successful directory sync for that directory, when the company still has zero users and zero group mappings, receives an admin grant with source `signup_bootstrap`. Later Entra group replacement does not delete that grant. Map groups and archive the bootstrap user when you want group-only admin. See Entra SSO add-on and company password sign-in.

`MICROSOFT_TENANT_ID` still bootstraps one directory company and, with `ITAM_BOOTSTRAP_ADMIN_GROUP_ID`, one admin group mapping. After that company exists, a directory sync for any other GUID is rejected unless that GUID already belongs to a company created by signup. Changing the saved directory id does not open a second company for the old env GUID.

A person belongs to one company. There is no organization switcher.

White-label fields live on `tenants`: `name`, `brandName`, `primaryColor`, `accentColor`, and optional `logoStorageId`. Defaults are `#18181b` and `#f59e0b` (graphite + amber, since 2026-11-06; previously `#143531` and `#1f8a7b`). `tenants.previewBySlug` returns branding for an active customer company so the sign-in screen can theme itself. `local-preview` is not public. Admins edit branding at `/admin/branding`. The same web and mobile binaries serve every company.

Sign-in selects the company with the `x-itam-company` header or the `itam_company` cookie. The Microsoft OAuth `state` is stored in `signInStates` so the callback loads that company's app registration. More than one Entra row and no slug fails closed. Company email/password sign-in uses the same company selection (host, header, or cookie, never the request body) on `POST /api/auth/company/sign-in`.

The localhost preview admin remains `ITAM_LOCAL_DEV_BYPASS=true` and a localhost `SITE_URL`. That user is attached to `local-preview` and is not a customer tenant.

The same gate also allows a local platform operator, so the operator console can be used locally without a verification app. **Continue as local operator** on `/platform/sign-in` signs in `local-operator@nidus.localhost` with a fixed password (`LOCAL_DEV_OPERATOR_*` in `packages/shared/src/localDev.ts`). It is a separate account because operators cannot also be company users (`assertNotPlatformOperator`). `platform.localDevOperatorSession` then creates or relinks its `platformOperators` row with `totpEnrolled: true` and no TOTP secret. While the gate is open, and only for that email, the email-route rejection, the direct-password-route block (`blockOperatorPasswordRoute`), and the two-factor freshness check (`consoleUnlocked`) are skipped. Every check goes through `localDevOperatorAllowed`, which requires `ITAM_LOCAL_DEV_BYPASS=true` and a localhost `SITE_URL`. On prod the flag is not set, so the button is hidden, the mutation refuses, and that email is treated like any other.

## Product tenets inside each company

- Intune and Datto suggest a match. Hourly sync writes `discoveryCandidates` and `assetSourceRecords` only. `discovery.decide` creates or links an official asset when a person with `discovery.approve` confirms. A stored Intune user principal name is not an assignment. `custody.intuneSuggestion` reads it. `custody.assign` writes `suggestedFromIntune: true` only when `acceptIntuneSuggestion` is true and the assignee is that matched directory person. Any other confirm attempt is rejected and writes nothing.
- Source absence is a flag. Sync sets `absentSince` and `assets.sourceAbsentSince`. It does not retire, archive, or delete the asset. Serial matching is one active asset in the same company, after `normalizeSerial`. Two matches, a missing serial, or a field disagreement stays a queue item. Intune wins the precedence flag when Intune and Datto disagree; neither value is written onto the asset until approval. Approving a new asset is rejected when that serial already exists, including on an archived asset. Catalog create can still store a repeated serial because the tag is the identity. The same source device cannot be approved twice.
- Roles are deny-by-default. Email and display name never authorize. Group object ids map to the shared role matrix, and grants are stored per company. `acknowledgments.respond` lets a person sign only their own pending acknowledgment.
- Archive is soft. Stock `move` writes `stockMovements`, `stockBalances`, and `auditEvents` in one mutation. Issue quantity is stored negative. Transfer quantity is the amount moved and is not added into on-hand by summing the ledger. A repeated idempotency key returns the original movement. A negative balance rejects the whole mutation.
- Serials are optional and are not unique identity. The asset tag is unique per company. The same tag may exist in another company. The Convex id is the permanent identity.
- Nidus-owned fields stay on `assets`. External payloads stay on `assetSourceRecords` and `discoveryCandidates`.
- Count sync stores unknown codes as `unresolved` and does not create assets, stock, or locations. It records expected versus counted and does not change on-hand. A repeated client session and line key is skipped. IT approves an adjustment in a separate mutation, which writes an `adjustment` movement, the balance, and an audit row. An asset condition noted on a count is a human observation with an audit row when the actor has `assets.write`.
- Acknowledgment evidence is `typed_name_v1` or `drawn_stroke_v1`. Both store the signer name and timestamp. Drawn strokes are optional. §14 still has the legal signature format open.
- The push channel has no provider yet and records `not_configured`. The in-app notification still exists. APNs comes with the iOS app.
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

Outbound email reuses `ITAM_EMAIL_API_KEY`, `ITAM_EMAIL_FROM`, and `ITAM_EMAIL_API_URL`. Teams is an https incoming-webhook URL on the company's `teams` integration row, write-only after save. `ITAM_TEAMS_WEBHOOK_URL` applies only when `ITAM_TEAMS_COMPANY_SLUG` matches and no row is saved. A saved row does not fall back to env. Push has no provider yet and records `not_configured`. `ITAM_NOTIFY_DRY_RUN=fixtures`, or the localhost preview bypass, records deliveries as `dry_run` and does not call those providers. `fail` records `failed`. The in-app row is written either way. Sample alerts are allowed only in the fixture mode and do not create assets.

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
- Turning a safety tenet off changes enforcement: discovery can create the asset, an absent unassigned asset can be retired and archived, a reliability review can set status `retired` without archiving, an assignment can be recorded without a pending acknowledgment, Intune can assign the matched person, count sync can materialize a location, stock item, or asset, a stock variance can post the adjustment, and `assets.purge` can delete an unassigned asset (see Permanent asset delete). Tag uniqueness cannot be turned off because the tag index is the business key.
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
- Signup (`/start`, `tenants.provision`) has an optional, unticked-by-default “Add Microsoft Entra single sign-on (paid add-on)” checkbox. Unticked, the company is provisioned with normal sign-in only and no Entra row. Ticked, the add-on is recorded and the existing Entra setup flow continues: directory, client id, and secret at signup, then the redirect-URI and callback guidance in Administration → Entra after the first Microsoft sign-in. Callers that still pass Entra details without the flag (older clients) default the add-on on, preserving the previous behavior. Operator provisioning no longer takes Entra details at all (see Temporary owner passwords and operator SSO setup).

Company password sign-in (non-SSO):

- Passwords live on `companyCredentials`, one row per company user, as a write-only PBKDF2 hash (the same helper as owner recovery). A global Better Auth credential account is one account per email for the whole deployment, so it cannot isolate tenants; the company row can. The same email in two companies is two users, two rows, and two passwords.
- Sign-in is `POST /api/auth/company/sign-in` (the `companySignInPlugin` Better Auth plugin, alongside the operator and owner-recovery plugins). The company comes from the host, the `x-itam-company` header, or the `itam_company` cookie — never the body. The password is compared outside Convex function arguments, the commit mutation records the attempt window (same backoff tiers as owner recovery: five failures in 15 minutes wait 30 seconds, eight wait 2 minutes, twelve wait 15 minutes), and success creates a Better Auth session. A not-yet-materialized user gets a Better Auth user with a synthetic per-user email (`{userId}@company-users.nidus.local`); the real email stays on the Nidus user and credential. `/sign-in/email` remains limited to the localhost preview admin and operator rules, and platform/operator auth is untouched.
- `entra.refreshMyAccess` checks `companyUsers.passwordAccess` before any Graph work: a password user keeps their stored grants and no Microsoft token is read. The localhost preview admin and the operator refusal still run first, in that order.

Direct roles:

- Admins manage people at Administration → Users (`companyUsers.listUsers` / `createUser` / `setUserRole` / `resetUserPassword`, all requiring `admin.access`). New grants use the new `userRoleGrants.source` value `direct`. The seeded roles (Admin, Manager, Tech, Inventory, Viewer) are assignable directly, the company owner must keep Admin, and duplicate emails inside one company are rejected. Users created this way are settled immediately (`lastMembershipSyncAt` is stamped at creation; no directory sync is pending).
- Once SSO is enabled and configured, those mutations refuse: people come from Entra and roles come from group mappings, as before.

SSO-only decision:

- Once the add-on is enabled **and** a directory is configured, non-owner users sign in with Microsoft only: password sign-in and direct user management turn off. Until then — including “add-on requested but not yet configured” — password sign-in stays available so a company is never left without a working sign-in. The owner email+TOTP recovery path is always available regardless, and owner TOTP enrollment is unchanged.

## Temporary owner passwords and operator SSO setup

Operator provisioning (`platformConsole.provisionTenant`, Platform → Tenants → Provision) asks for company name, slug, owner name, and owner email only. No Entra fields. SSO is set up separately.

- `provisionTenant` is a Convex action. It generates a temporary password (`lib/tempPassword.ts`: 20 characters from a 56-symbol alphabet without look-alikes, four groups of five, `crypto.getRandomValues` with rejection sampling), hashes it with the same PBKDF2 helper as every other company password, and passes only the hash to the internal mutation `provisionTenantWithHash`. That mutation re-checks the operator (`requireReadyOperator`), creates the company with `ssoAddonEnabled: false`, creates the owner (Admin, `tenants.ownerUserId`) and their `companyCredentials` row with `mustChangePassword: true`, and writes `platform.owner_temp_password_issued`. The plaintext is never a mutation argument, never in audit JSON, and never logged. It exists only in the action's memory and its return value. Convex does not log return values.
- The password is not "hashed through Better Auth". Company passwords already live on `companyCredentials` and not in a Better Auth credential account, because a Better Auth account is one per email for the whole deployment (see Entra SSO add-on and company password sign-in). The temp password follows that.
- Delivery: when `ITAM_EMAIL_API_KEY` and `ITAM_EMAIL_FROM` are set (and notifications are not in dry-run), the action emails the owner the sign-in URL, slug, and temporary password (`lib/tempPasswordEmail.ts`, the same Resend call as other notices). The operator then sees only "emailed". Otherwise, or if the send fails, the action returns the password and the operator portal shows it once, with a copy button and a "won't be shown again" warning. Closing the dialog drops it. `platform.owner_temp_password_delivery` records `{delivery, reason}` only.
- Outbound email (2026-11-06): Resend is set up on `mail.nidus.sh` (see "Email: Resend, password reset, invites"). With email configured, a new owner gets an invite link instead of a temporary password; the temporary password is now only the fallback when email is not configured or the send fails.
- **Reset owner temp password** (`platformConsole.resetOwnerTempPassword`, operator only) issues a new temp password for the active owner the same way: hash in the action, `setOwnerTempPassword` internal mutation (operator check, not the preview company, refused while password sign-in is off because SSO is configured, refused if the owner email belongs to another user's credential), `mustChangePassword: true`, audit without the password, same delivery rules. It does not change owner recovery.
- **Forced change.** While `companyCredentials.mustChangePassword` is set, `requireActor` (and so every `requirePermission` query and mutation) throws `PASSWORD_CHANGE_REQUIRED`, and `authz.getMyAccess` returns status `password_change_required` with no roles or permissions. The only way forward is `POST /api/auth/company/change-password` `{currentPassword, newPassword}` (in `companySignInPlugin`). It needs a session, verifies the current password outside Convex arguments, checks the policy (12–128 characters, not the email, different from the current one), hashes, and calls `commitPasswordChange`. That mutation compares the stored hash with the one that was verified (so a reset in between is not overwritten), stores the new hash, clears the flag, stamps `passwordSetAt`, and writes `auth.company_password_changed` `{wasTemporary}`. The flag clears only there. Wrong current passwords count in an attempt window keyed `company-password-change:{userId}` with the usual backoff. The endpoint works any time, not only after a temp password. `/company/sign-in` returns `mustChangePassword` so clients can route straight to the change screen. Other sessions are not revoked on change (follow-up).
- Web: the access gate renders a standalone "Choose a new password" screen instead of the app. Mobile: home redirects to `/change-password`; sign-in goes straight there when the response says so.
- **Set up SSO** is a separate operator dialog on the tenant page (`platformConsole.configureSso`: directory id, client id, secret), labelled as the paid add-on. It reuses the Administration → Entra save logic (`lib/entraSave.ts`), stamps `ssoAddonEnabled: true`, and audits `platform.sso_configured` (secret last four only). Once SSO is on and configured, password sign-in stops for the company, including the owner's (temporary) password, per the SSO-only decision above; the dialog says so. Non-SSO companies still do not see Group mappings or Entra in Administration (`adminSectionsForSso`).
- Public signup (`/start`, `tenants.provision`) is unchanged: the owner still chooses their own password there.

## Web UI

The web app uses shadcn/ui on Tailwind CSS v4, with the Radix base and the existing `new-york` registry style. Components live in `apps/web/src/components/ui`. `apps/web/components.json` points the CLI at `src/styles/app.css` and the `~` alias. The Nidus palette stays in that CSS file as OKLCH variables. A `.dark` class on `html` switches the same variables. The choice is `itam-theme` in local storage (`light`, `dark`, or `system`) and is applied before paint by a small script in the document head. Marketing, company sign-in, onboarding, the operator console, and the signed-in shell all expose that control. Platform and marketing do not read a company brand. The default mark is the nest SVG. A company logo still replaces it on that company’s shell and sign-in.

Company colors still come from `tenants.primaryColor` and `tenants.accentColor`. On the signed-in shell and on `/sign-in` once `tenants.previewBySlug` returns a company, those hex values are written onto the shadcn variables for that subtree: `--primary` and `--sidebar` from the primary color, `--ring` and `--sidebar-primary` from the accent. Foreground variables are chosen for WCAG AA (4.5:1). If neither near-black nor white text clears that bar, the fill is shifted only as far as needed. The default primary `#143531` is unchanged. The default accent `#1f8a7b` is darkened slightly where it is used as a text background, because the raw hex misses 4.5:1. Neutral surfaces (`--background`, `--card`, `--muted`, `--accent` hover) stay on the Nidus theme in light mode, so a company color does not repaint the whole page. Dark mode tints them slightly (see below). The saved hex in Convex is still the value the admin typed.

Brand-color fixes (2026-10-27): `--sidebar-primary` is both a fill and the brand-name text on `--sidebar`, so its fill is also shifted until it clears 4.5:1 against the sidebar (previously even the defaults measured 2.92:1 and white-on-white was 1:1). `--ring` and `--sidebar-ring` are no longer the raw accent: they are shifted until they clear 3:1 against both the light and the dark page (and, for the sidebar ring, the sidebar), so a light or dark accent cannot make focus indicators vanish. `--sidebar-accent` goes through the same readable-pair shift as the other fills. `brandCssVars` emits only the eleven brand variables; it never writes `--destructive`, `--background`, or other semantic/neutral variables, and urgent/open/gap status badges use the fixed `destructive` variant instead of the tenant-tinted `default` variant. Hex input is canonicalized to lowercase `#rrggbb` on both sides (`normalizeHexColor` in shared code, `requireColor` on Convex, and a normalized submit in the branding form), so shorthand the picker/preview accepts (`#abc`, `aabbcc`) persists instead of failing on save; an empty color on save resets to the Nidus default, and the form has an explicit Reset colors action. Saving branding still patches only name, brand name, and the two colors, so the logo is preserved (covered by `branding.test.ts`).

Dark tint and logo background (2026-11-03): in dark mode a company's neutral surfaces lean toward its accent hue. `darkTintCssVars` (`apps/web/src/lib/brand-theme.ts`) keeps the default dark lightness of each surface (background, card, popover, secondary, muted, accent hover and their foregrounds), takes the hue from the accent, and caps chroma low (at most about 0.035 in OKLCH). Accents with chroma under 0.03 (grays) get no tint, and the full tint is reached at 0.1. Text pairs are tested at 4.5:1 or better. The values are emitted as `--tint-*` variables, and only `.dark .brand-tint` maps them onto the semantic variables, so light mode and the default Nidus dark theme (no company) are unchanged. `useCompanyTheme` also mirrors the company variables and the `brand-tint` class onto `html` while the shell or a branded sign-in is mounted, so the body and portaled dialogs and menus match. They are removed on unmount. Borders, inputs and the sidebar (still the company primary) are not tinted. Logos get an optional fill: `tenants.logoBackgroundColor`, which is unset by default and means transparent. It is set through `tenants.setLogoBackground` (`admin.access`), accepts only `#rgb` or `#rrggbb` (stored as lowercase `#rrggbb`; `null` clears it) and is audited as `admin.logo_background_updated`. `CompanyLogo` paints it behind the logo in the sidebar, on sign-in and in the operator tenant view. There is one logo slot, so there is one background. The mobile app does not show company logos, so it is unaffected.

Logo color suggestions (2026-11-03): Administration → Branding shows "Suggested from your logo" once a logo is uploaded (otherwise the hint "Upload a logo to get color suggestions"). Everything runs in the browser and nothing is saved until **Save branding**. Apply only fills the primary and accent fields, so the live preview updates and the manual pickers keep working.
- Pixels: `apps/web/src/lib/logo-pixels.ts` fetches the logo URL with `credentials: "omit"`, makes a blob, decodes it with `createImageBitmap` (an `<img>` on an object URL for SVG or when that fails), and draws it into a 96 px canvas. A same-origin blob never taints the canvas. If any step fails, the card shows a friendly message instead of suggestions.
- Extraction: `apps/web/src/lib/logo-colors.ts` is pure and unit-tested (`logo-colors.test.ts`).
  - It skips pixels with alpha below 128 and near-white pixels (OKLCH L ≥ 0.94, C < 0.06).
  - It drops gray pixels (C < 0.04) unless colorful pixels are under 8% of opaque ones, in which case the logo is treated as monochrome.
  - It runs a deterministic median cut over a 5-bit histogram, merges clusters closer than 0.07 in OKLab, and drops clusters under 3%. The result is independent of pixel order.
- Suggestions: 3 or 4 pairs. For a colorful logo: "Deep {hue}", "{hue} + {second hue}" or "Bold {hue}", and "Charcoal + {hue}". For a monochrome logo: ink plus amber, blue or gray accents.
  - Each pair goes through `brandCssVars` until it is stable, so the hexes shown and applied are exactly the rendered `--primary` and `--sidebar-primary`. Lightness moves only as far as AA needs.
  - The AA badge means: primary text ≥ 4.5, sidebar accent text ≥ 4.5, accent on primary ≥ 4.5, and the accent ring ≥ 3 on the light page and on the accent-tinted dark page (`darkSurfaces`).
  - Accents are often lighter than the logo color because they must read on the dark sidebar.
- Logo background: if the logo's own colors contrast under 1.6 with its tile (light #ffffff, dark #18181b; both when the tile is transparent), the card offers a tile color. Use background fills the logo background field, and **Save logo background** still saves it.

Forms stay on the existing submit handlers and `Field` layout. They are not rewritten onto react-hook-form. Selects that used an empty option use a sentinel inside the Radix select, because a Radix item value cannot be `""`. Required selects that can no longer use native constraint validation disable the submit control until a value is chosen. The signature canvas, QR markup, and scan-label text stay as they are.

## Analytics (PostHog)

The web app (`apps/web`) may send explicit product analytics to PostHog via `posthog-js`. The mobile app sends none. Analytics is off unless a build sets `VITE_POSTHOG_KEY` (`VITE_POSTHOG_HOST` defaults to `https://us.i.posthog.com`); without the key, every helper in `apps/web/src/lib/analytics.ts` is a complete no-op, and builds, tests, and local development need no key and make no analytics network calls. Initialization happens only in the browser, in an effect, never at module top level, so server and Cloudflare Worker rendering never load the SDK.

Privacy rules, enforced by the single allow-list helper `track()` in `apps/web/src/lib/analytics.ts`:

- Autocapture is off, session recording is off, and Do Not Track is respected (`respect_dnt` plus an explicit check). Only manual `$pageview` events on route changes (pathname only, query and hash stripped) and the allow-listed events are ever sent: `signup_started`, `signup_completed` (only `ssoAddon: boolean`), `sign_in_succeeded` (only `method: "password" | "microsoft" | "passkey"`), `asset_created`, and `user_added`. Unknown events throw; unlisted properties are stripped; invalid values fail closed and are not sent.
- People are identified by the opaque Nidus user id only — never email or display name — with `person_profiles: "identified_only"`. The only tenant value sent is the company slug as the `company` group key (plus the `ssoAddon` boolean where noted). Asset names, serial numbers, tags, end-user emails, and free text are never event properties. Form field values are never captured.
- The platform operator console (`/platform` and everything under it) is never tracked: initialization, pageviews, events, and identify all no-op there. Operator (passkey/TOTP) sign-in is therefore never reported as a customer `sign_in_succeeded`.
- Customer sign-in success is reported only from the company sign-in page (password form and Microsoft button). Owner-recovery and localhost-preview sign-ins are not reported. Signup is reported from `/start` on submit (`signup_started`) and on successful provisioning (`signup_completed`).

## Labels and scanning

- `scanValueForField` unwraps `SKU:`/`LOC:` for their own field and refuses them elsewhere. Barcode types a camera scanner should read: `qr`, `code128`, `code39`, `ean13`, `ean8`, `upc_a`, `upc_e`, `datamatrix`, `pdf417` (`SCAN_BARCODE_TYPES` in `packages/shared/src/scan.ts`).
- `normalizeScanCode` is shared and pure. The client runs it before lookup and Convex `identifyInCompany` runs it again, so a keyboard-wedge or typed code gets the same treatment. Codes longer than 80 characters are rejected.
- Repeat reads: `gateScan` reports a code once while it stays in view and again after it has been out of view for `SCAN_REPEAT_GAP_MS` (2 s), or immediately after **Scan again**. A different code is reported right away. This lets Counts scan the same SKU for each unit without a camera held still adding dozens.
- Labels are generated in shared code (`packages/shared/src/labelPrint.ts`) as one HTML document with one label per page (two for 30333) and an `@page` rule of the exact label size with zero margin. The QR is an inline SVG from `uqr`. Only payloads matching `/^[A-Za-z0-9:._/-]{1,80}$/` are encoded; every text field is HTML-escaped. Sizes, laid out landscape with the QR on the left:

  | Stock | Dymo size | Page |
  | --- | --- | --- |
  | 30334 (default) | 2-1/4" x 1-1/4" | 2.25in x 1.25in |
  | 30336 | 1" x 2-1/8" | 2.125in x 1in |
  | 30252 | 1-1/8" x 3-1/2" | 3.5in x 1.125in |
  | 30347 | 1" x 1-1/2" | 1.5in x 1in |
  | 30333 (2-up) | 1/2" x 1" | 1in x 1in, 2 labels |

- Dymo 30333 (Extra Small, 2-up) is a pair of 1" x 1/2" (25.4 x 12.7 mm) labels side by side on the roll. The Dymo driver's 30333 paper is the 1" x 1" pair, so the sheet uses `@page 1in 1in` with two 0.5in columns. `labelPageInches` and `labelsPerPage` give the page, and `labelSizePoints` returns the page (72 x 72 pt) for native print APIs.
- 30333 pairs (2026-11-03): each page holds one item as two different labels, so 30333 is `paired` (`isPairedLabelSize`).
  - Label 1 is the QR alone, centred. It is the label height minus padding (0.43in, 129 dots at 300 dpi), with a 2-module quiet zone and ECC M.
  - Label 2 is the name in semibold sans, with the tag or code in monospace bold under it.
  - The name size comes from `fitPairName`: the largest size from 11 pt down to 5.5 pt whose greedy word wrap (`wrapLabelText`) fits in at most 3 lines above a one-line code (up to 6.5 pt). A name still too long at 5.5 pt is cut to 3 lines with an ellipsis, with CSS `line-clamp: 3` as a backstop.
  - With no name, the code alone is shown at up to 12 pt over at most 2 lines.
  - Both labels use the same landscape 1in x 0.5in box and the same -90deg rotation, so both read the same way once peeled. On the roll the QR label comes first and the name label second.
  - Copies N print N pairs (N pages). `count` is physical labels (2 per page), and `labelSheetCounts` gives pages and labels for the dialog's "Prints N pages (M labels)" line.
  - The 500 limit counts pairs, so up to 1,000 stickers.
  - The brand line is dropped. The old compact QR-plus-code layout (`compactCodePt`) stays exported but 30333 no longer uses it.
- 30333 tests:
  - Pair composition and order across copies.
  - QR at 5 or more dots per module for a normal tag and 3 or more for the 80-character worst case.
  - `labelQrDecode.test.ts` rasterises each size's QR at 300 dpi and decodes it with `zxing-wasm` (a dev dependency of `packages/convex`), including the 80-character worst cases on 30333.
  - Name fit by estimate. It was also checked in Chrome at 300 dpi (no clipping for 1-, 2-, and 3-line names and the truncated case).
  - The web dialog preview shows both halves, QR on top and name below, as peeled. It is not verified on a physical LabelWriter.

- Web printing prints that document from a hidden iframe with `window.print()`. Browsers do not let a page choose the printer or paper, so the user picks the Dymo driver, the matching paper size, margins None, scale 100%, and turns off fit to page. Copies (up to 50 per label, 500 per sheet) print as separate pages, or as whole QR + name pairs on 30333.
- No cloud print service. Nothing leaves the device except through the OS print or share sheet, or to DYMO Connect on the same computer (see "Direct printing with DYMO Connect" below, which replaced the earlier "no Dymo web service" rule on 2026-11-08).

## Photos

- One attachment kind, `photo`, covers what used to be called condition photos. The UI says **Photos**, **Take photo**, and **Choose from library**.
- `assets.previewAttachmentId` is optional, so existing assets need no migration. `attachments.setPreview` uses the same permissions (`assets.write`, `inventory.write`, or `assets.assign`), company check, and audit trail as `attachments.record`, and writes `catalog.attachment_preview_set`. It accepts only a `photo` attachment owned by the same asset in the same company.
- The preview resolves in one place (`convex/lib/photos.ts`): the chosen photo if it still belongs to the asset, otherwise the newest photo, otherwise none. `attachments.listForOwner` returns newest first with `isPreview` on each row, and includes a chosen preview even when it is older than the newest 20. `assets.get` returns `previewPhotoUrl`.
- The browser resizes to 1600 px on the long edge, JPEG 0.8, before upload. Uploads are not queued offline.
- There is no delete or replace API, so the gallery cannot remove a photo. The asset list and scan results do not show thumbnails yet; that would cost a storage URL per row.

## Offline counts and count photos

- Offline count sync is batched at 40 lines (`planCountSyncBatches`, `runCountSyncBatches` in `packages/shared/src/offlineCount.ts`). Batch keys are `{sessionKey}:{firstLineKey}:{count}`, so a resent batch has the same key, and the server dedupes on `clientLineKey` per session. The draft records `syncedLineKeys` after each batch and is saved before the next, which makes sync resumable. Synced lines are locked so the client never disagrees with the server about a sent line. The web offline count uses these functions.
- `counts.sync` keeps the session's location when a later batch omits it, so discrepancies from later batches carry the location.
- Count photos attach to `countLines` through the existing attachments API (owner table `countLines`). They are taken after sync because a line needs a server id; there is no offline photo queue. `counts.reviewLines` lists the whole session for review, discrepancies first, capped at 200 rows (`truncated` is returned).

## Marketing site and SEO

- The marketing site is ten SSR pages on the apex only, and `apexOnly` (`apps/web/src/lib/marketing-route.ts`) redirects them on a company host (to its sign-in) or the platform host (to `/platform`). Positioning: Nidus is a platform for IT teams that starts with asset and inventory management. Tagline "Built by IT, for IT".
- Copy states only what the product does today. No customer names, logos, testimonials, or prices. Pricing is "Contact us", with Microsoft Entra SSO as a paid add-on and email and password as the default sign-in. Mock UI on the pages uses made-up sample records.
- Every page gets its title, description, canonical, Open Graph, and Twitter tags from `marketingHead()` (`apps/web/src/lib/seo-head.ts`). JSON-LD: Organization, WebSite, and SoftwareApplication on `/`; BreadcrumbList on every other page; FAQPage where a page shows an FAQ. One static `og-image.png` (1200x630) serves all pages.
- Indexing: only apex marketing paths are indexable (`shouldIndex` in `seo.ts`). Everything else, including every company and platform host, `/platform`, `/sign-in`, `/start`, and app shells, sends `X-Robots-Tag: noindex, nofollow`. `robots.txt` disallows everything on non-apex hosts, and `sitemap.xml` returns 404 there. Unknown paths return a real 404 status.
- "Request access" is a `mailto:` to `CONTACT_EMAIL` (`hello@nidus.sh`). There is no form backend and nothing is stored. The mailbox (for example through Cloudflare Email Routing) has to exist before launch.
- PostHog is unchanged.

## Display names

- Anyone signed in can change their own name on the **Profile** page (user menu → Profile). Company admins (`admin.access`) rename people on Administration → Users, including SSO companies. Operators rename company people from the tenant **People** tab and rename themselves from the console header. Every change writes an audit event: `user.display_name_changed`, `company_user.display_name_changed`, `platform.tenant_user_display_name_changed`, or `platform.operator_display_name_changed`.
- Rules (`checkDisplayName` in `@itam/shared`, enforced on the server): trimmed, 1 to 100 characters, no control or bidi override characters.
- The change updates `users.displayName` and the Better Auth `user.name`. The Better Auth name is skipped when that login also belongs to another Nidus user, so one person's edit cannot rename them in another company.
- Entra keeps sending its name, stored in `users.directoryDisplayName`. Once a name is set in Nidus (`users.displayNameEditedAt`), sign-in and directory sync keep it. **Use Microsoft name** clears the edit and goes back to the directory name. Both fields are optional; no migration.

## Favicons

- Default set in `apps/web/public`: `favicon.svg` (simplified small mark: thicker arcs, no faint inner arc, bigger dot; a `prefers-color-scheme: dark` rule lightens the tile and adds an edge so it shows on dark tab strips), `favicon.ico` (PNG-in-ICO, 16/32/48), `favicon-32.png`, `apple-touch-icon.png` (180, full bleed, full mark), `android-chrome-192.png`, `android-chrome-512.png` and `android-chrome-maskable-512.png` (full mark) in the web app manifest (see PWA). `icon-192.png`/`icon-512.png` were replaced; JSON-LD `logo` now points at `android-chrome-512.png`. The full mark stays in `brand-mark.tsx` and the large PNGs. These are static files served by the Workers asset binding, and `robots.txt` does not disallow them (tested in `favicon.test.ts`).
- Company favicon: Administration → Branding → Favicon. PNG, SVG or ICO, up to 256 KB (`checkFaviconFile` in `@itam/shared`). The server re-checks the stored file's type and size and deletes a rejected upload (`setFavicon` returns `{ ok: false }` instead of throwing so the delete is kept). Optional fields on `tenants`: `faviconStorageId`, `faviconBackgroundColor`, `faviconUseLogo` (unset means on); no migration. Audit events: `admin.favicon_updated`, `admin.favicon_removed`, `admin.favicon_options_updated`.
- Order: uploaded favicon, then the logo when "Use the logo" is on, then the Nidus icon. A background color puts the icon on a rounded tile (22% radius, 12% padding), built on our side as an SVG.
- Serving: `/company-icon/<slug>` (same origin, `tenants.iconBySlug` public query; active companies only) redirects to the stored file, returns the SVG tile, or redirects to the default icon. `?touch=1` is the apple-touch-icon: the stored PNG, or the default touch icon for SVG/ICO. The root `head` emits these links on company hosts, so the first server render already points at the company icon; marketing, apex and platform hosts get the default set. `useCompanyFavicon` (app shell and sign-in) adds a `?v=` version so changes show without a reload, covers `?company=` previews and `local-preview`, and restores the previous links on unmount.
- Limits: Safari does not render SVG tab icons, so the tile and SVG uploads may fall back there; the touch icon never gets the tile; upload content type comes from the browser and is checked against the allowlist only (no content sniffing), same as logos. Logo uploads still have no server-side type or size check.

## Intune asset names

- An asset created from Intune (approve or auto-approve) is named after the Intune `deviceName`, trimmed (for example `LT-KROFNRKAN`). If that is blank: `managedDeviceName`, then "model serial", then "Unnamed device". The user's name is never used. Names are cut to 120 characters (`discoveredAssetName`).
- New optional field `assets.discoveryName` stores the name discovery set (no migration). On a later Intune sync, the asset is renamed only when its name still equals `discoveryName` and the new name is a real device name (not a fallback). The rename also updates `searchText` and writes `discovery.asset_renamed`. A name edited in Nidus, an asset made by hand, or an asset created before this change (no `discoveryName`) is never renamed; the candidate's `asset_field:name` difference still shows.
- Datto naming is unchanged.

## Asset tags: editable, the QR is the tag

- The QR on an asset label holds exactly the asset tag (`assetLabelPayload(tag)`), on the Dymo label and the on-screen label. No prefix or URL, so the scan matches the tag a person reads. Location and stock labels keep their `LOC:` and `SKU:` prefixes.
- Tags stay canonical capitals: trimmed, whitespace becomes `-`, letters, digits and `. _ / -`, 40 characters max (`ASSET_TAG_MAX`). `lt-krofnrkan` is stored and encoded as `LT-KROFNRKAN`. Storing one case makes the per-company uniqueness case-insensitive with the existing `by_company_and_tag` index, and scanning already uppercases, so old labels keep working.
- People with `assets.write` can change a tag on the asset detail page (`assets.updateTag`). It is rejected when blank, too long, with other characters, or when another asset in the company holds it now or held it before (`CONFLICT`, naming that asset). Archived assets must be restored first; assigned assets can be retagged. Each change writes `asset.tag_changed` with the old and new tag. The full catalog edit (`assets.update`) goes through the same path.
- The old tag goes into `assetTagAliases` (company, asset, tag, when, who). Scan, tag lookup, search, Freshdesk ticket links, support linking and discovery linking all fall back to an alias, so labels printed before the change still open the asset. An alias reserves its tag against other assets; the asset itself can take an old tag back (the alias is removed and the replaced tag becomes the alias). Permanent delete and company purge remove aliases. The detail page lists the old tags that still scan.
- An asset created from Intune (approve or auto-approve) without a typed tag gets the device name as its tag, using the same chain as the asset name: `deviceName`, then `managedDeviceName`, then "model serial". The name is mapped into the tag alphabet (accents stripped, other runs become `-`, capitals, cut to 40). If it is taken (current or old tag), `-2`, `-3`… is added, still within 40 characters. With no usable name the generated `INT-<serial>` tag is used as before. The asset name stays the device name as typed in Intune.
- A tag is only chosen when the asset is created. Intune resync renames an untouched asset (see above) but never changes its tag, because a tag change would orphan printed labels. Datto (`DAT-<serial>`) and hand-made assets are unchanged.

## Dymo labels: QR and name only

- Labels print only the QR code and the asset name. No tag line, no brand line, no other text. With no name, the tag/code prints instead. The QR payload is the tag (see above).
- 30333 (two labels per pair): label 1 is the QR, label 2 is the name. Other sizes put the name beside the QR.
- The name size is fitted on our side (`fitLabelText`) from an estimated per-glyph width: whole words first, then breaks after hyphens (as browsers break), then mid-word, up to 3 lines, then cut with "…". `LT-KROFNRKAN` fits on one line on 30333, 30334, 30336 and 30252; on 30347 it breaks after `LT-`.
- The `brand` print input is deprecated and ignored. Not yet tested on a real LabelWriter.
- Name margins (2026-11-08): the name keeps `textEndPad` from the label's end, more than the general `pad`. That is 0.1in beside the QR on one-across stock, and 0.07in at both ends of the 30333 name label, where the name is also centred. Before, it came within 0.06in (0.035in on 30333) of the die cut, closer than the QR's ink. On 30333, `LT-KROFNRKAN` now fits at 6.75 pt instead of 7.

## Permanent asset delete

- The web asset page has **Delete permanently** with a confirmation dialog. It calls `assets.purge`. Mobile has no delete; it stays web-only.
- Permission: `assets.archive` (Admin, Manager). No new permission, so no role reseed. A Tech or Viewer cannot delete.
- The platform tenet `catalog.softArchiveOnly` still applies and is **on by default**. While it is on, the button is disabled and the page says so. An operator turns it off globally or per company from Tenets. Archive is unchanged.
- An assigned asset (or one with an active assignment) cannot be deleted. Return it first.
- Hard delete, not soft. Removed: the asset, its serials, photos and other attachments (and their storage files), transfers, custody assignments with their acknowledgments, Freshdesk ticket links, and reliability reviews. Kept as history, with a dangling asset id that readers already show as empty: audit events, discovery approvals, count lines, and discrepancies. Tickets stay. More than 400 rows in any one dependent table blocks the delete ("archive it instead") so it never half-runs. The mutation is one transaction.
- Audit: `asset.deleted` with tag, name, status, who deleted it, and counts of what was removed. Each released discovery device also gets `discovery.returned_after_delete`.
- Discovery: every source record linked to the asset (Intune or Datto) is unlinked, and every candidate approved into or proposed for it returns to `pending` (or `conflict` if its other flags still need a person), with no proposed asset and `asset_field:` flags cleared. It is not `ignored`, so a sync updates it normally. A person-ignored candidate that only proposed the asset stays ignored; only the dead proposal is dropped.
- New optional candidate fields `requiresReview` and `assetDeletedAt` (no migration). Auto-approve (human approval off) skips a candidate with `requiresReview`, so a deleted asset is never recreated without a person. Approving it clears the flag. Ignoring keeps it, so reopening still needs a person. Discovery shows "Asset deleted · needs review".
- A device that was already missing from its source when the asset was deleted is shown only under Absent, not New. When a sync sees it again it moves to New, still needing review.

## PWA (installable web app)

- The web app is the phone app until the native iOS app ships.
- Manifest: `/manifest.webmanifest` is a server route (`lib/manifest-response.ts`, built by `buildManifest` in `lib/pwa-manifest.ts`), one per host, `Cache-Control: public, max-age=300`. Apex: "Nidus", start `/dashboard`. Platform host: "Nidus Platform", start `/platform`, no shortcuts. Company subdomain: `<brand> · Nidus`, short name ≤ 12 characters, `theme_color` = company primary color, shortcuts Scan / Assets / Discovery (each page still checks permissions). `display: standalone`, `scope` and `id` `/`. The old static `public/site.webmanifest` is gone; `/site.webmanifest` is now the same route so existing installs keep working.
- Icons: default PNGs (192, 512, maskable 512) plus the SVG mark. A company with an icon gets `/company-icon/<slug>?manifest=any|maskable[&bg=]` 512 SVG tiles (maskable: opaque, 22% padding for the safe zone, background = favicon background, else primary color, else white). No icon, or a non-image, redirects to the default PNG.
- Service worker: `public/sw.js`, plain JS, registered only in production builds (`lib/pwa-client.ts`; dev unregisters any old worker). The build stamps `__NIDUS_SW_VERSION__` with a hash of the bundle file names, the worker source, and `offline.html` (`sw-version-plugin.ts`), so a change to any of them ships a new worker and fresh caches. `public/_headers` serves `/sw.js` and `/offline.html` with `no-cache`.
- Cached: `/offline.html` and the default icons (precached), hashed `/assets/*` files with no query string (cache-first, 120 entries max), Google Fonts (stale-while-revalidate). Only plain 200 responses without `no-store`, `private`, or `Set-Cookie`.
- Never cached (the worker does not touch them): page HTML (server-rendered with the signed-in person's data; navigations are network-first with navigation preload, `/offline.html` only when the network fails), `/api/*` including `/api/auth/*` and OAuth callbacks, `/_serverFn` and `/_server`, `/platform/api/`, `/company-icon/`, the manifest, `robots.txt`, any non-GET or range request, and every other origin (Convex, PostHog, storage). No offline data or offline writes; the app needs the network.
- Offline page and Cloudflare: static assets answer `/offline.html` with a 307 to `/offline` (default `html_handling`). A redirected response cannot answer a navigation (Chrome shows `ERR_FAILED`), so the worker fetches the precache list itself and stores a plain copy (`unredirect` in `sw.js`, covered by `sw.test.ts`). `_headers` sets `no-cache` on both paths.
- Updates: a new worker installs in the background and waits. The app checks for one hourly and when it comes back to the foreground. When one is waiting, a toast says "A new version of Nidus is ready" with **Reload** (posts `SKIP_WAITING`, reloads on `controllerchange`). Otherwise it takes over the next time every tab is closed. Activate deletes old `nidus-*` caches.
- Install: Chromium's prompt is kept and offered from the user menu (**Install app**) and a dismissible banner on phones. iPhone/iPad Safari gets a Share → Add to Home Screen dialog instead. Hidden when already installed.
- Head: `viewport-fit=cover`, `apple-mobile-web-app-capable`, status bar style `default` (not translucent, so content never sits under the status bar), `apple-mobile-web-app-title` (company brand name in the shell). `theme-color` follows the page: light/dark from the theme script before paint, then the shell's computed background (so dark-mode accent tint shows) via `useThemeColorSync`.
- Mobile: bottom tab bar under `md` (Dashboard, Assets, Scan, then the first of Inventory/Discovery/People/Support/Reports the role can see, plus **More** for the full sidebar; built from `visibleNavItems`, so no permission changes). Hidden while typing. Safe-area padding on the top bar, content, sheets, toasts and tab bar. Touch targets ≥ 44px on coarse pointers (`pointer-coarse:` sizes on buttons, inputs, selects, tabs, menu items; larger hit areas on checkboxes and switches). Tables turn into labelled cards below `md` (`<Table stack={false}>` opts out). Dialogs fit the viewport and scroll. The asset create form folds behind **New asset** on phones.
- Mobile pass 2 (2026-11-07):
  - Brand text: `--primary` is a fill and one value for both modes, so a dark company primary vanished as text in dark mode (the active phone tab was the hardest to read). `brandCssVars` now also emits `--brand-text-light`/`--brand-text-dark` (the primary shifted to clear AA on light and dark surfaces), read through `--brand-text` / `text-brand`. Use `text-brand`, not `text-primary`, for brand-colored text in the app. Active phone tabs use `text-foreground` on a `bg-brand/20` pill.
  - Phone list cards (`table[data-stack]`): the first labelled cell is the card title, other labelled cells sit in a two-column grid (label over value), cells with form controls and unlabelled action cells span the full width, and a lone chevron sits in the top-right corner. Because the rules are unlayered, columns hidden on narrow desktop tables (`hidden lg:table-cell`) still show on the card. The `TableFrame` border is dropped on phones (cards have their own).
  - Back button: on detail pages (`mobileBackTarget` in `lib/navigation.ts`, e.g. an asset, New asset) the phone top bar shows Back instead of the menu. It goes back in history when there is in-app history, else to the list, because an installed app has no browser back button and pages are often opened from a scan or link.
  - Scan is a raised, filled button in the middle of the tab bar.
  - iOS: text fields stay at 16px or larger (`@supports (-webkit-touch-callout: none)`), so focusing search or a compact filter no longer zooms the page. No tap highlight, no long-press link preview on the tab bar. The nav sheet pads for the safe area (home indicator).
  - Manifest: `launch_handler.client_mode` `["navigate-existing", "auto"]` reuses the open app window, and `handle_links: "preferred"` opens in-scope links in the installed app where supported (Chromium).
- Scan (`/scan`, needs `assets.read` or `inventory.read`, same as `scan.identify`): camera via `getUserMedia` (rear camera, starts on tap, or right away if already allowed; stops when hidden or left; nothing is recorded or uploaded). Decoding uses the browser `BarcodeDetector` where present, else lazy-loads `zxing-wasm` (reader build, wasm self-hosted under `/assets/`, never a CDN). Same normalization and repeat gate as mobile (`normalizeScanCode`, `gateScan`). Typed or keyboard-wedge scanner input works too. Results link to the asset, Inventory, or Locations.
- Limits: iOS has no install prompt, keeps a separate storage (and sign-in) for the home-screen app, and uses `apple-touch-icon` (PNG) rather than manifest SVG icons, so company SVG tiles only show on Android/desktop. Safari does not show SVG favicons. Camera needs HTTPS (or localhost). No push notifications and no offline data yet.

## Directory people sync

- Source: Microsoft Graph `/v1.0/users/delta` with the company's own Entra SSO app registration (client credentials). Needs the **application** permission `User.Read.All` with admin consent. Sign-in never depends on it; a failed sync only shows on the status card.
- Storage: `directoryPeople` (one row per Entra object per company, everyone in the directory, signed in or not), `directorySyncRuns` (one row per run), `directorySettings` (per company; a missing row means every toggle is on). The `users` table is unchanged; a person is linked to a `users` row by Entra object id only (on sync and on sign-in), and directory department/job title are mirrored onto that user. `people.list` (assign picker) is unchanged.
- Engine: one Graph page per action. Each page is saved with its `@odata.nextLink` before the next action is scheduled, so a crash or failure resumes from the last saved page. A lease (`leaseId` + `leaseUntil`, 10 min) allows one run per company; a stale lease holder cannot write. The final `@odata.deltaLink` is kept; the next run is a delta run. 410 / `syncStateNotFound` restarts the run as a full sync. 429 waits for `Retry-After` (default 30 s, max 10 min, 20 tries per run). 401 → auth, 403 → permission (actionable message naming `User.Read.All` and admin consent); both stop the run and keep the resume point.
- Schedule: hourly cron (`directory people sync`) for every active company with the SSO add-on configured and sync on; **Sync now** on Administration → Entra (audited).
- Cost center: delta does not return `employeeOrgData`, so cost center and division are read with `$batch` (20 users per request) for each page. Standard field, on by default.
- Departures: `@removed` → `departed`, `accountEnabled=false` → `disabled`. A full run also marks anyone not seen as departed (delta runs do not). Rows are never deleted. If the linked user still holds active assignments, `departedWithAssets` is set, a badge shows, and an audit event is written. No return request is created automatically.
- Toggles (per company, all on by default, Admin only, audited): sync, include guests, sync cost center, allow editing.
  - Guests off: guests stay stored with `excluded=true` and are hidden everywhere (list, search, export, detail, counts). On again restores them. No refetch.
  - Cost center off: not fetched, cleared from rows, hidden in UI/export; edits refused. On again requests a full resync on the next run.
  - Editing off: everyone is read-only; existing edits stay in effect and remain visible.
- Edits (`people.write`: Admin + Manager): name, job title, department, office, cost center, manager. Stored as overrides with editor and time; the top-level field is the effective value, `directoryValues` keeps the latest directory value, and syncs update only `directoryValues` for edited fields. UI shows "Edited · Reset to directory value". Edit and reset are audited.
- List: paginated (50, up to 100 per page), name search (search index), filters department / cost center / status / type. Companies with no synced people still see the old account list. CSV export is Admin-only, capped at 5,000 rows, with formula-leading cells neutralized.
- Test/preview: `ITAM_DIRECTORY_FAKE=fixtures|forbidden`, or the localhost preview bypass, uses a deterministic fake directory of 320 people (8 departments, guests, disabled accounts) instead of Graph.
- Limits: a property Graph clears to null in a delta page is kept, not cleared (delta omits unchanged properties and Graph does not distinguish). No asset or stock linking to directory people yet. Manager edits pick from synced people only.

## What this milestone does not do

- CI/CD for prod is drafted in `.github/workflows/deploy.yml` (branch `ci/auto-deploy` until merged). See **GitHub Actions prod deploy** below. §14’s broader CI strategy (PR checks on every branch, staging) is still open.
- No live Teams or alert email unless that provider is configured. Acknowledgment email is sent only when `ITAM_EMAIL_API_KEY` and `ITAM_EMAIL_FROM` are set. Otherwise the row stays `not_configured`. Alert email uses the same two variables. Teams alerts use the company webhook. `ITAM_NOTIFY_DRY_RUN=fixtures`, or the localhost preview bypass, keeps those calls off and still writes the in-app alert. `ITAM_NOTIFY_DRY_RUN=fail` records a failed delivery without a network call. Intune and Datto sync runs when that company’s connector is enabled. Freshdesk sync and the new-ticket webhook run when that company’s connector is enabled. `ITAM_LOCAL_DEV_BYPASS`, or `ITAM_DISCOVERY_DRY_RUN=fixtures`, fills the discovery queue with sample devices and does not call Graph or Datto. `ITAM_DISCOVERY_DRY_RUN=fail` records a visible discovery failure without a network call. `ITAM_FRESHDESK_DRY_RUN=fixtures`, or the localhost preview bypass, loads sample tickets and does not call Freshdesk. `ITAM_FRESHDESK_DRY_RUN=fail` records a visible Freshdesk failure without a network call. A sample replay may add a missing tag link. It does not rewrite the stored ticket. Reports are on demand. There is no emailed report schedule and no currency conversion.
- No automatic asset create, retire, archive, or custody assignment while platform tenets are unset. Those switches default to the rules above. An operator can turn a switch off from `/platform/settings`; the change is audited and then enforced. Discovery approval remains the path from a source device to an asset until that tenet is changed. Intune primary user stays a suggestion until IT submits the assignment, unless the operator turns the suggestion-only switch off. A Freshdesk review leaves the asset as it is unless the operator allows a review to set status `retired`.
- No pagination cursors and no location-scope enforcement.
- §14 still has the legal signature format open. Stored evidence is `typed_name_v1` or `drawn_stroke_v1`.

## Sign-in company param is optional (2026-11-03)
`/sign-in`'s `validateSearch` no longer defaults `company` to `""`. The default made the router canonicalize a bare `/sign-in` to `/sign-in?company=` with a 307, which on a company host landed on a blank-company URL. Now `company` is only present when non-empty; the page's starting slug comes from `initialSignInCompany` (explicit param, else the company host). A bare `/sign-in` on `peopleinc.nidus.sh` renders directly (200, no hop) with the slug filled; the apex renders an empty, editable field with no stray `?company=`. Sign-in links and redirects omit `company` instead of passing `""`.

### Directory sync Graph errors (2026-11-04)

Directory Graph failures keep Microsoft's `error.code`/`error.message` (trimmed to 200 chars) and, for 401/403, the `WWW-Authenticate` header (any JWT redacted), in the run error shown on the status card and in a `console.warn` for Convex logs. The 401 text no longer blames the client secret (the token step already succeeded); it points at the User.Read.All Application permission. 403 still maps to the permission state. If the first `/users/delta` page answers 400/401 while `$select` includes `manager`, the sync retries once without `manager`; `managerEntraId` then stays empty (no separate manager fetch yet).

### People search by email; hide unlicensed people (2026-11-04)

People search now uses the `search_text` index (it replaces `search_name`) on a new `searchText` field. The field holds the lowercased display name, mail and UPN, plus the same values with punctuation turned into spaces, so a typed full or partial address matches no matter the case. Paging still uses the search cursor. Directory sync now reads `assignedLicenses` and stores `hasLicense` (true when the person has at least one SKU). A missing or unknown value counts as licensed, so nobody disappears before the resync finishes. Each company has a new setting, "Hide unlicensed people". It defaults to ON, is toggled on the Entra directory card, and every change is audit-logged like the other directory settings. When it is on, the default People list hides people where `hasLicense === false`. A search always includes them, and the "Show hidden" switch or the "N hidden — show" notice reveals them. Hidden people carry an "Unlicensed" badge, and the status card shows an "Unlicensed hidden" count. CSV export uses the same visibility as the list. It is still Admin-only and formula-safe, and it adds a "Licensed" column. `directorySettings.dataVersion` (currently 2) makes each existing company do one full resync to pick up licenses, and schedules a sweep that backfills `searchText`. The sweep waits, rescheduling itself every 30s, while a sync run holds a live lease, so it can't hit write conflicts with that run. The manager-less retry from PR #43 is unchanged.

### Personal dashboard colors (2026-11-04)

Each company user can pick their own primary and accent color ("My colors" on the Profile page, web only). Stored in `userAppearance` (one row per user, scoped by `tenantId`), each color optional; `profile.setMyAppearance` writes only the caller's own row (`requireActor`, no permission), validates hex, and deletes the row when both are `null`. On save, a color equal to the company's is stored as `null` so the user keeps following the company for that color. Effective colors = user override per color, else the company branding (`effectiveColors` in `brand-theme.ts`), so new accounts and anyone after "Reset to company default" follow later admin branding changes. `authz.getMyAccess` returns `appearance` next to `company`; because the `_app` server render already fetches `getMyAccess`, the user's colors are in the first server-rendered shell (same no-flash path as company branding). The same `companyThemeVars` (WCAG-adjusted fills, focus ring, dark-mode tint toward the accent) applies, so any hex stays readable in light and dark; accent swatches come from `accentSuggestions(primary)`. While the draft differs from what is saved, the whole app previews it live; leaving the page drops an unsaved preview. The sign-in page, favicon, and PWA manifest keep the company branding. No audit event (personal preference).


## GitHub Actions prod deploy (2026-11-05)

Pushing (or merging) to `main` runs `.github/workflows/deploy.yml` when `apps/web/**`, `packages/convex/**`, `packages/shared/**`, the lockfile/workspace roots, or the workflow file itself change. `workflow_dispatch` can run it by hand. Concurrency group `deploy-prod` with `cancel-in-progress: false` so overlapping deploys queue instead of canceling a live deploy. Order: typecheck+tests (shared/convex/web only; **not** `apps/ios/`) → Convex prod → Cloudflare Worker `itam-web` → curl smoke of `https://nidus.sh` and `https://nidus.sh/sw.js`.

**Target:** Convex production deployment `tangible-hummingbird-508` only. Never deploy `flippant-puma-801` (cloud-dev). The Worker name stays `itam-web`.

**Where config lives**

| Kind | Where | CI role |
| --- | --- | --- |
| Convex functions/schema | `packages/convex` via `npx convex deploy -y` | CI deploys code only |
| Convex env (`BETTER_AUTH_SECRET`, `SITE_URL`, `ITAM_*`, email, …) | Convex dashboard / `convex env set` | **Not** in GitHub; deploy does not clobber them |
| Vite `VITE_*` | Inlined at `vite build` time | CI sets prod URLs; PostHog key from a GitHub **variable** |
| Worker plain vars (`VITE_SITE_URL`, `VITE_APEX_DOMAIN`, `CONTACT_*`) | `apps/web/wrangler.jsonc` | Applied on `wrangler deploy` |
| Worker secrets (`wrangler secret put`) | Cloudflare Worker secrets | Persist across deploys; do not put them in the workflow |

**Required GitHub Actions secrets** (repo → Settings → Secrets and variables → Actions):

1. `CONVEX_DEPLOY_KEY` — Production deploy key for `tangible-hummingbird-508`. Convex dashboard → this deployment → **Settings → URL & Deploy Key → Production**. Use a **production** key, not a preview key, and not a key for `flippant-puma-801`.
2. `CLOUDFLARE_API_TOKEN` — API token with permission to edit Workers on the account that owns `itam-web` / the `nidus.sh` zone (Cloudflare dashboard → My Profile → API Tokens, or Account API tokens).
3. `CLOUDFLARE_ACCOUNT_ID` — that account’s id (Workers & Pages overview, or the URL after login).

**Required GitHub Actions variable** (same Settings page → Variables):

4. `VITE_POSTHOG_KEY` — public PostHog project key (`phc_…`). Safe as a variable (it is already in the client bundle). Leave unset to keep analytics a no-op. `VITE_POSTHOG_HOST` is hard-coded to `https://us.i.posthog.com` in the workflow.

Build-time web env that is **not** secret (hard-coded in the workflow): `VITE_CONVEX_URL=https://tangible-hummingbird-508.convex.cloud`, `VITE_CONVEX_SITE_URL=https://tangible-hummingbird-508.convex.site`, `VITE_SITE_URL=https://nidus.sh`, `VITE_APEX_DOMAIN=nidus.sh`.

**Risks / notes**

- A wrong or expired `CONVEX_DEPLOY_KEY` fails the Convex job; the Worker is not updated (needs: deploy-convex).
- `wrangler deploy` re-applies `wrangler.jsonc` `vars`. Dashboard-only plain vars that are **not** in that file can be dropped on deploy. Keep prod contact/site vars in `wrangler.jsonc`. Wrangler **secrets** are not overwritten by this workflow.
- Path filters skip mobile-only and docs-only commits. When the workflow does run, it always deploys both Convex and the Worker (simple, matches the manual order).
- No Cloudflare Workers Builds / Convex GitHub App integration is configured from the repo side; this workflow is the intended path.
- First enablement needs the three secrets (and ideally the PostHog variable) set **before** merging to `main`, or the first push will fail the deploy jobs after checks pass.

## PR preview deploys (dev Convex + itam-web-preview)

`.github/workflows/preview.yml`: on a same-repo PR to `main` (fork PRs skipped, no secrets), run typecheck/tests, deploy Convex to **dev `flippant-puma-801`** (key guarded to `dev:flippant-puma-801|`), build web with dev Convex URLs, and uploads to a **separate Worker `itam-web-preview`** (workers.dev only, no routes). TanStack Start's redirected `dist/server/wrangler.json` drops `env.preview`, so the workflow patches that file (name/routes/workers_dev/preview_urls) before `wrangler versions upload --preview-alias <branch-slug>`; never use `--env preview` against the redirected config or it uploads to prod `itam-web`. Prod `itam-web`, `nidus.sh`, `*.nidus.sh/*` are never touched. Sticky PR comment with the URL. Merge → `deploy.yml` → prod. The prod `CONVEX_DEPLOY_KEY` is never referenced.

Secrets: `CONVEX_DEV_DEPLOY_KEY` (Nidus project, not portfolio → Development `flippant-puma-801` → Settings → URL & Deploy Key → Generate Development key), plus existing `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID`. GitHub environment `preview` (auto-created; may add protection).

Limits:
- workers.dev is on the Public Suffix List, so the `.nidus.sh` cross-subdomain cookie can't apply and company subdomains (`acme.<host>`) don't exist. Previews render public/marketing pages and apex flows; sign-in only works if dev Convex `SITE_URL`/trusted origins include the preview origin and an email/password account exists on dev. Microsoft SSO won't work (redirect URIs are exact). Company-host pages can't be previewed (the `previewHost` override is loopback-only by design).
- Dev Convex is a single deployment: every preview push (and anything else deploying to dev) overwrites its functions/schema. `concurrency: preview-dev, cancel-in-progress: true`; last push wins for all open PRs.
- Schema risk: Convex validates the new schema against existing dev documents; an incompatible schema makes the deploy **fail** (dev stays on the old code, data not corrupted) rather than wedge. Data migrations a branch runs on dev are real and persist after the branch is abandoned; a later branch with the old schema may then fail to deploy until dev data is fixed/cleared.
- Old preview versions/aliases accumulate on `itam-web-preview`; harmless, delete the Worker to clean up.
- Possible upgrade: a `preview.nidus.sh` route (more specific than `*.nidus.sh/*`) on the preview Worker would give a real-domain preview, but it shares the prod cookie domain and slug shape; not done.

## Profile page and account security (2026-11-05)

`/profile` (user menu → **Profile**, the only personal-settings entry in the menu) holds everything personal: name, My colors, which dashboard sections show (the old `/dashboard/customize` page is gone; the dashboard's Customize button opens `/profile#dashboard`), password change, two-step verification, passkeys, signed-in sessions, recent security activity. Password, two-step and passkeys apply only to users with an active `companyCredentials` row in a company where password sign-in is on; Entra users see a "managed by Microsoft" note (`convex/account.ts` refuses them server-side too).

- **Two-step verification** is TOTP (same `lib/totp.ts` as operators). The secret and the SHA-256 hashes of ten one-time recovery codes live on `companyCredentials` (`totpSecret`, `totpEnrolledAt`, `recoveryCodeHashes`) and are never returned by a query. `POST /api/auth/company/sign-in` with a right password and two-step on returns `{ ok: false, secondFactorRequired: true }` and **no session**; the client re-posts with `code` (an authenticator code or a recovery code). Wrong codes use the shared attempt-window backoff keyed per user. Turning it off or making new recovery codes requires a current code.
- **Admin password reset turns two-step off.** It is the recovery path for a lost phone with no recovery codes; the admin can already set the password, so keeping the old second factor would only lock the person out. Audited with `twoStepCleared`.
- **Company passkeys** use their own tables (`companyPasskeys`, `companyPasskeyChallenges`), not the operator ones. The relying party is the apex, so a passkey made on `acme.nidus.sh` also works on the apex sign-in page; the server only accepts it for the company of the request (`x-itam-company` / host) and an active password user. A passkey (user verification required) replaces password **and** code. `resolveCompanyPasskeyCeremony` refuses operator hosts. Locally, passkeys need `ITAM_APEX_DOMAIN=nidus.localhost` and `http://localhost` (an IP host cannot be a relying party), same as operator passkeys.
- **Sessions** use Better Auth's built-in `list-sessions` / `revoke-session` / `revoke-other-sessions`. A revoked device keeps its Convex JWT until it expires (15 minutes).
- **Local dev:** `local-preview` is a reserved slug, so the auth router used to drop it and password users added to the local preview company could never sign in. While `localDevBypassEnabled()` (flag plus a localhost `SITE_URL`) it now routes; on any deployed site it stays reserved.

## Feature requests (2026-11-05)

Company admins (`admin.access`) ask for features at Administration → Feature requests; operators triage them at `/platform/feature-requests`.

- Requests are **global**, one vote per company (`featureRequests`, `featureRequestVotes`), so demand adds up across companies.
- **Similar requests become upvotes.** `lib/featureSimilarity.ts` scores word overlap (stopwords, crude stemming, a small synonym list such as excel/spreadsheet → csv, equipment → asset), title-weighted Dice. Candidates come from a search index over the stemmed words. At ≥ 0.6 against an open/planned/in-progress request, submitting adds the company's vote (its wording kept as the vote's `note`) instead of a new row; ≥ 0.3 shows as "Already asked for" while typing, with "Upvote this instead". Operators merge anything the matcher missed (votes move, one per company; the source closes as `merged`).
- **Privacy:** another company only ever sees a request's title, status, vote count and the operator's note, never anyone else's details or company names. The form says the title may be shown to other companies.
- Up to 10 new requests per company per day; upvotes are not limited. Removing the last vote on an open request deletes it.

### Default colors: graphite + amber (2026-11-06)

The Nidus default palette moved from deep teal (`#143531` / `#1f8a7b`) to graphite `#18181b` (primary) and amber `#f59e0b` (accent). `DEFAULT_PRIMARY_COLOR` / `DEFAULT_ACCENT_COLOR` in `@itam/shared` are the source; the old pair is kept as `LEGACY_DEFAULT_*`.

- Base theme (`app.css` `:root` and `.dark`): zinc-hue neutrals (OKLCH hue 286, very low chroma), graphite primary and sidebar in light mode, amber primary in dark mode, amber sidebar brand text and focus ring (light-mode `--ring` is a darker amber so it clears 3:1 on white). `DARK_SURFACES` in `brand-theme.ts` follows the new dark lightness (background 0.17, card 0.21, muted 0.27). Dark-text ink for contrast picks is now `#18181b`.
- Assets: `favicon.svg`, `logo.svg`, the PNG icons (192/512/maskable/apple-touch/favicon-32/ico) and `og-image.png` were regenerated in graphite + amber (rendered with headless Edge from the same SVG geometry). Marketing hard-coded teal hexes, `offline.html`, PWA manifest colors, signature ink, and color presets moved too.
- Existing companies: `tenants.migrateLegacyDefaultColors` (internal, idempotent, `dryRun` option) moves only companies whose primary **and** accent both still equal the old defaults; anyone who changed either keeps both. Each move is audited as `admin.branding_default_migrated`. Run it after the Convex deploy: dry run on dev, then `npx convex run --prod tenants:migrateLegacyDefaultColors`. User "My colors" overrides are unaffected (they store only values that differ from the company).

## Email: Resend, password reset, invites (2026-11-06)

Provider: Resend, domain **`mail.nidus.sh`** (verified: DKIM `resend._domainkey.mail`, SPF/return path `send.mail`). Sender `Nidus <no-reply@mail.nidus.sh>`. A subdomain keeps app-mail reputation apart from `nidus.sh`. No DMARC record exists yet; add `_dmarc.nidus.sh` TXT `v=DMARC1; p=none; rua=mailto:<inbox>` and tighten to `quarantine` once reports look clean.

Keys are **sending-only and restricted to `mail.nidus.sh`**, one per deployment, stored only as Convex env `ITAM_EMAIL_API_KEY` (dev: `nidus-convex-dev (flippant-puma-801)`). Never reuse the dev key on prod. `ITAM_EMAIL_FROM` = `Nidus <no-reply@mail.nidus.sh>`.

Sending (`convex/lib/email/send.ts`): plain `fetch` to `ITAM_EMAIL_API_URL` (default Resend), not the `resend` SDK, so the existing provider-agnostic URL setting keeps working. Every send has HTML + text, a `category` tag, and an `Idempotency-Key` where a retry could double-send (`token:<id>`, `ack:<id>`, `alert:<id>`, `notice:<event>:<to>:<ts>`). 429/5xx retry twice with backoff on the same key. Bodies are never logged. `emailLog` keeps category, recipient, status and Resend id for 90 days. Dry run: `ITAM_NOTIFY_DRY_RUN` or the localhost bypass stop all email (fixture addresses must not bounce against the domain); on a bypass deployment the would-be link is printed to the Convex log. `ITAM_EMAIL_FORCE_SEND=true` overrides that for manual testing. Templates (`lib/email/templates.ts`) are one table layout, branded with the company's name and colors (Nidus defaults for operators), all values escaped. Custody acknowledgment, alert and temporary-password emails moved onto this sender.

Emailed links (`emailTokens`): purposes `company_password_reset` (30 min; 24 h when an admin sends it), `company_invite` (7 days), `company_email_verify` (24 h), `operator_password_reset` (30 min), `operator_invite` (3 days). Only the SHA-256 of a 32-byte token is stored. A mutation inserts the row with an empty hash and schedules `emails.deliverToken`, which generates the token in memory, stores the hash, and sends; so the token is never in the database, the scheduler args, or a log, and the request's HTTP timing does not depend on whether the account exists. A new link revokes older live links of the same purpose; a used link revokes the rest. Expired rows are pruned daily (cron `email link cleanup`).

Password reset:
- Company: `POST /api/auth/company/password-reset/request` (company from host / `x-itam-company`, like sign-in) always answers `{ ok: true }`. Five requests per 15 minutes per company+email and per IP, then backoff (shared attempt windows). A link goes out only if the credential is active, not invite-pending, **and the email is confirmed** (`companyCredentials.emailVerifiedAt`), so an address an admin mistyped cannot take the account. Unconfirmed requests are audited as `auth.password_reset_unverified`. `POST .../complete` hashes the new password in the HTTP handler; `passwordReset.commitCompanyToken` stores it, burns the link, confirms the email, clears `mustChangePassword`, signs out every session, and emails a notice. Two-step verification stays on: a reset never bypasses it.
- Operators: `/api/auth/operator/password-reset/request|complete`. The password is a Better Auth credential (Better Auth's hasher). The link is burned first (`commitOperatorToken`), then the credential is updated, sessions are revoked, and `totpVerifiedAt`/`passkeyVerifiedAt` are cleared so the console asks for the second factor again.
- Pages: `/forgot-password`, `/reset-password`, `/platform/forgot-password`, `/platform/reset-password` (noindex, `referrer: no-referrer`). "Forgot password?" links on both sign-in pages.

Email confirmation: an address counts as confirmed after accepting an invite, finishing a reset, or the `/verify-email` link (Profile → Password → "Send confirmation email"). Existing users start unconfirmed; until they confirm, an admin can still send them a reset link (Administration → Users) or set a password. An admin changing the stored email clears confirmation.

Invites:
- Company users: Administration → Users → Add person defaults to "Email them an invite link" when email is configured (`createUser` without `password`). The account gets a random unusable password and `invitePending`; `/accept-invite` sets the real one. "Resend invite" / "Email a reset link" in the person sheet (`passwordReset.sendCompanyResetLink`).
- Owners: operator provisioning sends an invite link when email is ready. If the send fails, it falls back to the old temporary password shown once.
- Operators: `inviteOperator` emails a `/platform/accept-invite` link and returns no setup code when email is ready (a random setup-code hash is still stored, which blocks the code-less first-operator path). "Resend invite" on the Operators page. Without email it still returns the one-time setup code.

Security notices (`queueSecurityNotice`, scheduled, never blocks the change): password changed / reset / reset by admin, two-step on/off, recovery codes regenerated, passkey added/removed, for company users and operators (operator: reset, passkey add/remove, authenticator replaced).

Prod (2026-11-06): `ITAM_EMAIL_API_KEY` and `ITAM_EMAIL_FROM` are set on `tangible-hummingbird-508`; an operator reset and its security notice were delivered end to end (#53).

Logo: the header shows a logo next to the brand name. Nidus mail (operators, apex) uses the Nidus mark from the fixed prod URL `https://nidus.sh/android-chrome-192.png`, so dev and preview mail shows it too. Company mail uses the company's uploaded logo (public Convex storage URL, painted on `logoBackgroundColor` when set) only when it is PNG, JPEG, GIF or WebP; Gmail and Outlook drop SVG and ICO, so those companies show their name only. A company never gets the Nidus mark (white-label). Built by `lib/email/brand.ts` (`companyEmailBrand`).

Failure surfacing: `sendEmail` writes `console.error("[email] <category> failed: rejected 401 (check ITAM_EMAIL_API_KEY)")` (422 hints `ITAM_EMAIL_FROM` and the sending domain) and `console.warn` for `not_configured` (not on a localhost bypass deployment). Category, reason and HTTP status only, never recipient, subject, body or key. The operator Overview has an **Email, last 7 days** card (`platformConsole.emailHealth`): configured / dry run / failures, sent, failed and unsent counts, and the last six failures (category, reason, company slug; no recipients). Tests in `emailLinks.test.ts` cover a missing key, a from address without `@`, 401/403/422 (no retry, the hint is logged, the recipient is not), and a failure reaching `emailLog` and the card.

Email misconfiguration checklist (after a key rotation, a domain change, or "nobody got the email"):
1. `npx convex env list --prod | sed 's/=.*//'` shows `ITAM_EMAIL_API_KEY` and `ITAM_EMAIL_FROM`, and **not** `ITAM_NOTIFY_DRY_RUN`, `ITAM_EMAIL_FORCE_SEND`, `ITAM_LOCAL_DEV_BYPASS`, or `ITAM_SIGNUP_ENABLED`. Never print values.
2. The From is `Nidus <no-reply@mail.nidus.sh>` and the domain shows **Verified** in Resend (DKIM and SPF on `mail.nidus.sh`).
3. The key is a prod sending key restricted to `mail.nidus.sh` (never the dev key).
4. The operator Overview email card reads **Healthy**. **Not configured** means step 1. **Failures** with `rejected:401/403` means the key; `rejected:422` means the From or the domain; `network` means Resend or egress.
5. `npx convex logs --prod` and look for `[email]` lines.
6. Live smoke: `/platform/forgot-password` for your own operator email. Expect "Reset your Nidus operator password" with the logo, then a `sent` row in `emailLog` (`npx convex data emailLog --prod --limit 5`).

Not done yet: DMARC record, Resend webhooks for bounces/complaints (would let us mark an address undeliverable), alert digests as one email instead of one per notification, and a weekly owner summary.

## Web alert inbox (2026-11-07, issue #52)

The web app reads the same per-user `notifications` rows the alert jobs already write (`lib/notifyFanout.ts`) and the field app shows. There is no second alert store.

- **Page:** `/inbox` ("Inbox" in the sidebar under Overview, permission `notifications.read`). It is named Inbox so it is not confused with Administration → Alerts, which edits the rules. The phone top bar has a bell with the unread count.
- **Backend:** `notifications.inbox` is paginated (cursor, 25 per page in the UI, at most 100 per call) with `view: "unread" | "all"`. `notifications.unreadCount` counts to 99 and then reports `capped` ("99+"). New index `by_company_user_created`.
- **State is per user**, like read state already was: `markRead`, `markUnread`, `markAllRead` (200 per call, the client repeats while `remaining`), `dismiss` (sets `dismissedAt`, also marks read) and `restore` (Undo). Someone else's alert reads as not found. These are personal view state, so they are not written to the audit log, the same as `markRead` before.
- **Dismissed alerts** are left out of `inbox`, `unreadCount` and `listMine`. Dismissing does not delete, so the digest key still blocks a duplicate of the same alert.
- **Links:** jobs write some links in field-app form (`/asset/<id>`). `alertWebHref` in `apps/web/src/lib/alert-links.ts` maps those to `/assets/<id>` and drops anything that is not a same-site path.
- Live updates come from Convex subscriptions, so new alerts appear without a reload.

## Paging past 50 for assets and people (2026-11-07, issue #54)

Lists and pickers that a large company needs to search no longer stop silently at `LIST_CAP` (50).

- **Assets:** `assets.listPage` uses a cursor (at most 100 per call; the web asks for 50 and has **Load more**). It keeps the search, status and "Include archived" filters. With no term it walks `by_company_and_archived` or the new `by_company_archived_and_status`. With a term it pages the `search_text` index, which now also filters on `status`. An exact tag (including an old tag in `assetTagAliases`) or serial match leads the first page and is left out of later pages. "Include archived" now means archived rows *as well*; before, with no term, it showed only archived rows.
- **People (accounts):** `users` gets `by_tenant_archived_and_lifecycle` and two search indexes, `search_name` (`displayName`) and `search_email` (`email`). There is no `searchText` field to backfill. `people.listPage` pages the account list (a term with `@` searches email, otherwise the name). `people.stats` gives the tile counts (capped at 5,000, shown with "+"), so the tiles do not depend on the loaded page.
- **Pickers:** `people.search` is a server search over name and email (at most 25, with `more` when more match). The asset **Assign to** field is now `PersonPicker` (a searchable popover, active people only), and global search uses the same query for companies without a synced directory. Directory companies already paged `directory.listPeople`.
- **Kept for compatibility:** `assets.list`, `assets.search` and `people.list` are unchanged. The invoice asset linker and global search already search on the server. The iOS app should use `assets.listPage` and `people.search`.
- Still capped, with a visible notice (not silent): admin users, group mappings, the discovery queue, invoices and reports.

## Sessions end when a password changes (2026-11-07, issue #55)

A Convex JWT lives 15 minutes (the Convex Better Auth plugin default) and carries the Better Auth `sessionId`. Deleting session rows used to stop new tokens only, so a revoked device kept working until its JWT expired.

- **Live-session check:** `loadAccess` (so every `requireActor` / `requirePermission` function) and `authz.getMyAccess` look up the JWT's `sessionId` in the `betterAuth` component (`sessionIsLive` in `lib/authCleanup.ts`). A missing session, or one owned by a different user, means signed out at once. `getMyAccess` then returns `status: "signed_out"` with `sessionRevoked: true`. Tokens without the claim (test identities) skip the check; every token the plugin mints has it. Operator functions (`platform.ts`) do not have this check yet: operator revocation still waits up to one JWT TTL.
- **When sessions are revoked** (`revokeSessionsAfterCredentialChange`, with an `auth.sessions_revoked` audit row that records `reason`, `revoked`, `complete` and `currentSessionRetiresAt`):
  - Own password change (`/company/change-password`): every other session ends in the same transaction as the new hash. This device gets a fresh session cookie. The old session is deleted after `CURRENT_SESSION_GRACE_MS` (17 minutes), because the open tab's Convex client keeps its cached JWT until shortly before expiry and only then fetches a new one with the new cookie. A copied cookie for this device therefore stops working within 17 minutes. Every other device stops at once.
  - Admin reset (`companyUsers.resetUserPassword`) and operator temporary password (`platformConsole` owner reset): every session of that person ends now.
  - Email reset and invite links already revoked every session (`passwordReset.ts`). They write no `auth.sessions_revoked` row; their own audit actions cover them.
  - A Better Auth user shared with another Nidus record (an operator) is skipped, the same as on deactivation.
  - More than 400 sessions: the remainder is deleted by scheduled `companyUsers.continueSessionRevocation`.
- **Client:** the "Sign out my other devices" checkbox is gone, because the server always does it. When `getMyAccess` reports `sessionRevoked`, `AccessGate` reloads if the cookie still holds a live session (that is, this device moved to a new one), and otherwise calls `signOut()` and goes to sign-in. `revokedSessionAction` allows at most one reload per 30 seconds, so a bad state cannot loop.
- **Not covered:** owner-recovery password rotation and turning off two-step verification do not end sessions. An admin reset already clears two-step verification and ends sessions. Entra SSO sessions are unchanged.

## Freshdesk on the asset Support tab (2026-11-07, issue #57)

`support.forAsset` now returns `connector { connected, domain, newTicketUrl }` and an `href` on each linked ticket. Only the public Freshdesk domain leaves the server. The API key and webhook secret never do, and a test checks that. `connected` requires the integration to be enabled, have no settings problem, and have a domain. When it is not connected, every `href` is null and the asset tab hides the actions. Linked tickets still list.

`href` is the URL Freshdesk sent, when it is on the company domain (`freshdeskTicketUrl`). Otherwise it is built as `https://{domain}/a/tickets/{id}` for numeric ids. Manual links store no URL, so they get the built one.

Freshdesk has no documented way to prefill its ticket form from URL parameters, so **New ticket in Freshdesk** does not guess query params. It opens `https://{domain}/a/tickets/new` and copies a subject and description (`freshdeskAssetContext`). The subject starts with `[TAG]`, so the webhook and sync link the ticket by the existing tag matching. **Link existing ticket** calls `support.linkManual` with the asset tag fixed. There is no parallel linker. Both actions need `support.write`, the tab needs `support.read`, and archived assets show no actions. Creating the ticket through the Freshdesk API (with the asset tag custom field set) is possible later, but it needs a requester and write scope on the key.

## Freshdesk ticket lookup on manual link (2026-11-07, issue #58)

`support.linkManual` is now an **action** with the same name and arguments (`subject` became optional), so the Support page and the asset Support tab still go through one linker. It accepts a ticket number (`1234`, `#1234`) or a pasted ticket link (`/a/tickets/N`, `/helpdesk/tickets/N`, `/support/tickets/N`) via `parseFreshdeskTicketRef`. A link must be on the company's saved Freshdesk domain. A link on another host, a non-ticket link, or a non-numeric id is rejected with a message that says what to paste. Freshdesk ids are numeric, so the old free-text ids (`manual-1`) are no longer accepted.

When the company has working credentials (not in the fixtures dry run), the action reads `GET /api/v2/tickets/{id}` before it writes anything, then stores Freshdesk's subject, status, created time and description excerpt. The typed subject is ignored. A 404 or deleted ticket, a 401/403 key, a 429 (with Retry-After) or any other failure is rejected with a specific message and writes nothing, because the read happens in the action and the write is a separate internal mutation (`applyManualLink`), which checks `support.write` again. Without credentials the typed subject is required and nothing calls Freshdesk.

This is the one exception to "never patch a stored ticket": a verified manual link of an already stored ticket refreshes subject, status, URL and excerpt from the live read. Classification, links and `openedAt` stay as Nidus recorded them. Webhook and sync still never rewrite a stored ticket.

Setup aids on Admin → Integrations: **Test connection** (`support.testConnection`, `admin.access`) calls `/api/v2/agents/me` and reports success or a safe message. The page shows the full webhook URL (`VITE_CONVEX_SITE_URL` plus the path) and the Freshdesk automation steps: Ticket Creation rule, Trigger webhook, POST, JSON, Simple content, header `Authorization: Bearer <webhook secret>`. Simple content names a custom field `ticket_<key>`, so the parser now reads the configured asset-tag field under that key as well. Statuses 6 and 7 map to "Waiting on Customer" and "Waiting on Third Party".

## Native iOS app replaces Expo (2026-11-08)

- `apps/mobile` (Expo / React Native) is deleted. The phone client will be a native SwiftUI app in `apps/ios/` (`apps/ios/Nidus.xcodeproj`), outside the pnpm workspace and outside GitHub Actions.
- Removed from Convex: the `@better-auth/expo` plugin, the `itam://` and `exp://` trusted origins, `ITAM_TRUST_EXPO_DEV`, `ITAM_EXTRA_TRUSTED_ORIGINS`, Expo push (`EXPO_ACCESS_TOKEN`, `notificationsPush.dispatchPush`, `notifications.registerPushToken`) and the `pushTokens` table. `pushTokens` was empty on dev and prod when it was dropped.
- The `push` alert channel stays in the model. With no provider it records `not_configured`, or `dry_run` in fixtures mode. APNs registration and send come with the iOS app.
- iOS auth is not decided yet. Options are the company email/password endpoint with a bearer session, or Microsoft SSO through `ASWebAuthenticationSession` with a new callback scheme. Pick one before adding the first trusted origin back.
- After deploy, remove `ITAM_TRUST_EXPO_DEV`, `ITAM_EXTRA_TRUSTED_ORIGINS` and `EXPO_ACCESS_TOKEN` from Convex dev and prod if they are set. Nothing reads them any more.

## Open device in Intune (#59, 2026-11-08)

- The asset header shows **Open in Intune** from `discovery.intuneDeviceLink` (`assets.read`). The link is `https://intune.microsoft.com/#view/Microsoft_Intune_Devices/DeviceSettingsMenuBlade/~/overview/mdmDeviceId/{id}`, where `{id}` is the Intune managed device id (Graph `managedDevices/{id}`, stored as the Intune `assetSourceRecords.externalId`). It is not the Entra device object id. The older `endpoint.microsoft.com` / `DeviceSettingsBlade` forms are not used.
- Hidden when this company's Intune integration is off or has a problem, or when the asset has no Intune source record. Disabled with a reason when every Intune record is marked absent, or when no record has a GUID id (sample data). Only the company's own source records are read, and only GUID ids are put in a URL.
- The link does not pick the Microsoft tenant. A user signed in to several directories must switch to the company's directory in the Intune admin center.
- Not yet checked against a live tenant device. Do that before release (issue #59 caveat 1).

## 2026-11-08: Sign-in defaults to email and password
The sign-in page shows email and password by default (blank slug, loading, unknown company, or no SSO). The SSO option replaces it only when the company has the SSO add-on on and a directory id saved (`ssoAddonEnabled && ssoConfigured`), which matches when the server stops accepting non-owner passwords. The page is two steps: company and email, then "Continue" shows the password field. For a company with SSO set up the email field is hidden and the button names the provider ("Continue with Microsoft", with the Microsoft logo), needing only the slug. Unknown companies also get the password step, so the page does not reveal which slugs exist. Owner recovery is shown only for SSO companies. Server rules in `lib/sso.ts` are unchanged.

## 2026-11-08: When the PWA update toast shows
The "A new version of Nidus is ready" toast stays, with three rules (`updateDecision` in `apps/web/src/lib/pwa-client.ts`):
- A waiting worker whose build `VERSION` this browser already ran is ignored. The page asks the worker with a `GET_VERSION` message and keeps the last 10 active versions in localStorage. This stops a stale `sw.js` from an edge that has not caught up with a deploy from being offered as new.
- Found within 10 seconds of a page load with no click or key press yet: it switches quietly. This covers landing on the company subdomain after sign-in, which is a separate origin with its own service worker and would otherwise toast a second time.
- On pre-auth pages (sign-in, reset, invite, verify) there is no toast. The update waits and applies quietly on the load after sign-in.

## Open device in Datto RMM (#60, 2026-11-08)

- The asset header shows **Open in Datto RMM** from `discovery.dattoDeviceLink` (`assets.read`), next to Open in Intune. Both use the shared `DeviceLinkButton` on the asset page.
- URL: the API's `portalUrl` when it is an https Datto console URL (`*.rmm.datto.com`, or `*.centrastage.net` that is not an `-api.` host). Otherwise `https://{platform}.rmm.datto.com/device/{id}`, the device link in Datto's webhook templates. `{platform}` comes from the company's API URL (`https://{platform}-api.centrastage.net`), so no new setting is needed. `{id}` is Datto's numeric device `id`, not the `uid`. Nidus still keys Datto records by `uid` (`externalId`).
- Sync now saves `consoleDeviceId` (numeric `id`) and `portalUrl` in the Datto source record `payloadJson`. Records synced before this change have neither. The button shows disabled with "Run a Datto sync" until the next sync.
- Hidden when this company's Datto integration is off or has a problem, or when the asset has no Datto source record. Disabled with a reason when every Datto record is marked absent or no record can form a URL. Only the company's own source records are read.
- Not yet checked against a live Datto tenant. Before release, confirm that `/device/{id}` opens the device and that the API's `portalUrl` points at the new UI. Web Remote is out of scope (#61).

## Direct printing with DYMO Connect (2026-11-08)

- A browser cannot choose the printer or paper, so the print dialog can now print through **DYMO Connect's local web service** instead. Jonathen chose this over browser-only printing or iOS-only printing. The service runs on the user's computer at `https://127.0.0.1:41951-41960/DYMO/DLS/Printing/` (or `localhost` on older installs). We call it with plain `fetch` and do not load DYMO's SDK. Label data only goes to that local service.
- **Opt-in per browser.** No probing until someone clicks **Use DYMO Connect** in the print dialog, because Chrome asks permission for local network access and most users have no DYMO installed. After the first success (`itam.dymoDirect.v1`), later dialogs look for it on open. The port found is cached in `itam.dymoService.v1`.
- **Printer per label size.** `itam.labelPrinter.v1` stores `{ [sizeId]: { printer, roll } }`. Changing the size switches to that size's remembered printer, which can also be "Browser print dialog". With no saved choice it uses the first connected LabelWriter. On a Twin Turbo the roll (Left, Right or either) is remembered per size too.
- **What is sent.** `dymoPagePlans` (`packages/shared/src/dymoLabel.ts`) lays out each printed page with the same layout and name fitting as the HTML sheet. The web app draws it on a canvas at 300 dpi, with QR modules in whole dots and pixels thresholded to black and white. It goes to DYMO as a DLS `DieCutLabel` (v8) holding one `ImageObject` that fills the page 1:1. Print params: `Copies`, `JobTitle`, `PrintQuality=BarcodeAndGraphics`, `TwinTurboRoll`. There is one `PrintLabel` request per distinct page, and DYMO prints the copies.
- **Paper names** are the LabelWriter driver's (CUPS PPD `PageSize`): `30334 2-1/4 in x 1-1/4 in` (162x90 pt, so Portrait), `30336 1 in x 2-1/8 in`, `30252 Address`, `30347 1 in x 1-1/2 in`, and `30333 1/2 in x 1 in (2 up)` (72x72 pt, the pair page, Portrait). Address and Small30336 are known DLS ids. The `<Id>` values for 30334, 30347 and 30333 are best guesses; the paper is chosen by `PaperName`.
- **Fallback.** If DYMO Connect is missing or a print fails, the toast says so and the dialog stays open, and "Browser print dialog" still works as before.
- **Not yet tested against a real DYMO Connect install or LabelWriter.** Before relying on it, check each stock: paper chosen, orientation, no clipping at the feed edge, and the 30333 pair layout. Then check the `<Id>` guesses.

## Datto Web Remote from the asset page (#61, 2026-11-08)

- Vendor URL, confirmed from Datto's public docs (written up on #61): the Webhooks payload templates give `https://[platform].rmm.datto.com/web-remote/[device_id]`, and the Device API returns `webRemoteUrl` (RMM 12.2.0+). The older `/csm/remote/rto/{id}` path is not used.
- The asset header shows **Datto Web Remote** from `discovery.dattoWebRemoteLink`, next to Open in Datto RMM. It shares the #60 rules (hidden when Datto is off, has a problem, or the asset has no Datto record; disabled with a reason when the device is absent or has no console id). Both queries use the shared `dattoLink` helper.
- URL: the API's `webRemoteUrl` (or `webRemoteURL`) when it passes the same Datto console host check as `portalUrl`. Otherwise `https://{platform}.rmm.datto.com/web-remote/{id}`, with the platform from the company's API URL and `{id}` the numeric device id. Sync now stores `webRemoteUrl` in the Datto source record payload.
- Needs `support.write` on top of `assets.read`, because it starts a remote session (admin, manager, tech yes; viewer, inventory no). Others get `hidden`. This is UX only: Datto still makes the user sign in and applies their own Datto permissions. No session cookies or embedding; the link opens in a new tab.
- Still not clicked against a live tenant. Before release, open `/web-remote/{id}` for a known device and confirm it launches Web Remote (or goes through Datto login first).
