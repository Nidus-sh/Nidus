import { readConvexError } from "@itam/shared";
import { useState } from "react";
import { BrandMark } from "~/components/brand-mark";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { authClient } from "~/lib/auth-client";
import { localPasswordProblem } from "~/lib/password-policy";

/**
 * Shown by AccessGate while the signed-in user still holds an
 * operator-issued temporary password. The server refuses every other
 * company query until this succeeds (PASSWORD_CHANGE_REQUIRED), so this
 * screen renders without the app shell.
 */
export function ChangePasswordScreen({ email }: { email: string | null }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 p-6">
      <BrandMark />
      <Card>
        <CardHeader>
          <CardTitle>Choose a new password</CardTitle>
          <CardDescription>
            You signed in with a temporary password. Set your own password to continue.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              const problem = localPasswordProblem(next, email) ?? (next !== confirm ? "The new passwords do not match." : null);
              if (problem) {
                setError(problem);
                return;
              }
              setPending(true);
              setError(null);
              void authClient
                .$fetch<{ ok: boolean }>("/company/change-password", {
                  method: "POST",
                  body: { currentPassword: current, newPassword: next },
                })
                .then((result) => {
                  if (result.error) {
                    throw new Error(result.error.message || "Password change failed.");
                  }
                  // Reload so every query re-runs with the flag cleared.
                  window.location.reload();
                })
                .catch((caught: unknown) => {
                  setError(readConvexError(caught, "Password change failed."));
                  setPending(false);
                });
            }}
          >
            {error ? (
              <Alert variant="destructive">
                <AlertTitle>Password not changed</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
            {email ? <input type="email" autoComplete="username" value={email} readOnly hidden /> : null}
            <Field>
              <FieldLabel htmlFor="current-password">Temporary password</FieldLabel>
              <Input id="current-password" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-password">New password</FieldLabel>
              <Input id="new-password" type="password" autoComplete="new-password" minLength={12} maxLength={128} value={next} onChange={(e) => setNext(e.target.value)} required />
              <FieldDescription>12 to 128 characters, and not your email address.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="confirm-password">Confirm new password</FieldLabel>
              <Input id="confirm-password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
            </Field>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save password and continue"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                void authClient.signOut({ fetchOptions: { onSuccess: () => window.location.assign("/sign-in") } });
              }}
            >
              Sign out
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
