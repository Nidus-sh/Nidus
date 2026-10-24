import { api } from "@itam/convex/api";
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useConvexAuth, useQuery } from "convex/react";
import { useEffect } from "react";
import { OperatorShell } from "~/components/operator/shell";
import { Skeleton } from "~/components/ui/skeleton";
import { setCompanySlug } from "~/lib/company-session";

export const Route = createFileRoute("/platform/_console")({
  beforeLoad: ({ context }) => {
    if (!context.isAuthenticated) {
      throw redirect({ to: "/platform/sign-in" });
    }
  },
  component: ConsoleLayout,
});

function ConsoleLayout() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const session = useQuery(api.platform.session, isAuthenticated ? {} : "skip");

  useEffect(() => {
    setCompanySlug("");
  }, []);

  useEffect(() => {
    if (isLoading) {
      return;
    }
    if (!isAuthenticated) {
      window.location.assign("/platform/sign-in");
      return;
    }
    if (session && session.state !== "ready") {
      window.location.assign("/platform/sign-in");
    }
  }, [isAuthenticated, isLoading, session]);

  if (isLoading || !isAuthenticated || !session || session.state !== "ready") {
    return (
      <main className="mx-auto flex max-w-3xl flex-col gap-3 px-6 py-16">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-72" />
        <p className="text-sm text-muted-foreground">Checking the operator session…</p>
      </main>
    );
  }

  return (
    <OperatorShell displayName={session.displayName} email={session.email}>
      <Outlet />
    </OperatorShell>
  );
}
