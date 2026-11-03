/// <reference types="vite/client" />
import {
  ConvexBetterAuthProvider,
  type AuthClient,
} from "@convex-dev/better-auth/react";
import type { ConvexQueryClient } from "@convex-dev/react-query";
import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
  useRouteContext,
  useRouterState,
} from "@tanstack/react-router";
import { useEffect } from "react";
import { companyCookieDomain, type HostResolution } from "@itam/shared";
import { createServerFn } from "@tanstack/react-start";
import { themeInitScript } from "~/components/theme-toggle";
import { Toaster } from "~/components/ui/sonner";
import { TooltipProvider } from "~/components/ui/tooltip";
import { capturePageview, initAnalytics } from "~/lib/analytics";
import { authClient } from "~/lib/auth-client";
import { getToken } from "~/lib/auth-server";
import { apexFromEnv } from "~/lib/company-host";
import { SITE_NAME, shouldIndex } from "~/lib/seo";
import appCss from "~/styles/app.css?url";

const getAuth = createServerFn({ method: "GET" }).handler(async () => {
  return await getToken();
});

const readHost = createServerFn({ method: "GET" }).handler(async (): Promise<HostResolution> => {
  const { getRequestHost, getRequestUrl, setCookie, setResponseHeader } = await import("@tanstack/react-start/server");
  const { resolveHostWithPreview } = await import("@itam/shared");
  const host = getRequestHost();
  const url = getRequestUrl();
  const apex = apexFromEnv();
  const resolved = resolveHostWithPreview(host, url.search, apex);
  const domain = companyCookieDomain(host, apex);
  const secure = url.protocol === "https:";
  const cookie = {
    path: "/",
    sameSite: "lax" as const,
    httpOnly: false,
    secure,
    ...(domain ? { domain } : {}),
  };
  if (resolved.kind === "company") {
    setCookie("itam_company", resolved.slug, cookie);
  } else if (resolved.kind === "apex" || resolved.kind === "platform") {
    setCookie("itam_company", "", { ...cookie, maxAge: 0 });
  }
  // Only apex marketing pages are indexable. Company subdomains, /platform,
  // and every app route ask crawlers to stay out.
  if (!shouldIndex(resolved.kind, url.pathname)) {
    setResponseHeader("X-Robots-Tag", "noindex, nofollow");
  }
  return resolved;
});

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient;
  convexQueryClient: ConvexQueryClient;
}>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: `${SITE_NAME} · Built by IT, for IT` },
      {
        name: "description",
        content:
          "Nidus is a white-label platform for IT teams, starting with asset and inventory management. Each company has its own subdomain.",
      },
      { property: "og:site_name", content: SITE_NAME },
      { name: "theme-color", content: "#143531" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "icon", href: "/icon-192.png", type: "image/png", sizes: "192x192" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
      { rel: "manifest", href: "/site.webmanifest" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Source+Sans+3:wght@400;500;600;700&display=swap",
      },
    ],
  }),
  beforeLoad: async ({ context }) => {
    const token = await getAuth();
    if (token) {
      context.convexQueryClient.serverHttpClient?.setAuth(token);
    }
    const hostResolution = await readHost();
    return {
      isAuthenticated: !!token,
      token,
      hostResolution,
    };
  },
  component: RootComponent,
});

function RootComponent() {
  const context = useRouteContext({ from: Route.id });
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  useEffect(() => {
    void initAnalytics().then(() => capturePageview(pathname));
  }, [pathname]);
  return (
    <ConvexBetterAuthProvider
      client={context.convexQueryClient.convexClient}
      authClient={authClient as unknown as AuthClient}
      initialToken={context.token}
    >
      <html lang="en" suppressHydrationWarning>
        <head>
          <script dangerouslySetInnerHTML={{ __html: themeInitScript() }} />
          <HeadContent />
        </head>
        <body>
          <TooltipProvider>
            <Outlet />
            <Toaster />
          </TooltipProvider>
          <Scripts />
        </body>
      </html>
    </ConvexBetterAuthProvider>
  );
}
