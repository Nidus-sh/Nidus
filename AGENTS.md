# Agent notes

## Focus: web and PWA first, Expo later

**All effort goes to the web app and PWA for now.** The Expo/native app (`apps/mobile`) comes after, once the web and PWA are all set. The owner will say when to start on it.

- Do not spend time on `apps/mobile` yet: no rebrand work there (icons in `apps/mobile/assets/*.png`, display name, `app.json`, slug, scheme `itam://`, bundle IDs `com.itam.field`) and no new features. Leave it as it is.
- Focus instead on `apps/web` (TanStack Start on Cloudflare Workers) and the shared Convex backend, including the PWA surface (manifest, icons, installability, offline behavior).
- The product is **Nidus** on **nidus.sh**. Local company hosts use `nidus.localhost`. Internal names stay as-is for now (`@itam/*` packages, `ITAM_*` env vars, `itam_company` cookie, `x-itam-company` header) — see `DECISIONS.md` § Product name and domain.
- When Expo work starts, the remaining mobile rebrand is: regenerate the six mobile icons from the full Nidus nest mark (`apps/web/public/android-chrome-512.png`; `favicon.svg` is the simplified small-size mark), and revisit the display name / slug / scheme / bundle IDs as one coordinated change (scheme and bundle ID changes break installed apps and deep links, so they need a migration call, not a drive-by rename).
