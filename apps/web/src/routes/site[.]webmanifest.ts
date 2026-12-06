import { createFileRoute } from "@tanstack/react-router";
import { manifestResponse } from "~/lib/manifest-response";

/** Older manifest URL, kept so earlier installs and cached pages still resolve. */
export const Route = createFileRoute("/site.webmanifest")({
  server: {
    handlers: {
      GET: ({ request }) => manifestResponse(request),
    },
  },
});
