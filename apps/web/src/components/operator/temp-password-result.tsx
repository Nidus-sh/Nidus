import { useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";

export type TempPasswordOutcome =
  | { delivery: "email"; reason: null; temporaryPassword: null; ownerEmail: string }
  | {
      delivery: "shown";
      reason: "email_not_configured" | "email_failed" | "dry_run";
      temporaryPassword: string;
      ownerEmail: string;
    };

const REASON: Record<"email_not_configured" | "email_failed" | "dry_run", string> = {
  email_not_configured: "Email delivery is not set up yet, so the password is shown here instead.",
  email_failed: "The email did not send, so the password is shown here instead.",
  dry_run: "Notifications are in dry-run mode, so no email was sent.",
};

/**
 * One-time display of an owner's temporary password. The value lives only in
 * this component's props (React state of the dialog); it is never stored or
 * logged, and closing the dialog drops it.
 */
export function TempPasswordResult({ outcome, signInUrl }: { outcome: TempPasswordOutcome; signInUrl?: string }) {
  const [copied, setCopied] = useState(false);
  if (outcome.delivery === "email") {
    return (
      <Alert>
        <AlertTitle>Temporary password emailed</AlertTitle>
        <AlertDescription>
          It was sent to {outcome.ownerEmail}. They must choose a new password after they sign in.
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <div className="grid gap-3">
      <Alert variant="destructive">
        <AlertTitle>This password won&apos;t be shown again</AlertTitle>
        <AlertDescription>
          {REASON[outcome.reason]} Copy it now and give it to {outcome.ownerEmail} over a channel you trust. They must
          choose a new password after they sign in.
        </AlertDescription>
      </Alert>
      <div className="flex items-center gap-2">
        <code
          className="flex-1 select-all rounded-md border bg-muted px-3 py-2 font-mono text-sm tracking-wide"
          data-testid="temp-password"
        >
          {outcome.temporaryPassword}
        </code>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            void navigator.clipboard
              .writeText(outcome.temporaryPassword)
              .then(() => setCopied(true))
              .catch(() => setCopied(false));
          }}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Sign-in email: {outcome.ownerEmail}
        {signInUrl ? <> · Sign-in page: {signInUrl}</> : null}
      </p>
    </div>
  );
}
