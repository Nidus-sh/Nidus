import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { cleanCompanySlug } from "./safety";

/**
 * The Convex deployment the app talks to. Release builds contain only
 * production: the dev deployment is compiled in only when the app was built
 * with `NIDUS_DEV_BACKENDS=1` (same rule as the Swift app's
 * `NIDUS_DEV_BACKENDS` flag). Each backend keeps its own saved session.
 */
export type BackendId = "production" | "development";

export type Backend = {
  id: BackendId;
  label: string;
  deployment: string;
  /** Queries, mutations and actions. */
  convexUrl: string;
  /** Better Auth (`/api/auth/*`). */
  siteUrl: string;
};

function makeBackend(id: BackendId, label: string, deployment: string): Backend {
  const slug = deployment.trim();
  return {
    id,
    label,
    deployment: slug,
    convexUrl: slug ? `https://${slug}.convex.cloud` : "",
    siteUrl: slug ? `https://${slug}.convex.site` : "",
  };
}

const extra = Constants.expoConfig?.extra as
  | { devBackends?: boolean; prodConvexDeployment?: string; devConvexDeployment?: string }
  | undefined;

const PRODUCTION = makeBackend(
  "production",
  "Production",
  extra?.prodConvexDeployment || process.env.EXPO_PUBLIC_PROD_CONVEX_DEPLOYMENT || "",
);

const DEVELOPMENT = makeBackend(
  "development",
  "Development",
  extra?.devConvexDeployment || process.env.EXPO_PUBLIC_DEV_CONVEX_DEPLOYMENT || "",
);

// A dev-client bundle served by Metro (`__DEV__`) always offers the picker, even when the
// server was started without NIDUS_DEV_BACKENDS; release bundles never have `__DEV__`.
const devBackends = __DEV__ || extra?.devBackends === true;

export const BACKENDS: Backend[] = devBackends ? [PRODUCTION, DEVELOPMENT] : [PRODUCTION];
export const backendSelectable = BACKENDS.length > 1;

export function backendById(id: string | null | undefined): Backend {
  return BACKENDS.find((backend) => backend.id === id) ?? (devBackends ? DEVELOPMENT : PRODUCTION);
}

const KEY = "nidus.backend";

export async function savedBackend(): Promise<Backend> {
  if (!devBackends) return PRODUCTION;
  return backendById(await AsyncStorage.getItem(KEY).catch(() => null));
}

export async function saveBackend(backend: Backend) {
  await AsyncStorage.setItem(KEY, backend.id).catch(() => undefined);
}

/**
 * Where the Microsoft sign-in page opens: the company subdomain whose
 * `/api/auth/callback/microsoft` is registered in Entra. Dev SSO needs the
 * local web dev server and works only in a simulator or emulator.
 */
export function ssoOrigin(backend: Backend, slug: string) {
  return backend.id === "production" ? `https://${cleanCompanySlug(slug)}.nidus.sh` : "http://127.0.0.1:43123";
}

/**
 * Production iOS returns through the https Universal Link only this app can claim.
 * Android uses `nidus://sso` because Chrome Custom Tabs often keeps same-origin
 * redirects (`nidus.sh/api/auth/mobile/sso/finish` → `nidus.sh/mobile/sso/callback`)
 * inside the browser instead of dispatching an App Link; the code is still bound
 * to this device's PKCE verifier and signed `nidus_mobile_sso` cookie.
 */
export function usesUniversalLinkCallback(backend: Backend) {
  return Platform.OS === "ios" && backend.id === "production";
}
