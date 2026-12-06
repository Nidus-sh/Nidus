import { convexClient } from "@convex-dev/better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { getCompanySlug } from "~/lib/company-session";

export const authClient = createAuthClient({
  plugins: [convexClient()],
  fetchOptions: {
    customFetchImpl: (input, init) => {
      const headers = new Headers(init?.headers);
      const slug = getCompanySlug();
      if (slug) {
        headers.set("x-itam-company", slug);
      }
      return fetch(input, { ...init, headers });
    },
  },
});
