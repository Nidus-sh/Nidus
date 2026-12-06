/** Bundle IDs of the iOS app (`apps/mobile/app.config.ts`). Set `APPLE_TEAM_ID` in Worker env. */
export const IOS_BUNDLE_IDS = ["sh.nidus.app.prod", "sh.nidus.app.devbuild"] as const;
/** Android application IDs of the Expo mobile app (`apps/mobile/app.config.ts`). */
export const ANDROID_PACKAGES = ["sh.nidus.app", "sh.nidus.app.devbuild"] as const;
export const MOBILE_SSO_CALLBACK_PATH = "/mobile/sso/callback";
/** The signup confirmation link of a company started in the app (#100) carries `app=1`. */
export const APP_SIGNUP_CONFIRM_PATH = "/start/confirm";

const SHA256_FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

export function parseAndroidFingerprints(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[,\s]+/)
    .map((part) => part.trim().toUpperCase())
    .filter((part) => SHA256_FINGERPRINT.test(part));
}

/**
 * Digital Asset Links (`/.well-known/assetlinks.json`) so Android verifies App Links
 * for `/mobile/sso/callback` and `/start/confirm`. Signing certificate SHA-256
 * fingerprints come from `ANDROID_APP_LINK_SHA256` (comma-separated) in Worker env.
 */
export function androidAssetLinks(fingerprints: string[] = []) {
  const valid = fingerprints.map((fp) => fp.trim().toUpperCase()).filter((fp) => SHA256_FINGERPRINT.test(fp));
  if (valid.length === 0) return [];
  return ANDROID_PACKAGES.map((packageName) => ({
    relation: ["delegate_permission/common.handle_all_urls"],
    target: {
      namespace: "android_app",
      package_name: packageName,
      sha256_cert_fingerprints: valid,
    },
  }));
}

export function appleAppSiteAssociation(teamId?: string) {
  const cleanTeamId = teamId?.trim() ?? "";
  if (!/^[A-Z0-9]{10}$/.test(cleanTeamId)) {
    return { applinks: { details: [] }, webcredentials: { apps: [] } };
  }
  const appIDs = IOS_BUNDLE_IDS.map((bundle) => `${cleanTeamId}.${bundle}`);
  return {
    applinks: {
      details: [
        {
          appIDs,
          components: [
            { "/": `${MOBILE_SSO_CALLBACK_PATH}*`, comment: "Microsoft sign-in return" },
            // Only links from a signup started in the app; a web signup keeps opening in the browser.
            { "/": APP_SIGNUP_CONFIRM_PATH, "?": { app: "1" }, comment: "Confirm a company created in the app" },
          ],
        },
      ],
    },
    webcredentials: { apps: appIDs },
  };
}
