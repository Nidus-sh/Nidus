import { readConvexError, reportFailure } from "@itam/shared";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";

/**
 * The page's error, with a code an operator can look up. A failure whose text
 * we wrote ourselves still crashed the page, so it is reported too.
 */
function useShownError(error: unknown) {
  const [shown] = useState(() => {
    const message = readConvexError(error, "Something went wrong");
    if (/Error code NX-[0-9A-F]{8}$/.test(message)) return message;
    const code = reportFailure(error, message);
    return `${message.replace(/[.!]?$/, ".")} Error code ${code}`;
  });
  return shown;
}

export function DefaultCatchBoundary({ error, reset }: ErrorComponentProps) {
  const shown = useShownError(error);
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-4 p-6">
      <Alert variant="destructive">
        <AlertTitle>This page could not be loaded</AlertTitle>
        <AlertDescription>{shown}</AlertDescription>
      </Alert>
      <div className="flex gap-2">
        <Button type="button" variant="outline" onClick={() => reset()}>
          Try again
        </Button>
        {/* A full load of home: the app sends signed-out visitors to sign in and everyone else to their dashboard. */}
        <Button asChild>
          <a href="/">Go to home</a>
        </Button>
      </div>
    </main>
  );
}
