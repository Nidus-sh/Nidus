import { parseSignupPlan, signInCallbackUrl, signupPlanProps } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MarketingFooter, MarketingHeader } from "~/components/marketing/site-header";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { track } from "~/lib/analytics";
import { authClient } from "~/lib/auth-client";
import { apexFromEnv } from "~/lib/company-host";

export const Route = createFileRoute("/start_/confirm")({
  head: () => ({
    meta: [
      { title: "Confirm your email · Nidus" },
      { name: "robots", content: "noindex, nofollow" },
      // The token is in the URL: never send it to other sites.
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): { token?: string } =>
    typeof search.token === "string" && search.token ? { token: search.token } : {},
  component: ConfirmPage,
});

type State =
  | { kind: "checking" }
  | { kind: "signed_in" }
  | { kind: "creating" }
  | { kind: "used"; slug: string | null }
  | { kind: "error"; message: string };

function companyHref(slug: string, path: string) {
  return signInCallbackUrl({ slug, apexDomain: apexFromEnv(), pageUrl: window.location.href, returnTo: path });
}

/**
 * The emailed signup link (Convex `signup.ts`). Opening it is not enough:
 * the page posts the token, so mail scanners that fetch links create nothing.
 * On success the owner is signed in and sent to their company host.
 */
function ConfirmPage() {
  const { token } = Route.useSearch();
  const [state, setState] = useState<State>({ kind: "checking" });
  const started = useRef(false);

  async function confirm() {
    if (!token) {
      setState({ kind: "error", message: "This link is missing its code. Open the link from the email again." });
      return;
    }
    setState({ kind: "creating" });
    try {
      const response = await fetch("/api/auth/signup/confirm", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        status?: string;
        slug?: string | null;
        landing?: string;
        plan?: unknown;
        message?: string;
      } | null;
      if (!response.ok) {
        setState({ kind: "error", message: payload?.message || "That link did not work. Start again to get a new one." });
        return;
      }
      if (!payload?.ok || !payload.slug) {
        setState({ kind: "used", slug: payload?.slug ?? null });
        return;
      }
      const plan = parseSignupPlan(payload.plan);
      if (plan) track("signup_completed", signupPlanProps(plan));
      // Drop the token from history before leaving.
      window.history.replaceState(null, "", "/start/confirm");
      window.location.assign(companyHref(payload.slug, payload.landing ?? "/dashboard"));
    } catch {
      setState({ kind: "error", message: "That did not go through. Check your connection and try again." });
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void authClient
      .getSession()
      .catch(() => null)
      .then((current) => {
        if (current?.data?.session) setState({ kind: "signed_in" });
        else void confirm();
      });
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <MarketingHeader />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-16 sm:px-6">
        <p className="font-mono text-xs tracking-[0.18em] text-primary uppercase">Get started</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-balance">Creating your company</h1>
        <div className="mt-8">
          {state.kind === "checking" || state.kind === "creating" ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Confirming your email and setting things up…
            </p>
          ) : null}
          {state.kind === "signed_in" ? (
            <div className="space-y-4">
              <Alert>
                <AlertTitle>You are already signed in</AlertTitle>
                <AlertDescription>Creating the new company signs you out of your current one on this browser.</AlertDescription>
              </Alert>
              <Button size="lg" onClick={() => void confirm()}>
                Create my company
              </Button>
            </div>
          ) : null}
          {state.kind === "used" ? (
            <div className="space-y-4">
              <Alert>
                <AlertTitle>Your email is already confirmed</AlertTitle>
                <AlertDescription>This link was used and the company exists. Sign in with your email and password.</AlertDescription>
              </Alert>
              {state.slug ? (
                <Button size="lg" onClick={() => window.location.assign(companyHref(state.slug!, "/dashboard"))}>
                  Sign in
                </Button>
              ) : (
                <Button asChild size="lg">
                  <Link to="/sign-in">Sign in</Link>
                </Button>
              )}
            </div>
          ) : null}
          {state.kind === "error" ? (
            <div className="space-y-4">
              <Alert variant="destructive">
                <AlertTitle>That link did not work</AlertTitle>
                <AlertDescription>{state.message}</AlertDescription>
              </Alert>
              <Button asChild size="lg">
                <Link to="/start">Start again</Link>
              </Button>
            </div>
          ) : null}
        </div>
      </main>
      <MarketingFooter />
    </div>
  );
}
