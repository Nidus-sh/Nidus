import { createFileRoute } from "@tanstack/react-router";
import { handler } from "~/lib/auth-server";
import { stampCompanyHost } from "~/lib/company-host";
import { withWorkerProof } from "~/lib/worker-proxy";

/** Better Auth's own error page is unbranded; send people to ours on the same host. */
function brandedErrorRedirect(request: Request) {
  const url = new URL(request.url);
  if (url.pathname !== "/api/auth/error") return null;
  const target = new URL("/auth-error", url);
  const error = url.searchParams.get("error");
  if (error) target.searchParams.set("error", error);
  return Response.redirect(target.toString(), 302);
}

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        brandedErrorRedirect(request) ?? handler(await withWorkerProof(stampCompanyHost(request))),
      POST: async ({ request }) => handler(await withWorkerProof(stampCompanyHost(request))),
    },
  },
});
