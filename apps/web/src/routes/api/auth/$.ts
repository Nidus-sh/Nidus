import { createFileRoute } from "@tanstack/react-router";
import { handler } from "~/lib/auth-server";
import { stampCompanyHost } from "~/lib/company-host";

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: ({ request }) => handler(stampCompanyHost(request)),
      POST: ({ request }) => handler(stampCompanyHost(request)),
    },
  },
});
