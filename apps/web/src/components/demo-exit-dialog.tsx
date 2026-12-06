import { api } from "@itam/convex/api";
import { DEMO_FEEDBACK_LIMITS, readConvexError, validateDemoFeedback, type DemoFeedbackInput } from "@itam/shared";
import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";

const SENT_KEY = "nidus.demoFeedbackSent";

/** True once this browser has sent demo feedback, so the next exit doesn't ask again. */
export function demoFeedbackSent() {
  try {
    return window.localStorage.getItem(SENT_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberSent() {
  try {
    window.localStorage.setItem(SENT_KEY, "1");
  } catch {
    // Private mode: they may be asked again next time.
  }
}

/**
 * Asked when a visitor exits the public demo: their email, what they thought,
 * and what they wish it had. Sending is optional; either button leaves the demo.
 */
export function DemoExitDialog({
  open,
  onOpenChange,
  onExit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onExit: () => void;
}) {
  const submit = useMutation(api.demoFeedback.submit);
  const [draft, setDraft] = useState<DemoFeedbackInput>({ email: "", thoughts: "", wish: "" });
  const [error, setError] = useState<{ field: keyof DemoFeedbackInput | "form"; message: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  useEffect(() => {
    if (!sent) return;
    const timer = window.setTimeout(onExit, 1500);
    return () => window.clearTimeout(timer);
  }, [sent, onExit]);

  const set = (field: keyof DemoFeedbackInput) => (event: { target: { value: string } }) => {
    setDraft((current) => ({ ...current, [field]: event.target.value }));
    if (error?.field === field) setError(null);
  };

  async function send() {
    const checked = validateDemoFeedback(draft);
    if (!checked.ok) {
      setError(checked);
      return;
    }
    setPending(true);
    setError(null);
    try {
      await submit({ ...checked.value, path: window.location.pathname });
      rememberSent();
      setSent(true);
    } catch (caught) {
      setError({ field: "form", message: readConvexError(caught, "We couldn't send that. You can still exit.") });
    } finally {
      setPending(false);
    }
  }

  const fieldError = (field: keyof DemoFeedbackInput) => (error?.field === field ? error.message : null);

  return (
    <Dialog open={open} onOpenChange={(next) => (pending || sent ? undefined : onOpenChange(next))}>
      <DialogContent>
        {sent ? (
          <DialogHeader>
            <DialogTitle>Thanks for the feedback</DialogTitle>
            <DialogDescription>We read every note. Taking you back to the Nidus home page…</DialogDescription>
          </DialogHeader>
        ) : (
          <form
            className="grid gap-4"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <DialogHeader>
              <DialogTitle>Before you go</DialogTitle>
              <DialogDescription>How was the demo? Leave your email and we may follow up. It takes a minute, and you can skip it.</DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <Field data-invalid={fieldError("email") ? true : undefined}>
                <FieldLabel htmlFor="demo-feedback-email">Email</FieldLabel>
                <Input
                  id="demo-feedback-email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  maxLength={DEMO_FEEDBACK_LIMITS.email}
                  placeholder="you@company.com"
                  value={draft.email}
                  onChange={set("email")}
                  aria-invalid={fieldError("email") ? true : undefined}
                />
                {fieldError("email") ? <FieldError>{fieldError("email")}</FieldError> : null}
              </Field>
              <Field data-invalid={fieldError("thoughts") ? true : undefined}>
                <FieldLabel htmlFor="demo-feedback-thoughts">What did you think?</FieldLabel>
                <Textarea
                  id="demo-feedback-thoughts"
                  rows={3}
                  maxLength={DEMO_FEEDBACK_LIMITS.thoughts}
                  placeholder="What worked, what was confusing"
                  value={draft.thoughts}
                  onChange={set("thoughts")}
                  aria-invalid={fieldError("thoughts") ? true : undefined}
                />
                {fieldError("thoughts") ? <FieldError>{fieldError("thoughts")}</FieldError> : null}
              </Field>
              <Field data-invalid={fieldError("wish") ? true : undefined}>
                <FieldLabel htmlFor="demo-feedback-wish">Anything you wish it had?</FieldLabel>
                <Textarea
                  id="demo-feedback-wish"
                  rows={3}
                  maxLength={DEMO_FEEDBACK_LIMITS.wish}
                  placeholder="A feature, an integration, a report"
                  value={draft.wish}
                  onChange={set("wish")}
                  aria-invalid={fieldError("wish") ? true : undefined}
                />
                {fieldError("wish") ? <FieldError>{fieldError("wish")}</FieldError> : null}
              </Field>
            </FieldGroup>
            {error?.field === "form" ? <p className="text-sm text-destructive">{error.message}</p> : null}
            <DialogFooter>
              <Button type="button" variant="ghost" disabled={pending} onClick={onExit}>
                Skip and exit
              </Button>
              <Button type="submit" disabled={pending}>
                Send and exit
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
