import { createFileRoute } from "@tanstack/react-router";
import { BrandLockup } from "~/components/brand-mark";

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
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 px-6 text-center">
      <BrandLockup />
      <h1 className="text-2xl font-semibold">Return to the Nidus app</h1>
      <p className="text-sm text-muted-foreground">
        Sign-in finished in the browser. Switch back to the Nidus app. If it does not continue, start Microsoft sign-in again from the app.
      </p>
    </main>
  );
}
