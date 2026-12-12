import { api } from "@itam/convex/api";
import { ConvexHttpClient } from "convex/browser";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { sanitizeReturnPath } from "@itam/shared";
import { AccessGate } from "~/components/access-gate";
import { Outlet } from "@tanstack/react-router";
import { signInRedirectSearch } from "~/lib/sign-in-company";
import { convexIsPlaceholder } from "~/lib/utils";

export const Route = createFileRoute("/_app")({
  head: () => ({
    meta: [{ title: "Nidus Assets" }],
  }),
  beforeLoad: ({ context, location }) => {
    if (!context.isAuthenticated) {
      throw redirect({
        to: "/sign-in",
        search: signInRedirectSearch(context.hostResolution, sanitizeReturnPath(location.href)),
      });
    }
  },
  // The server render fetches the caller's access with their session token
  // and hands it to the browser as loader data, so the app shell (company
  // name, colors, navigation) is in the first paint and the browser's first
  // render matches it (no hydration mismatch) while its own Convex session
  // attaches. A fresh client per request keeps one caller's token away from
  // concurrent renders.
  loader: async ({ context }) => {
    if (typeof window !== "undefined" || convexIsPlaceholder() || !context.token) {
      return { accessSnapshot: undefined };
    }
    try {
      const client = new ConvexHttpClient(import.meta.env.VITE_CONVEX_URL);
      client.setAuth(context.token);
      return { accessSnapshot: await client.query(api.authz.getMyAccess, {}) };
    } catch {
      return { accessSnapshot: undefined };
    }
  },
  component: () => (
    <AccessGate>
      <Outlet />
    </AccessGate>
  ),
});
