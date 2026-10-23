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
} from "@tanstack/react-router";
import type { HostResolution } from "@itam/shared";
import { createServerFn } from "@tanstack/react-start";
import { themeInitScript } from "~/components/theme-toggle";
import { Toaster } from "~/components/ui/sonner";
import { TooltipProvider } from "~/components/ui/tooltip";
import { authClient } from "~/lib/auth-client";
import { getToken } from "~/lib/auth-server";
import { apexFromEnv } from "~/lib/company-host";
import appCss from "~/styles/app.css?url";

const getAuth = createServerFn({ method: "GET" }).handler(async () => {
  return await getToken();
});

const readHost = createServerFn({ method: "GET" }).handler(async (): Promise<HostResolution> => {
  const { getRequestHost, getRequestUrl, setCookie } = await import("@tanstack/react-start/server");
  const { resolveHostWithPreview } = await import("@itam/shared");
  const host = getRequestHost();
  const url = getRequestUrl();
  const resolved = resolveHostWithPreview(host, url.search, apexFromEnv());
  if (resolved.kind === "company") {
    setCookie("itam_company", resolved.slug, { path: "/", sameSite: "lax", httpOnly: false });
  } else if (resolved.kind === "apex" || resolved.kind === "platform") {
    setCookie("itam_company", "", { path: "/", maxAge: 0, sameSite: "lax", httpOnly: false });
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
      { title: "ITAM · Asset operations" },
      {
        name: "description",
        content:
          "Internal IT asset management for tagged devices, stock, and Entra-backed access.",
      },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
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
