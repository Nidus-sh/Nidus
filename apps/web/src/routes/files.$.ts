import { createFileRoute } from "@tanstack/react-router";
import { serveFileRequest } from "~/lib/file-store-server";

/**
 * Uploaded files (asset photos, invoices, logos, favicons) in R2. Convex signs
 * every upload, read and delete; see packages/shared/src/fileStore.ts.
 */
export const Route = createFileRoute("/files/$")({
  server: {
    handlers: {
      GET: ({ request }) => serveFileRequest(request),
      HEAD: ({ request }) => serveFileRequest(request),
      POST: ({ request }) => serveFileRequest(request),
      PUT: ({ request }) => serveFileRequest(request),
      OPTIONS: ({ request }) => serveFileRequest(request),
    },
  },
});
