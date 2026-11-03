import { resolveRequestHost } from "@itam/shared";
import { apexFromEnv } from "~/lib/company-host";

/** Host kind for a raw server-route request (robots.txt, sitemap.xml). */
export function requestHostKind(request: Request) {
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || url.host;
  return resolveRequestHost(host, apexFromEnv()).kind;
}
