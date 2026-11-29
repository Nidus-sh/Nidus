import { useRouter } from "@tanstack/react-router";
import { getGlobalStartContext } from "@tanstack/react-start";

/** This server render's CSP nonce (set by the middleware in src/start.ts). Undefined in the browser and in dev. */
export function requestCspNonce(): string | undefined {
  if (typeof window !== "undefined") return undefined;
  try {
    const nonce = (getGlobalStartContext() as { cspNonce?: unknown } | undefined)?.cspNonce;
    return typeof nonce === "string" ? nonce : undefined;
  } catch {
    return undefined;
  }
}

/** The nonce for a hand-written inline `<script>`, so the page CSP lets it run. */
export function useCspNonce() {
  return useRouter().options.ssr?.nonce;
}
