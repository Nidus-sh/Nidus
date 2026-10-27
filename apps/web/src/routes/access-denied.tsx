import { createFileRoute } from "@tanstack/react-router";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { authClient } from "~/lib/auth-client";

export const Route = createFileRoute("/access-denied")({
  validateSearch: (search: Record<string, unknown>) => ({
    reason: typeof search.reason === "string" ? search.reason : undefined,
  }),
  component: AccessDeniedPage,
});

function AccessDeniedPage() {
  const { reason } = Route.useSearch();
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-5 p-6">
      <p className="font-mono text-xs tracking-[0.16em] text-muted-foreground uppercase">
        Access denied
      </p>
      <h1 className="text-3xl font-semibold tracking-tight">
        Your account is signed in, and Nidus still has nothing to grant.
      </h1>
      <Alert>
        <AlertTitle>No role is mapped</AlertTitle>
        <AlertDescription>
          {reason ??
            "Deny by default. An administrator maps an Entra security group object ID to Admin, Manager, Tech, Inventory, or Viewer."}
        </AlertDescription>
      </Alert>
      <p className="text-sm leading-6 text-muted-foreground">
        Email address and display name are not used for authorization. If your
        group was just added, sign out and back in so membership can refresh.
      </p>
      <Button
        type="button"
        variant="outline"
        className="w-fit"
        onClick={() => {
          void authClient.signOut({
            fetchOptions: {
              onSuccess: () => {
                window.location.assign("/sign-in");
              },
            },
          });
        }}
      >
        Sign out
      </Button>
    </main>
  );
}
