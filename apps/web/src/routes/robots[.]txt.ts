import { createFileRoute } from "@tanstack/react-router";
import { buildRobotsTxt } from "~/lib/seo";
import { siteOrigin } from "~/lib/seo-head";
import { requestHostKind } from "~/lib/seo-request";

export const Route = createFileRoute("/robots.txt")({
  server: {
    handlers: {
      GET: ({ request }) => {
        // Company subdomains and the platform console are never crawled.
        const indexable = requestHostKind(request) === "apex";
        return new Response(buildRobotsTxt(siteOrigin(), indexable), {
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "cache-control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
