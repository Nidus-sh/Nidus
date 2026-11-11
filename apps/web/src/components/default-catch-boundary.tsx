import { readConvexError } from "@itam/shared";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { Link } from "@tanstack/react-router";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";

function errorMessage(error: unknown) {
  return readConvexError(error, "Something went wrong");
}

export function DefaultCatchBoundary({ error, reset }: ErrorComponentProps) {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-4 p-6">
      <Alert variant="destructive">
        <AlertTitle>This page could not be loaded</AlertTitle>
        <AlertDescription>{errorMessage(error)}</AlertDescription>
      </Alert>
      <div className="flex gap-2">
        <Button type="button" variant="outline" onClick={() => reset()}>
          Try again
        </Button>
        <Button asChild>
          <Link to="/sign-in">Back to sign in</Link>
        </Button>
      </div>
    </main>
  );
}
