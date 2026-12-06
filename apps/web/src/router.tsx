import { ConvexQueryClient } from "@convex-dev/react-query";
import { api } from "@itam/convex/api";
import { setErrorReporter } from "@itam/shared";
import { QueryClient, notifyManager } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { DefaultCatchBoundary } from "~/components/default-catch-boundary";
import { NotFound } from "~/components/not-found";
import { requestCspNonce } from "~/lib/csp-nonce";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  if (typeof document !== "undefined") {
    notifyManager.setScheduler(window.requestAnimationFrame);
  }

  const convexUrl = import.meta.env.VITE_CONVEX_URL;
  if (!convexUrl) {
    throw new Error("VITE_CONVEX_URL is not set");
  }

  // The server render hands the browser a fresh Convex token (`initialToken` in __root.tsx). Reuse it
  // once the server confirms it, instead of fetching another at once: that second token re-ran every
  // authenticated query and added a round trip before pages filled in, which slow networks felt most.
  const convexQueryClient = new ConvexQueryClient(convexUrl, { initialAuthTokenReuse: true });
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        queryKeyHashFn: convexQueryClient.hashFn(),
        queryFn: convexQueryClient.queryFn(),
      },
    },
  });
  convexQueryClient.connect(queryClient);

  if (typeof window !== "undefined") {
    // Every error code a person is shown is recorded once, so an operator can look it up.
    setErrorReporter((report) => {
      void convexQueryClient.convexClient
        .mutation(api.clientErrors.report, {
          ...report,
          path: window.location.pathname.slice(0, 300),
          host: window.location.host,
          userAgent: navigator.userAgent.slice(0, 300),
        })
        .catch(() => undefined);
    });
  }

  const router = createRouter({
    routeTree,
    defaultPreload: "intent",
    context: { queryClient, convexQueryClient },
    scrollRestoration: true,
    defaultErrorComponent: DefaultCatchBoundary,
    defaultNotFoundComponent: NotFound,
    // The page CSP allows only scripts that carry this response's nonce (src/start.ts).
    ssr: { nonce: requestCspNonce() },
  });

  setupRouterSsrQueryIntegration({
    router,
    queryClient,
  });

  return router;
}
