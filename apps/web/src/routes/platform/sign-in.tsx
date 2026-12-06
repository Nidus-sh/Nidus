import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { renderSVG } from "uqr";
import { AuthHeading, AuthLayout } from "~/components/auth/auth-layout";
import { OperatorPasskeys } from "~/components/operator-passkeys";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Separator } from "~/components/ui/separator";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { authClient } from "~/lib/auth-client";
import { setCompanySlug } from "~/lib/company-session";
import { cn } from "~/lib/utils";
import { Check, KeyRound, Loader2 } from "lucide-react";
import { postOperatorAuth } from "~/lib/operator-auth";
import { getOperatorPasskey, passkeyErrorMessage } from "~/lib/passkey-browser";

export const Route = createFileRoute("/platform/sign-in")({
  validateSearch: (search: Record<string, unknown>): { enrolled?: "1" } => {
    if (search.enrolled === "1" || search.enrolled === 1) {
      return { enrolled: "1" };
    }
    return {};
  },
  head: () => ({
    meta: [
      { title: "Operator sign-in · Nidus" },
      { name: "description", content: "Platform operator sign-in. Email, password, and a verification app or a passkey." },
    ],
  }),
  component: PlatformSignInPage,
});

function PlatformSignInPage() {
  const search = Route.useSearch();
  const session = useQuery(api.platform.session, {});
  const bootstrapStatus = useQuery(api.platform.bootstrapStatus, {});
  const bootstrap = useMutation(api.platform.bootstrap);
  const beginTotp = useMutation(api.platform.beginTotpEnrollment);
  const beginPasskey = useMutation(api.platform.beginPasskeyAuthentication);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [setupCode, setSetupCode] = useState("");
  const [code, setCode] = useState("");
  const [enrollment, setEnrollment] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [passkeysAvailable, setPasskeysAvailable] = useState(false);
  // Email first, then the password (and a setup code the first time).
  const [passwordStep, setPasswordStep] = useState(false);
  // A new operator with a one-time setup code (no email invite) sets their password here.
  const [setupStep, setSetupStep] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState("");

  useEffect(() => {
    setCompanySlug("");
  }, []);

  useEffect(() => {
    setPasskeysAvailable(typeof PublicKeyCredential !== "undefined");
  }, []);

  useEffect(() => {
    if (session?.state === "ready" && search.enrolled !== "1") {
      window.location.assign("/platform");
    }
  }, [session?.state, search.enrolled]);

  async function establishPassword(mode: "bootstrap" | "signin") {
    setPending(true);
    setError(null);
    try {
      if (password.length < 12 || password.toLowerCase() === email.trim().toLowerCase()) {
        throw new Error("Use a password of at least 12 characters, and not the same as the email.");
      }
      if (mode === "bootstrap") {
        await bootstrap({ email, displayName, bootstrapCode: setupCode.trim() });
      }
      const body: Record<string, string> = { email, password };
      if (setupCode.trim()) {
        body.setupCode = setupCode.trim();
      }
      await postOperatorAuth("/api/auth/operator/sign-in", body);
      window.location.assign("/platform/sign-in");
    } catch (caught) {
      setError(readConvexError(caught, caught instanceof Error ? caught.message : "Operator sign-in failed."));
      setPending(false);
    }
  }

  async function submitCode(kind: "enroll" | "verify") {
    setPending(true);
    setError(null);
    try {
      const path = kind === "enroll" ? "/api/auth/operator/confirm-totp" : "/api/auth/operator/verify-totp";
      await postOperatorAuth(path, { code });
      window.location.assign(kind === "enroll" ? "/platform/sign-in?enrolled=1" : "/platform");
    } catch (caught) {
      setError(readConvexError(caught, "Operator sign-in failed."));
      setPending(false);
    }
  }

  async function signInWithPasskey() {
    setPending(true);
    setError(null);
    try {
      const started = await beginPasskey({ origin: window.location.origin, search: window.location.search });
      const assertion = await getOperatorPasskey(started);
      const response = await fetch("/api/auth/operator-passkey/verify", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(assertion),
      });
      if (!response.ok) {
        throw new Error("Passkey sign-in failed.");
      }
      window.location.assign("/platform");
    } catch (caught) {
      setError(
        caught instanceof DOMException
          ? passkeyErrorMessage(caught)
          : readConvexError(caught, "Passkey sign-in failed."),
      );
      setPending(false);
    }
  }

  const setupOpen = bootstrapStatus?.open === true;
  const qr = enrollment ? renderSVG(enrollment.otpauthUrl, { ecc: "M", border: 1 }) : null;
  const emailLooksValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const view: View = enrollment
    ? "enroll-scan"
    : session?.state === "ready" && search.enrolled === "1"
      ? "passkey"
      : session?.state === "needs_enrollment"
        ? "enroll-start"
        : session?.state === "needs_totp"
          ? "code"
          : session === undefined || bootstrapStatus === undefined
            ? "loading"
            : setupOpen
              ? "bootstrap"
              : setupStep
                ? "setup"
                : passwordStep
                  ? "password"
                  : "email";
  const copy = VIEW_COPY[view];
  const codeEmail = session && "email" in session ? session.email : email;

  function startEnrollment() {
    setPending(true);
    setError(null);
    void beginTotp({})
      .then((started) => setEnrollment(started))
      .catch((caught: unknown) => setError(readConvexError(caught, "Setup failed.")))
      .finally(() => setPending(false));
  }

  return (
    <AuthLayout aside="operator" footer={<a className="hover:text-foreground" href="/sign-in">Company sign-in</a>}>
      {view === "loading" || view === "bootstrap" ? null : (
        <OperatorSteps current={STEP_OF[view]} labels={SETUP_VIEWS.has(view) ? SETUP_STEPS : SIGN_IN_STEPS} />
      )}
      <AuthHeading kicker="Platform operator" title={copy.title}>
        {view === "code" ? `Enter the 6-digit code from your verification app for ${codeEmail}.` : copy.lead}
      </AuthHeading>

      <div className="flex flex-col gap-5">
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        {session?.state === "not_operator" && view === "email" ? (
          <Alert>
            <AlertDescription>
              {session.email || "This browser"} is signed in to a company, not the console. Sign in below with your operator account.
            </AlertDescription>
          </Alert>
        ) : null}

        {view === "loading" ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Checking for an operator session…
          </p>
        ) : null}

        {view === "email" ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!emailLooksValid) return;
              setError(null);
              setPasswordStep(true);
            }}
          >
            <Field>
              <FieldLabel htmlFor="op-email">Operator email</FieldLabel>
              <Input
                id="op-email"
                type="email"
                autoComplete="username webauthn"
                autoCapitalize="none"
                enterKeyHint="next"
                placeholder="you@nidus.sh"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoFocus
                required
              />
            </Field>
            <Button type="submit" size="lg" disabled={!emailLooksValid || pending}>
              Continue
            </Button>
            {passkeysAvailable ? (
              <>
                <div className="flex items-center gap-3 text-xs uppercase tracking-wide text-muted-foreground">
                  <Separator className="flex-1" />
                  or
                  <Separator className="flex-1" />
                </div>
                <Button type="button" size="lg" variant="outline" disabled={pending} onClick={() => void signInWithPasskey()}>
                  <KeyRound aria-hidden />
                  {pending ? "Waiting for your passkey…" : "Sign in with a passkey"}
                </Button>
              </>
            ) : null}
            <p className="mt-2 text-sm text-muted-foreground">
              New operator with a setup code?{" "}
              <button
                type="button"
                className="font-medium text-foreground underline underline-offset-4"
                onClick={() => {
                  setError(null);
                  setPassword("");
                  setSetupStep(true);
                }}
              >
                Set up your account
              </button>
            </p>
          </form>
        ) : null}

        {view === "setup" ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (password !== confirmPassword) {
                setError("The two passwords are not the same.");
                return;
              }
              void establishPassword("signin");
            }}
          >
            <Field>
              <FieldLabel htmlFor="setup-email">Email</FieldLabel>
              <Input
                id="setup-email"
                type="email"
                autoComplete="username"
                autoCapitalize="none"
                placeholder="you@nidus.sh"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
              <p className="text-xs text-muted-foreground">The address the other operator added.</p>
            </Field>
            <Field>
              <FieldLabel htmlFor="setup-code">Setup code</FieldLabel>
              <Input
                id="setup-code"
                autoComplete="one-time-code"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="font-mono"
                value={setupCode}
                onChange={(event) => setSetupCode(event.target.value.trim())}
                required
              />
              <p className="text-xs text-muted-foreground">Works once. Got an invite email instead? Open its link.</p>
            </Field>
            <Field>
              <FieldLabel htmlFor="setup-password">New password</FieldLabel>
              <Input
                id="setup-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
              <p className="text-xs text-muted-foreground">At least 12 characters, and not your email.</p>
            </Field>
            <Field>
              <FieldLabel htmlFor="setup-confirm">Confirm password</FieldLabel>
              <Input
                id="setup-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
              />
            </Field>
            <Button
              type="submit"
              size="lg"
              disabled={pending || !emailLooksValid || setupCode.length < 16 || password.length < 12 || confirmPassword.length === 0}
            >
              {pending ? "Setting up…" : "Set password and continue"}
            </Button>
            <button
              type="button"
              className="self-start text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              onClick={() => {
                setSetupStep(false);
                setSetupCode("");
                setPassword("");
                setConfirmPassword("");
                setError(null);
              }}
            >
              I already have a password
            </button>
          </form>
        ) : null}

        {view === "password" ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void establishPassword("signin");
            }}
          >
            <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/40 px-3 py-2">
              <p className="min-w-0 truncate text-sm font-medium">{email}</p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() => {
                  setPasswordStep(false);
                  setPassword("");
                  setError(null);
                }}
              >
                Change
              </Button>
            </div>
            <input className="sr-only" type="email" autoComplete="username" value={email} readOnly tabIndex={-1} aria-hidden />
            <Field>
              <div className="flex items-center justify-between">
                <FieldLabel htmlFor="op-password">Password</FieldLabel>
                <Link to="/platform/forgot-password" className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                  Forgot password?
                </Link>
              </div>
              <Input
                id="op-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoFocus
                required
              />
            </Field>
            <Button type="submit" size="lg" disabled={pending || password.length < 12}>
              {pending ? "Signing in…" : "Continue"}
            </Button>
          </form>
        ) : null}

        {view === "code" ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submitCode("verify");
            }}
          >
            <Field>
              <FieldLabel htmlFor="verify-code">Verification code</FieldLabel>
              <Input
                id="verify-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                className="h-12 text-center font-mono text-xl tracking-[0.4em]"
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                autoFocus
              />
            </Field>
            <Button type="submit" size="lg" disabled={pending || code.length !== 6}>
              {pending ? "Checking…" : "Sign in"}
            </Button>
            <SignOutLink />
          </form>
        ) : null}

        {view === "enroll-start" ? (
          <div className="flex flex-col gap-4">
            <ol className="flex flex-col gap-3 text-sm">
              {["Open a verification app (1Password, Authy, Google Authenticator).", "Scan the code we show next.", "Type the 6-digit code it shows."].map((line, i) => (
                <li key={line} className="flex gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-xs">{i + 1}</span>
                  <span className="pt-0.5">{line}</span>
                </li>
              ))}
            </ol>
            <Button type="button" size="lg" disabled={pending} onClick={startEnrollment}>
              {pending ? "Starting…" : "Show the code"}
            </Button>
            <SignOutLink />
          </div>
        ) : null}

        {view === "enroll-scan" && qr && enrollment ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submitCode("enroll");
            }}
          >
            <div className="flex items-center gap-4 rounded-xl border p-4">
              <div className="w-36 shrink-0 rounded-md bg-white p-1.5" dangerouslySetInnerHTML={{ __html: qr }} />
              <div className="min-w-0 text-xs text-muted-foreground">
                <p>Can't scan? Enter this key:</p>
                <p className="mt-1 font-mono break-all text-foreground">{enrollment.secret}</p>
              </div>
            </div>
            <Field>
              <FieldLabel htmlFor="enroll-code">6-digit code</FieldLabel>
              <Input
                id="enroll-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                className="h-12 text-center font-mono text-xl tracking-[0.4em]"
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                autoFocus
              />
            </Field>
            <Button type="submit" size="lg" disabled={pending || code.length !== 6}>
              {pending ? "Checking…" : "Turn on two-step"}
            </Button>
          </form>
        ) : null}

        {view === "passkey" ? (
          <div className="flex flex-col gap-4">
            <OperatorPasskeys />
            <Button type="button" size="lg" variant="outline" onClick={() => window.location.assign("/platform")}>
              Continue to the console
            </Button>
          </div>
        ) : null}

        {view === "bootstrap" ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void establishPassword("bootstrap");
            }}
          >
            <Field>
              <FieldLabel htmlFor="op-email">Email</FieldLabel>
              <Input id="op-email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="op-name">Display name</FieldLabel>
              <Input id="op-name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="op-password">Password</FieldLabel>
              <Input id="op-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
              <p className="text-xs text-muted-foreground">At least 12 characters, and not the same as the email.</p>
            </Field>
            <Field>
              <FieldLabel htmlFor="op-bootstrap">Bootstrap code</FieldLabel>
              <Input id="op-bootstrap" autoComplete="one-time-code" value={setupCode} onChange={(event) => setSetupCode(event.target.value)} required />
              <p className="text-xs text-muted-foreground">The ITAM_PLATFORM_BOOTSTRAP_CODE value set on the Convex deployment.</p>
            </Field>
            <Button
              type="submit"
              size="lg"
              disabled={pending || !email || password.length < 12 || displayName.trim().length < 2 || setupCode.trim().length < 16}
            >
              {pending ? "Creating…" : "Create operator and continue"}
            </Button>
          </form>
        ) : null}
      </div>
    </AuthLayout>
  );
}

type View = "loading" | "email" | "password" | "setup" | "code" | "enroll-start" | "enroll-scan" | "passkey" | "bootstrap";

const VIEW_COPY: Record<View, { title: string; lead: string }> = {
  loading: { title: "Operator sign-in", lead: "The console that runs Nidus. Not a company account." },
  email: { title: "Operator sign-in", lead: "The console that runs Nidus. Operator accounts are separate from company accounts." },
  password: { title: "Enter your password", lead: "Then a code from your verification app." },
  code: { title: "Two-step verification", lead: "" },
  "enroll-start": { title: "Turn on two-step", lead: "Every operator signs in with a verification app. It takes a minute, once." },
  "enroll-scan": { title: "Scan this code", lead: "The key is shown only here. Scan it, then type the code your app shows." },
  passkey: { title: "Add a passkey", lead: "Two-step is on. Add a passkey for this device to sign in with one tap next time, or carry on." },
  setup: { title: "Set up your account", lead: "Enter the setup code another operator gave you and choose your password. Two-step comes next." },
  bootstrap: { title: "Create the first operator", lead: "No operator exists yet on this deployment. The first one needs the bootstrap code." },
};

const STEP_OF: Record<Exclude<View, "loading" | "bootstrap">, number> = {
  email: 0,
  password: 1,
  setup: 0,
  code: 2,
  "enroll-start": 1,
  "enroll-scan": 1,
  passkey: 2,
};

/** Email, password, code: where the operator is in the sign-in. */
const SIGN_IN_STEPS = ["Email", "Password", "Code"];
/** Views on a new operator's way in (or an operator turning two-step on again). */
const SETUP_VIEWS = new Set<View>(["setup", "enroll-start", "enroll-scan", "passkey"]);
const SETUP_STEPS = ["Account", "Two-step", "Passkey"];

function OperatorSteps({ current, labels }: { current: number; labels: string[] }) {
  return (
    <ol className="mb-6 flex items-center gap-2 text-xs text-muted-foreground" aria-label="Sign-in steps">
      {labels.map((label, i) => (
        <li key={label} className="flex items-center gap-2" aria-current={i === current ? "step" : undefined}>
          <span
            className={cn(
              "flex size-5 items-center justify-center rounded-full border font-mono text-[10px]",
              i < current && "border-transparent bg-foreground text-background",
              i === current && "border-primary bg-primary text-primary-foreground",
            )}
          >
            {i < current ? <Check className="size-3" aria-hidden /> : i + 1}
          </span>
          <span className={cn(i === current && "font-medium text-foreground")}>{label}</span>
          {i < labels.length - 1 ? <span className="mx-1 h-px w-6 bg-border" aria-hidden /> : null}
        </li>
      ))}
    </ol>
  );
}

/** Leaves a half-finished operator sign-in (wrong account, lost phone). */
function SignOutLink() {
  return (
    <button
      type="button"
      className="self-start text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
      onClick={() => {
        void authClient.signOut().finally(() => window.location.assign("/platform/sign-in"));
      }}
    >
      Use a different account
    </button>
  );
}
