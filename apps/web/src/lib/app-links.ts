/** Apple Developer team and bundle IDs of the native app (apps/ios/Nidus.xcodeproj). */
export const APPLE_TEAM_ID = "5NGS826ZP7";
export const IOS_BUNDLE_IDS = ["sh.nidus.app.prod", "sh.nidus.app.devbuild"] as const;
export const MOBILE_SSO_CALLBACK_PATH = "/mobile/sso/callback";

export function appleAppSiteAssociation() {
  const appIDs = IOS_BUNDLE_IDS.map((bundle) => `${APPLE_TEAM_ID}.${bundle}`);
  return {
    applinks: { details: [{ appIDs, components: [{ "/": `${MOBILE_SSO_CALLBACK_PATH}*`, comment: "Microsoft sign-in return" }] }] },
    webcredentials: { apps: appIDs },
  };
}
