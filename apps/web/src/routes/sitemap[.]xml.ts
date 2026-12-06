import { createFileRoute } from "@tanstack/react-router";
import { buildSitemapXml, MARKETING_LASTMOD, MARKETING_PAGES } from "~/lib/seo";
import { siteOrigin } from "~/lib/seo-head";
import { requestHostKind } from "~/lib/seo-request";

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: ({ request }) => {
        if (requestHostKind(request) !== "apex") {
          return new Response("Not found", {
            status: 404,
            headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex" },
          });
        }
        return new Response(buildSitemapXml(siteOrigin(), MARKETING_PAGES, MARKETING_LASTMOD), {
          headers: {
            "content-type": "application/xml; charset=utf-8",
            "cache-control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
