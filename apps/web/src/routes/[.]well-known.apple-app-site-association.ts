import { createFileRoute } from "@tanstack/react-router";
import { appleAppSiteAssociation } from "~/lib/app-links";

/**
 * Lets the Nidus iOS app claim https://nidus.sh/mobile/sso/callback, the
 * Microsoft sign-in return (Universal Link), so no other app can receive it,
 * and /start/confirm?app=1, the link that confirms a company created in the app.
 */
export const Route = createFileRoute("/.well-known/apple-app-site-association")({
  server: {
    handlers: {
      GET: () =>
        new Response(JSON.stringify(appleAppSiteAssociation()), {
          headers: { "content-type": "application/json", "cache-control": "public, max-age=3600" },
        }),
    },
  },
});
