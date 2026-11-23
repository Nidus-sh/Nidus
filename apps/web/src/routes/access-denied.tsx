import { createFileRoute } from "@tanstack/react-router";
import { AuthHeading, AuthLayout } from "~/components/auth/auth-layout";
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
    <AuthLayout>
      <AuthHeading kicker="Access denied" title="You are signed in, but have no role yet" />
      <div className="flex flex-col gap-5">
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
      </div>
    </AuthLayout>
  );
}
