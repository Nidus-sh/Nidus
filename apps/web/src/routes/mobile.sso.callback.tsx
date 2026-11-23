import { createFileRoute } from "@tanstack/react-router";
import { AuthHeading, AuthLayout } from "~/components/auth/auth-layout";

/**
 * The Microsoft sign-in return for the iOS app (a Universal Link). The app
 * normally catches it before this page loads; if it opens in a browser, the
 * one-time code here is useless without the app's verifier, and expires in
 * two minutes.
 */
export const Route = createFileRoute("/mobile/sso/callback")({
  head: () => ({ meta: [{ title: "Return to the app · Nidus" }, { name: "robots", content: "noindex" }] }),
  component: CallbackPage,
});

function CallbackPage() {
  return (
    <AuthLayout>
      <AuthHeading kicker="Signed in" title="Return to the Nidus app">
        Sign-in finished in the browser. Switch back to the Nidus app. If it does not continue, start Microsoft sign-in again from the app.
      </AuthHeading>
    </AuthLayout>
  );
}
