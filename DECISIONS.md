# Decisions

The source PDF is v1.1 dated 22 October 2026. It confirms the stack, Entra-only organization sign-in, deny-by-default authorization, optional serials, approval before an official asset exists, and the milestone split. Sections 3–9 and 11–12 are not in the file (it jumps from §2 to §10). §14 lists items that are still open. Where the spec is proposed or missing, this milestone implements the approach below.

## Schema (inferred from missing §11)

Convex document IDs are the permanent identity. Asset tags are a separate unique business key, enforced later by the create mutation plus `assets.by_asset_tag` (indexes are not uniqueness constraints). Serial numbers are not a column on `assets`.

Suggested tables were all created. These extra tables were added:

| Table | Why |
| --- | --- |
| `userGroupMemberships` | Last resolved Entra group object IDs, so a mapping change can recompute grants without another Graph call |
| `userRoleGrants` | The calculated role set. Source is `entra_group`, plus `local_dev` for the localhost preview admin |
| `assetSourceRecords` | Intune/Datto payload and stable external id, kept off the ITAM-owned asset |
| `reliabilityReviews` | The five-in-90 review from §1, plus an optional recurring-incident count |
| `attachments` | Condition photos and documents. Bytes go to Convex `_storage` later |

Field choices:

- **Serials.** `assetSerials.serialRaw` keeps the entered text. `serialNormalized` is trim, uppercase, and strip whitespace and hyphens (`normalizeSerial`). A device may have more than one serial; `isPrimary` marks the match key. Source is `itam`, `intune`, `datto`, or `import`.
- **Money.** `purchaseCostMinor` is an integer in minor units plus `purchaseCurrency`. No floats.
- **Custom fields.** `categoryFields` describes type, requiredness, allowed values, default, and validation. Values on an asset are `{ key, valueJson }` so the Convex schema stays static.
- **External payloads.** Only `assetSourceRecords.payloadJson` and `discoveryCandidates.payloadJson`. `assetSourceRecords.assetId` is optional so a future sync can store a sighting without creating an asset.
- **Discovery.** Status `pending | approved | ignored | conflict`. A decision is `approve_create | approve_link | ignore | reject` and is a separate `discoveryApprovals` row. No mutation writes that row yet.
- **Absence.** `absentSince` on source records and candidates. Missing devices are flagged, never deleted, by a later sync.
- **Custody.** `custodyAssignments` keeps history (`active | returned | cancelled`) and `suggestedFromIntune`. `assets.assigneeId` is the current pointer a later transactional mutation must update together with the assignment and an audit row.
- **Acknowledgments.** Status `pending | signed | declined | expired`. `signaturePayload` and `signatureFormat` are opaque until §14 confirms a signature format. The legal text is a version string, not a copy of the policy.
- **People.** Created only when directory sync succeeds (sign-in), or by the localhost preview bypass, never from a device record. `lifecycle` is `active | offboarding | offboarded`. Email and UPN are stored and are not authorization keys. The Better Auth user id is the session subject. The Entra object id (`oid`) is stored separately because Better Auth 1.6.33 still uses the pairwise `sub` as the account id.
- **Tickets.** `tickets` plus `ticketAssetLinks`. Origin `webhook_new | manual` matches “new tickets only” plus a manual link. Link source `asset_tag | manual | sidebar`.
- **Reliability.** Confirmed rule is five qualifying tickets in a rolling 90 days (`qualifyingTicketCount` on `reliabilityReviews`). The recurring-issue subtype (three incidents in 90 days) is the §14 proposal: stored as optional `recurringIncidentCount`, not computed.
- **Notifications.** Channels `in_app | email | teams | push`, severity `info | urgent`, optional `digestKey`. No sender in this milestone.
- **Integrations.** `integrationConfigs` holds provider settings. `integrationSyncRuns` records start, finish, status, and stats. Providers include `entra`, `intune`, `datto`, `freshdesk`, `teams`, and `email`. For every provider except Entra sign-in, `settingsJson` is non-secret and `secretEnvName` is only the name of the env var that holds the secret. Entra OIDC is stored on the same table with `provider: "entra"`: `settingsJson` is `{ tenantId, clientId, authority, scopes, clientSecretUpdatedAt }` and `secretValue` is the client secret. That exception exists so an admin can change the Microsoft app without a redeploy. Other providers still do not put secrets in this table.
- **Audit.** `auditEvents` stores action, actor, entity table, entity id, and JSON before/after. Group mapping changes and grant replacement write a row in the same mutation.
- **Locations.** `parentId` plus a materialized `path` string an editor must maintain. Kind is `office | room | shelf | bin | other`.
- **Location scope.** `userRoleGrants.locationScope` is `all | assigned_locations`. It is stored and not enforced. §14 still has organization-specific location scopes open.
- **Stock.** `stockItems` (SKU), `stockBalances` (per location), `stockMovements` (`receipt | issue | return | transfer | adjustment | count`) with an optional idempotency key. Movement mutations are not implemented. When they are, one mutation must write the movement, update the balance, and write the audit row.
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

Better Auth 1.7.12 is current and changes the Microsoft account id from pairwise `sub` to stable `oid`. This repo stays on 1.6.33 so the Convex component keeps working. ITAM stores `oid` itself and never authorizes by email or `sub`.

The supported integration is the published component: `app.use(betterAuth)` from `@convex-dev/better-auth/convex.config`, `getAuthConfigProvider()` in `auth.config.ts`, and `authComponent.registerRoutes`. The Better Auth instance is created inside Convex (`createAuth`). TanStack Start proxies `/api/auth/$` with `convexBetterAuthReactStart`. The web client is same-origin (no `crossDomain` plugin), so the session cookie is first-party on the Worker and not a third-party cookie on `convex.site`.

`registerRoutes` calls `createAuth({})` synchronously while the module is analyzed, before a request exists. `@convex-dev/better-auth` 0.12 does not await `createAuth`, so the Microsoft provider is an async factory that Better Auth resolves when it builds the request context. That static call may use placeholders so a fresh `convex dev` can push. A real request still requires `SITE_URL` and `BETTER_AUTH_SECRET` on the deployment.

Email and password stay disabled unless `ITAM_LOCAL_DEV_BYPASS` is `true` and `SITE_URL` has hostname `localhost` or `127.0.0.1`. That gate shows **Continue as local admin** on `/sign-in` and creates a Better Auth session for `local-admin@itam.localhost` only. `refreshMyAccess` then writes the ITAM user and an Admin grant with source `local_dev`, and does not call Microsoft Graph or read an Entra token. Other emails are rejected on the email routes. Microsoft sign-in stays available. Any other host, or the flag unset, keeps email/password disabled. The preview password is not a production secret. `BETTER_AUTH_SECRET` stays env-only. Better Auth still constructs the Microsoft provider during email sign-in, so a missing or invalid Entra row uses the static placeholder client while this gate is open. It does not fall back to env credentials, and the placeholder is not used once the gate is closed.

The Microsoft provider options in 1.6.33 are `clientId`, `clientSecret`, `tenantId`, `authority`, `prompt`, `scope` (string array), and `mapProfileToUser`. PKCE is not a separate flag: `createAuthorizationURL` always sends `code_verifier`. Scopes requested: `openid`, `profile`, `email`, `offline_access`, `User.Read`, `GroupMember.Read.All`. `prompt` is `select_account`. The provider is built with `disableDefaultScope` so the saved scope list is the request, not that list plus Better Auth's defaults.

## Entra app settings

Admins with `admin.access` read and update the Entra app at `/admin/entra` (`entraConfig.getSettings` / `entraConfig.updateSettings`). The screen stores the organization tenant GUID, application client id, authority (`https://login.microsoftonline.com` only), and the scopes already requested at sign-in (`openid`, `profile`, `email`, `offline_access`, `User.Read`, `GroupMember.Read.All`). The client secret is write-only: an empty value leaves the saved secret in place, and the query returns `clientSecretConfigured` plus the last 4 characters, never the secret.

`createAuth` uses a saved entra row when `tenantId`, `clientId`, and `secretValue` are valid. That row wins over `MICROSOFT_TENANT_ID`, `MICROSOFT_CLIENT_ID`, and `MICROSOFT_CLIENT_SECRET`. Those three env vars are only the bootstrap path when no entra row exists, so the first admin can sign in and open the screen. After a save, new sign-ins do not need them. `BETTER_AUTH_SECRET` is not editable here. `SITE_URL` stays an env var because the redirect URI is `{SITE_URL}/api/auth/callback/microsoft`.

An invalid saved row does not fall back to env credentials. Sign-in fails closed until an admin corrects it. Token refresh reads the effective organization tenant (saved tenant when the row has a valid GUID, otherwise the bootstrap env tenant) and still rejects a `tid` or issuer from any other tenant. Changing the tenant therefore drops the previous tenant on the next refresh. Group object-id mappings are unchanged by this screen and stay stamped with the tenant that was effective when they were saved.

Every save writes `admin.entra_settings_updated`. `beforeJson` and `afterJson` store `clientSecret: "set" | "cleared"` and `clientSecretLast4` only. The audit helper refuses to write a snapshot that still contains the full secret. `readRuntime` is internal and is the only function that returns the secret, so `createAuth` can build the provider. The public mutation takes a new secret as an argument and returns only the last 4 characters and whether it changed.

`ConvexBetterAuthProvider`'s published `AuthClient` type collapses `useSession().data` to `never` for this plugin tuple. Web and mobile pass the real client through a cast at that boundary only.

`expectAuth` is left off on `ConvexQueryClient`. Samples that set it block every query until a token exists, which would hide `system.health` on the signed-out screen.

## Expo and one redirect URI

Better Auth's Expo guide sets `baseURL` to the Expo dev server. That would require a second Entra redirect URI and a second Better Auth origin. Here `SITE_URL` is the only Better Auth `baseURL`. The Expo client's `baseURL` is that same web origin (`EXPO_PUBLIC_AUTH_BASE_URL`). OAuth finishes at `{SITE_URL}/api/auth/callback/microsoft`, and the Expo plugin returns through `itam://`. Trusted origins are the site, `itam://`, `itam://*`, and `exp://` when the site is local or `ITAM_TRUST_EXPO_DEV=true`.

Session storage is `expo-secure-store` with prefix `itam`. The camera screen is a scaffold (`expo-camera`, barcodes `qr`, `code128`, `ean13`). A scan is shown and discarded.

## Cloudflare Workers

`apps/web/wrangler.jsonc`: compatibility date `2026-10-23`, `nodejs_compat`, observability logs, and traces. `wrangler@4.152.0` pins `workerd@1.20261019.1`, and that binary rejects `2026-10-23`. The workspace overrides `workerd` to `1.20261023.1`, which accepts today's date. Worker entry is `@tanstack/react-start/server-entry`. Auth URLs are read from `import.meta.env.VITE_*` because module-scope Worker bindings are not reliable for these Vite-inlined values. Better Auth stays on Convex so its Node-oriented code is not executed inside `workerd`. The Worker only proxies `/api/auth`.

## What this milestone does not do

- No CI. §14 still asks for a CI strategy.
- No asset, stock, custody, discovery-approval, or ticket mutations. The schema comments require those writes to be one Convex mutation (event, current state, audit) when they are added.
- No Intune, Datto, Freshdesk, Teams, or email calls.
- No automatic asset create, retire, or custody assignment.
- No pagination, location-scope enforcement, offline counting, or signature verification.
