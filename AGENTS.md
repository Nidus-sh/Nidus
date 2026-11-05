# Agent notes (Nidus)

Read this first. Notable decisions live in `DECISIONS.md`; add to it when you make one.

## Product and stack
- **Nidus** (https://nidus.sh): multi-tenant, white-label IT asset/inventory SaaS ("Built by IT, for IT").
- Web: TanStack Start (`apps/web`) on Cloudflare Worker **`itam-web`**, routes `nidus.sh` and `*.nidus.sh/*` (one subdomain per company).
- Backend: Convex (`packages/convex`). Auth: Better Auth, session cookie scoped to `.nidus.sh`.
- Entra SSO per company; Intune/Datto device discovery; Freshdesk tickets.
- Directory people sync from Entra Graph (app-only `User.Read.All`), hourly cron (`crons.ts`).
- Internal names stay `itam` (`@itam/*`, `ITAM_*` env vars, `itam_company` cookie, `x-itam-company` header). Local company hosts use `nidus.localhost`.

## Focus: web and PWA first; Expo PAUSED
- Do **not** touch `apps/mobile` until the owner says so: no rebrand, no features.
- When Expo resumes: regenerate the six mobile icons from `apps/web/public/android-chrome-512.png`, and change display name, slug, scheme `itam://` and bundle IDs `com.itam.field` as one coordinated change. These break installed apps and deep links, so the change needs a migration plan.
- Platform-operator features are **web only**.

## Deployments
- Convex **prod**: `tangible-hummingbird-508`. Convex **dev**: `flippant-puma-801`.
- Never deploy prod code or keys to dev, or dev to prod.
- Local dev Convex backend on port **3212** is shared by agents. Never touch 3210/3211. No broad `pkill`.

## CI/CD (GitHub Actions is the single deploy path)
- `.github/workflows/deploy.yml` runs on push to `main` (path-filtered to web/convex/shared/lockfile):
  1. **check**: typecheck shared/convex/web, tests convex/web.
  2. **Convex prod deploy** with secret `CONVEX_DEPLOY_KEY`. A guard fails the run unless the key starts with `prod:tangible-hummingbird-508|`.
  3. **Worker deploy** of `itam-web` with secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, plus repo variable `VITE_POSTHOG_KEY`, which is inlined at build.
  4. **smoke**: GET nidus.sh and /sw.js.
- `.github/workflows/preview.yml` is **PENDING**: it is on branch `ci/preview-deploy` and not live until merged.
  - Runs on PRs to main: deploys **dev** Convex (`CONVEX_DEV_DEPLOY_KEY`, guarded to `dev:flippant-puma-801|`).
  - Uploads a version of Worker **`itam-web-preview`** with a per-branch workers.dev alias, then posts the URL as a PR comment.
  - Merging the PR promotes to prod through deploy.yml.
  - Limits: no company subdomains on preview, no SSO, and dev Convex is shared, so the last preview push wins.
- Cloudflare's own Git build integration for `itam-web` fails at the repo root ("run in the root of a workspace"). Disconnect it (Workers & Pages → itam-web → Settings → Builds) so only GitHub Actions deploys.
- Manual deploy is a **fallback only**. Follow DECISIONS.md and the workflow steps: Convex first (`npx convex deploy` with the prod key), then the web build with `VITE_POSTHOG_KEY`, then `wrangler deploy` from `apps/web`.

## Rules
- Never push, open a PR, merge or deploy without Jonathen's explicit approval. Merge with `gh pr merge N --squash --delete-branch`.
- Deploy Convex before web.
- Never print or commit secrets: `BETTER_AUTH_SECRET`, `EXPO_TOKEN`, deploy keys, API tokens, Entra client secrets.
- Do not set `ITAM_TRUST_EXPO_DEV` or `ITAM_SIGNUP_ENABLED` on prod. Company signup is closed.
- Keep the operator session on the shared cookie, as it works today.
- Branch `fix/role-check-hang` is never shipped.
- An asset's QR content is exactly its asset tag. Old tags resolve through `assetTagAliases`.
- Permanent asset delete is gated by the `catalog.softArchiveOnly` tenet, which is ON by default.
- Before a PR, run typecheck plus tests: `pnpm --filter <convex|web> typecheck` and `test`. No lint script exists.

## Where things live
- `packages/convex/convex/`
  - `schema.ts`, `authz.ts`
  - `entra.ts`: SSO and Entra settings
  - `directory.ts` with `lib/directoryGraph.ts` and `lib/directoryPeople.ts`: people sync
  - `discovery.ts` with `lib/discovery*.ts`: Intune/Datto
  - `crons.ts`, `lib/assetTags.ts`, `lib/assetDelete.ts`
- `apps/web/src/routes/_app/`: app pages (assets, people, people.directory, discovery, inventory, admin/…). Workers config is in `apps/web/wrangler.jsonc`.
- `DECISIONS.md`: decision log and deploy notes.

## Pitfalls learned
- `convex codegen` fails locally ("anonymous-agent not found"), so `_generated/api.d.ts` is edited by hand. Expect merge conflicts there and in `schema.ts`.
- The `str()` helper in `lib/directoryGraph.ts` truncates to 200 chars. Never use it for tokens or long values; this bug broke Graph auth before.
- `npx convex data` reads dev unless you pass `--prod`.
- `wrangler deploy` reapplies `wrangler.jsonc` vars, so dashboard-only plain vars get dropped. Secrets set with `wrangler secret put` persist.
