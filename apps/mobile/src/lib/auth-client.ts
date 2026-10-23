import { expoClient } from "@better-auth/expo/client";
import { convexClient } from "@convex-dev/better-auth/client/plugins";
import { MOBILE_SCHEME } from "@itam/shared";
import { createAuthClient } from "better-auth/react";
import * as SecureStore from "expo-secure-store";
import { loadCompanySlug } from "./company";

const authBaseUrl = process.env.EXPO_PUBLIC_AUTH_BASE_URL;

if (!authBaseUrl) {
  throw new Error("EXPO_PUBLIC_AUTH_BASE_URL is not set.");
}

/**
 * Session cookies live in expo-secure-store under the `itam` prefix.
 * The Expo plugin turns OAuth callbacks into itam:// deep links.
 * The company slug is sent so the shared deployment loads that tenant's Entra app.
 */
export const authClient = createAuthClient({
  baseURL: authBaseUrl,
  plugins: [
    expoClient({
      scheme: MOBILE_SCHEME,
      storagePrefix: MOBILE_SCHEME,
      storage: SecureStore,
    }),
    convexClient(),
  ],
  fetchOptions: {
    customFetchImpl: async (input, init) => {
      const headers = new Headers(init?.headers);
      const slug = await loadCompanySlug();
      if (slug) {
        headers.set("x-itam-company", slug);
      }
      return fetch(input, { ...init, headers });
    },
  },
});
