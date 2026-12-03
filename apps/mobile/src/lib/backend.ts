import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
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

const PRODUCTION: Backend = {
  id: "production",
  label: "Production",
  deployment: "tangible-hummingbird-508",
  convexUrl: "https://tangible-hummingbird-508.convex.cloud",
  siteUrl: "https://tangible-hummingbird-508.convex.site",
};

const DEVELOPMENT: Backend = {
  id: "development",
  label: "Development",
  deployment: "flippant-puma-801",
  convexUrl: "https://flippant-puma-801.convex.cloud",
  siteUrl: "https://flippant-puma-801.convex.site",
};

// A dev-client bundle served by Metro (`__DEV__`) always offers the picker, even when the
// server was started without NIDUS_DEV_BACKENDS; release bundles never have `__DEV__`.
const devBackends = __DEV__ || Constants.expoConfig?.extra?.devBackends === true;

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

/** Production returns through the https App Link / Universal Link only this app can claim. */
export function usesUniversalLinkCallback(backend: Backend) {
  return backend.id === "production";
}
