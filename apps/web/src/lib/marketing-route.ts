import { redirect } from "@tanstack/react-router";
import type { HostResolution } from "@itam/shared";

/**
 * Marketing pages live only on the apex host. A company subdomain goes to its
 * own sign-in (via "/"), and the platform host goes to the operator console.
 */
export function apexOnly({ context }: { context: { hostResolution: HostResolution } }) {
  if (context.hostResolution.kind === "company") {
    throw redirect({ to: "/" });
  }
  if (context.hostResolution.kind === "platform") {
    throw redirect({ to: "/platform" });
  }
}
