import { createFileRoute } from "@tanstack/react-router";
import { androidAssetLinks, parseAndroidFingerprints } from "~/lib/app-links";

/**
 * Digital Asset Links for the Nidus Android app (`apps/mobile`), letting Android
 * verify App Links for `/mobile/sso/callback` and `/start/confirm`.
 */
export const Route = createFileRoute("/.well-known/assetlinks.json")({
  server: {
    handlers: {
      GET: () => {
        const fingerprints = parseAndroidFingerprints(process.env.ANDROID_APP_LINK_SHA256);
        return new Response(JSON.stringify(androidAssetLinks(fingerprints)), {
          headers: { "content-type": "application/json", "cache-control": "public, max-age=3600" },
        });
      },
    },
  },
});
