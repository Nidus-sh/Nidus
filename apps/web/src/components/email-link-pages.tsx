import { readConvexError } from "@itam/shared";
import { api } from "@itam/convex/api";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { CheckCircle2, MailCheck } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { BrandLockup } from "~/components/brand-mark";
import { ThemeToggle } from "~/components/theme-toggle";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { setCompanySlug } from "~/lib/company-session";
import { localPasswordProblem } from "~/lib/password-policy";

export type LinkAudience = "company" | "operator";

/** Centered card used by every emailed-link page. */
export function AuthShell({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-10">
      <div className="flex items-center justify-between">
        <BrandLockup />
        <ThemeToggle />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </main>
  );
}

async function messageFrom(response: Response, fallback: string) {
  try {
    const payload = (await response.json()) as { message?: unknown };
    if (typeof payload.message === "string" && payload.message.length > 0 && payload.message.length < 240) return payload.message;
  } catch {
    // Not JSON.
  }
  return fallback;
}

async function postAuth(path: string, body: Record<string, string>, companySlug: string | null) {
  const response = await fetch(`/api/auth${path}`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json", ...(companySlug ? { "x-itam-company": companySlug } : {}) },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(await messageFrom(response, "That did not work. Try again."));
  return response;
}

/** "Forgot password": always answers the same way, whether or not the account exists. */
export function ForgotPasswordPage({ audience, initialCompany }: { audience: LinkAudience; initialCompany?: string }) {
  const [company, setCompany] = useState(initialCompany ?? "");
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signInHref = audience === "operator" ? "/platform/sign-in" : "/sign-in";
  const companyFixed = audience === "company" && Boolean(initialCompany);

  if (done) {
    return (
      <AuthShell title="Check your email">
        <div className="flex flex-col gap-4 text-sm">
          <MailCheck className="size-8 text-primary" aria-hidden />
          <p>
            If <span className="font-medium">{email}</span> belongs to {audience === "operator" ? "an operator account" : "a confirmed account in this company"}, a
            link to choose a new password is on its way. It works once and expires in 30 minutes.
          </p>
          {audience === "company" ? (
            <p className="text-muted-foreground">
              No email after a few minutes? Your address may not be confirmed yet, or your company signs in with Microsoft. Ask a company admin to send you a reset link.
            </p>
          ) : null}
          <Button asChild variant="outline">
            <Link to={signInHref}>Back to sign-in</Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Reset your password"
      description={audience === "operator" ? "Platform operators: we'll email you a link." : "Enter the email you sign in with. We'll email you a link."}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const slug = company.trim().toLowerCase();
          if (audience === "company" && slug.length < 2) {
            setError("Enter your company slug.");
            return;
          }
          setPending(true);
          setError(null);
          if (audience === "company") setCompanySlug(slug);
          void postAuth(
            audience === "operator" ? "/operator/password-reset/request" : "/company/password-reset/request",
            { email: email.trim() },
            audience === "company" ? slug : null,
          )
            .then(() => setDone(true))
            .catch((caught: unknown) => setError(readConvexError(caught, "Request failed.")))
            .finally(() => setPending(false));
        }}
      >
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        {audience === "company" && !companyFixed ? (
          <Field>
            <FieldLabel htmlFor="forgot-company">Company slug</FieldLabel>
            <Input id="forgot-company" value={company} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="northwind" onChange={(e) => setCompany(e.target.value)} required />
          </Field>
        ) : null}
        <Field>
          <FieldLabel htmlFor="forgot-email">Email</FieldLabel>
          <Input id="forgot-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Button type="submit" disabled={pending}>
          {pending ? "Sending…" : "Email me a link"}
        </Button>
        <Button asChild variant="ghost">
          <Link to={signInHref}>Back to sign-in</Link>
        </Button>
      </form>
    </AuthShell>
  );
}

/** Reset-password and accept-invite landing: choose a password from an emailed link. */
export function SetPasswordFromLinkPage({ audience, token, mode }: { audience: LinkAudience; token: string; mode: "reset" | "invite" }) {
  const info = useQuery(api.emails.tokenInfo, token ? { token } : "skip");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signInHref = audience === "operator" ? "/platform/sign-in" : "/sign-in";
  const invite = mode === "invite";

  if (done) {
    return (
      <AuthShell title={invite ? "You're all set" : "Password changed"}>
        <div className="flex flex-col gap-4 text-sm">
          <CheckCircle2 className="size-8 text-primary" aria-hidden />
          <p>
            {invite
              ? "Your password is saved. Sign in to finish setting up your account."
              : "Your new password is saved and every other session was signed out. If you use two-step verification, you'll still be asked for a code."}
          </p>
          <Button asChild>
            <Link to={signInHref} search={audience === "company" && info?.companySlug ? { company: info.companySlug } : undefined}>
              Sign in
            </Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  if (!token || info === null) {
    return (
      <AuthShell title="This link doesn't work">
        <div className="flex flex-col gap-4 text-sm">
          <p>It may have expired, been used already, or been replaced by a newer link.</p>
          <p className="text-muted-foreground">
            {invite
              ? "Ask whoever invited you to send a new invite."
              : "Ask for a new reset link. Only the most recent link works."}
          </p>
          {!invite ? (
            <Button asChild>
              <Link to={audience === "operator" ? "/platform/forgot-password" : "/forgot-password"}>Request a new link</Link>
            </Button>
          ) : null}
          <Button asChild variant="outline">
            <Link to={signInHref}>Back to sign-in</Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  if (info === undefined) {
    return (
      <AuthShell title={invite ? "Set your password" : "Choose a new password"}>
        <p className="text-sm text-muted-foreground">Checking your link…</p>
      </AuthShell>
    );
  }

  const where = audience === "operator" ? "the Nidus operator console" : (info.companyName ?? "your company");
  return (
    <AuthShell
      title={invite ? "Set your password" : "Choose a new password"}
      description={
        <>
          For <span className="font-medium text-foreground">{info.email}</span> at {where}.
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const problem = localPasswordProblem(password, info.email) ?? (password !== confirm ? "The passwords do not match." : null);
          if (problem) {
            setError(problem);
            return;
          }
          setPending(true);
          setError(null);
          if (audience === "company" && info.companySlug) setCompanySlug(info.companySlug);
          void postAuth(
            audience === "operator" ? "/operator/password-reset/complete" : "/company/password-reset/complete",
            { token, password },
            audience === "company" ? info.companySlug : null,
          )
            .then(() => setDone(true))
            .catch((caught: unknown) => setError(readConvexError(caught, "Password not saved.")))
            .finally(() => setPending(false));
        }}
      >
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>Password not saved</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <input type="email" autoComplete="username" value={info.email} readOnly hidden />
        <Field>
          <FieldLabel htmlFor="link-password">{invite ? "Password" : "New password"}</FieldLabel>
          <Input id="link-password" type="password" autoComplete="new-password" minLength={12} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus />
          <FieldDescription>12 to 128 characters, and not your email address. A passphrase is easiest.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="link-confirm">Confirm password</FieldLabel>
          <Input id="link-confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        </Field>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : invite ? "Save password" : "Save new password"}
        </Button>
      </form>
    </AuthShell>
  );
}

/** Confirmation link landing: confirms once on mount. */
export function VerifyEmailPage({ token }: { token: string }) {
  const verify = useMutation(api.emails.verifyEmail);
  const [state, setState] = useState<"pending" | "ok" | "failed">("pending");
  const [slug, setSlug] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!token) {
      setState("failed");
      return;
    }
    void verify({ token })
      .then((result) => {
        setSlug(result.companySlug);
        setState(result.ok ? "ok" : "failed");
      })
      .catch(() => setState("failed"));
  }, [token, verify]);

  if (state === "pending") {
    return (
      <AuthShell title="Confirming your email">
        <p className="text-sm text-muted-foreground">One moment…</p>
      </AuthShell>
    );
  }
  return (
    <AuthShell title={state === "ok" ? "Email confirmed" : "This link doesn't work"}>
      <div className="flex flex-col gap-4 text-sm">
        {state === "ok" ? (
          <>
            <CheckCircle2 className="size-8 text-primary" aria-hidden />
            <p>Thanks. Password reset links can now be sent to this address.</p>
          </>
        ) : (
          <p>It may have expired or been used already. Send a new one from your profile.</p>
        )}
        <Button asChild>
          <Link to="/profile">Go to your profile</Link>
        </Button>
        {slug ? (
          <Button asChild variant="outline">
            <Link to="/sign-in" search={{ company: slug }}>
              Sign in
            </Link>
          </Button>
        ) : null}
      </div>
    </AuthShell>
  );
}

/**
 * `/unsubscribe` from an alert, digest or billing reminder email. The signed
 * link is the proof, so no sign-in. It asks before changing anything, because
 * mail scanners open links on their own; mail clients that support one-click
 * unsubscribe skip this page.
 */
export function UnsubscribePage({ token }: { token: string }) {
  const info = useQuery(api.emails.unsubscribeInfo, token ? { token } : "skip");
  const setSubscription = useMutation(api.emails.setSubscription);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!token || info?.ok === false) {
    return (
      <AuthShell title="This link doesn't work">
        <p className="text-sm text-muted-foreground">
          It may have been copied incompletely. Sign in and open Profile → Notifications to choose which emails you get.
        </p>
      </AuthShell>
    );
  }
  if (info === undefined) {
    return (
      <AuthShell title="Email preferences">
        <p className="text-sm text-muted-foreground">One moment…</p>
      </AuthShell>
    );
  }

  const change = (subscribed: boolean) => {
    setBusy(true);
    setError(null);
    setSubscription({ token, subscribed })
      .then((result) => {
        if (!result.ok) setError("This link no longer works.");
      })
      .catch((cause: unknown) => setError(readConvexError(cause, "Could not save that. Try again.")))
      .finally(() => setBusy(false));
  };

  const settings = (
    <Button asChild variant="ghost">
      <Link to="/sign-in" search={{ company: info.companySlug, redirect: "/profile" }}>
        Manage all notification settings
      </Link>
    </Button>
  );

  return (
    <AuthShell
      title={info.subscribed ? `Unsubscribe from ${info.label}?` : "You're unsubscribed"}
      description={
        <>
          {info.companyName}
          {info.email ? ` · ${info.email}` : null}
        </>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        {info.subscribed ? (
          <>
            <p>
              You will stop getting {info.label} from {info.companyName}. Everything still shows in your Nidus inbox,
              and you can turn it back on any time.
            </p>
            <Button disabled={busy} onClick={() => change(false)}>
              {busy ? "Saving…" : "Unsubscribe"}
            </Button>
          </>
        ) : (
          <>
            <MailCheck className="size-8 text-primary" aria-hidden />
            <p>
              You won't get {info.label} from {info.companyName} anymore. Account and security emails still arrive.
            </p>
            <Button variant="outline" disabled={busy} onClick={() => change(true)}>
              {busy ? "Saving…" : "Undo, keep sending them"}
            </Button>
          </>
        )}
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>Not saved</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        {settings}
      </div>
    </AuthShell>
  );
}
