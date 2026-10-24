import { Link } from "@tanstack/react-router";
import { Button } from "~/components/ui/button";

export function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-4 p-6">
      <p className="font-mono text-xs tracking-wide text-muted-foreground uppercase">
        404
      </p>
      <h1 className="text-2xl font-semibold tracking-tight">That page is not in Nidus</h1>
      <p className="text-sm text-muted-foreground">
        The address does not match a dashboard, asset, or administration route.
      </p>
      <Button asChild className="w-fit">
        <Link to="/dashboard">Go to the dashboard</Link>
      </Button>
    </main>
  );
}
