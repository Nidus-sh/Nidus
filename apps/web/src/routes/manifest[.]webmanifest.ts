import { createFileRoute } from "@tanstack/react-router";
import { manifestResponse } from "~/lib/manifest-response";

/** Per-host web app manifest (company subdomains get their own name and icon). */
export const Route = createFileRoute("/manifest.webmanifest")({
  server: {
    handlers: {
      GET: ({ request }) => manifestResponse(request),
    },
  },
});
