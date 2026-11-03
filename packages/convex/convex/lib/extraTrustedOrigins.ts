/**
 * Parses `ITAM_EXTRA_TRUSTED_ORIGINS`: a comma-separated list of exact Expo Go
 * origins (for example `exp://abc-anonymous-8081.exp.direct`) to trust in addition
 * to the built-in list. It exists so one Expo Go dev server can be tested against
 * a deployment without `ITAM_TRUST_EXPO_DEV=true`, which trusts every `exp://` origin.
 *
 * Only `exp://` entries with a non-empty host and no wildcard are kept. Anything
 * else (http, https, custom schemes, `*`, blanks) is ignored, so this variable can
 * never widen trust for web origins.
 */
export const EXTRA_TRUSTED_ORIGINS_ENV = "ITAM_EXTRA_TRUSTED_ORIGINS";

const EXPO_SCHEME = "exp://";

export function parseExtraTrustedOrigins(raw: string | undefined | null): string[] {
  if (!raw) {
    return [];
  }
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const entry = part.trim();
    if (!entry.toLowerCase().startsWith(EXPO_SCHEME)) {
      continue;
    }
    if (entry.includes("*")) {
      continue;
    }
    const rest = entry.slice(EXPO_SCHEME.length);
    if (rest.trim() === "" || /\s/.test(rest) || rest.startsWith("/")) {
      continue;
    }
    const normalized = EXPO_SCHEME + rest.replace(/\/+$/, "");
    if (normalized === EXPO_SCHEME || out.includes(normalized)) {
      continue;
    }
    out.push(normalized);
  }
  return out;
}

export function extraTrustedOriginsFromEnv(): string[] {
  return parseExtraTrustedOrigins(process.env[EXTRA_TRUSTED_ORIGINS_ENV]);
}
