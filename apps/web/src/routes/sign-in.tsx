import { api } from "@itam/convex/api";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useConvexConnectionState, useQuery } from "convex/react";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { authClient } from "~/lib/auth-client";
import { convexIsPlaceholder } from "~/lib/utils";

export const Route = createFileRoute("/sign-in")({
  beforeLoad: ({ context }) => {
    if (context.isAuthenticated) {
      throw redirect({ to: "/dashboard" });
    }
  },
  component: SignInPage,
});

function SignInPage() {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const placeholder = convexIsPlaceholder();
  const connection = useConvexConnectionState();
  const health = useQuery(api.system.health, placeholder ? "skip" : {});

  return (
    <main className="grid min-h-screen lg:grid-cols-[1.1fr_0.9fr]">
      <section className="flex flex-col justify-between bg-sidebar px-6 py-8 text-sidebar-foreground md:px-10">
        <div>
          <p className="font-mono text-xs tracking-[0.2em] text-sidebar-primary uppercase">
            IT asset management
          </p>
          <h1 className="mt-6 max-w-md text-4xl font-semibold tracking-tight">
            Tagged devices and stock, with a human on every custody change.
          </h1>
          <p className="mt-4 max-w-md text-sm leading-6 text-sidebar-foreground/75">
            Intune and Datto can suggest a match. They never create an asset or
            assign it. Access is an Entra security group mapped to an ITAM role,
            or it is denied.
          </p>
        </div>
        <p className="mt-10 font-mono text-xs text-sidebar-foreground/60">
          Organization tenant only
        </p>
      </section>
      <section className="flex flex-col justify-center gap-6 px-6 py-10 md:px-12">
        <div className="flex flex-col gap-2">
          <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
          <p className="text-sm text-muted-foreground">
            Use the Microsoft account in your organization directory. Conditional
            Access and MFA stay with Entra.
          </p>
        </div>
        {placeholder ? (
          <Alert>
            <AlertTitle>Convex is still a placeholder</AlertTitle>
            <AlertDescription>
              Set VITE_CONVEX_URL and VITE_CONVEX_SITE_URL in apps/web/.env.local,
              then restart the web app. Sign-in also needs the Microsoft variables
              on the Convex deployment.
            </AlertDescription>
          </Alert>
        ) : (
          <p className="font-mono text-xs text-muted-foreground">
            {connection.isWebSocketConnected && health?.ok
              ? "Connected to Convex"
              : "Connecting to Convex…"}
          </p>
        )}
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>Microsoft sign-in did not complete</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <Button
          type="button"
          disabled={pending}
          onClick={() => {
            setPending(true);
            setError(null);
            void authClient
              .signIn.social({
                provider: "microsoft",
                callbackURL: "/dashboard",
              })
              .then((result) => {
                if (result.error) {
                  setError(result.error.message ?? "Microsoft sign-in failed.");
                  setPending(false);
                }
              })
              .catch((caught: unknown) => {
                setError(caught instanceof Error ? caught.message : "Microsoft sign-in failed.");
                setPending(false);
              });
          }}
        >
          {pending ? "Redirecting to Microsoft…" : "Continue with Microsoft"}
        </Button>
        <p className="text-xs leading-5 text-muted-foreground">
          Redirect URI for the Entra app registration: {import.meta.env.VITE_SITE_URL}
          /api/auth/callback/microsoft. The flow uses the authorization code with PKCE.
        </p>
      </section>
    </main>
  );
}
