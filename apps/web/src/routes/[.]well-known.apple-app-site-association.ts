import { createFileRoute } from "@tanstack/react-router";
import { appleAppSiteAssociation } from "~/lib/app-links";

/**
 * Lets the Nidus iOS app claim https://nidus.sh/mobile/sso/callback, the
 * Microsoft sign-in return (Universal Link), so no other app can receive it,
 * and /start/confirm?app=1, the link that confirms a company created in the app.
 */
async function appleTeamId(): Promise<string | undefined> {
  try {
    const mod = (await import("cloudflare:workers")) as { env?: Record<string, unknown> };
    const value = mod.env?.APPLE_TEAM_ID;
    if (typeof value === "string" && value.trim()) return value.trim();
  } catch {
    // Non-Worker runtime (local dev / tests)
  }
  return process.env.APPLE_TEAM_ID;
}

export const Route = createFileRoute("/.well-known/apple-app-site-association")({
  server: {
    handlers: {
      GET: async () =>
        new Response(JSON.stringify(appleAppSiteAssociation(await appleTeamId())), {
          headers: { "content-type": "application/json", "cache-control": "public, max-age=3600" },
        }),
    },
  },
});
