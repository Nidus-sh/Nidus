import { resolveRequestHost } from "@itam/shared";
import { apexFromEnv, requestHost } from "~/lib/company-host";

/** Host kind for a raw server-route request (robots.txt, sitemap.xml). */
export function requestHostKind(request: Request) {
  return resolveRequestHost(requestHost(request), apexFromEnv()).kind;
}
