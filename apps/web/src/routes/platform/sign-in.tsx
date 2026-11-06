import { api } from "@itam/convex/api";
import {
  LOCAL_DEV_OPERATOR_EMAIL,
  LOCAL_DEV_OPERATOR_NAME,
  LOCAL_DEV_OPERATOR_PASSWORD,
  readConvexError,
} from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { renderSVG } from "uqr";
import { BrandLockup } from "~/components/brand-mark";
import { OperatorPasskeys } from "~/components/operator-passkeys";
import { ThemeToggle } from "~/components/theme-toggle";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { authClient } from "~/lib/auth-client";
import { setCompanySlug } from "~/lib/company-session";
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
  const localDev = useQuery(api.system.localDevBypass, {});
  const localOperatorSession = useMutation(api.platform.localDevOperatorSession);
  const [localPending, setLocalPending] = useState(false);

  useEffect(() => {
    setCompanySlug("");
  }, []);

  useEffect(() => {
    setPasskeysAvailable(typeof PublicKeyCredential !== "undefined");
  }, []);

  // Localhost bypass: once the fixed local operator is signed in, link its
  // operator row. The server refuses this unless the bypass is on.
  const localOperatorSignedIn =
    localDev?.enabled === true &&
    session !== undefined &&
    session.state !== "signed_out" &&
    session.state !== "ready" &&
    session.email.toLowerCase() === LOCAL_DEV_OPERATOR_EMAIL;
  useEffect(() => {
    if (!localOperatorSignedIn) {
      return;
    }
    setLocalPending(true);
    void localOperatorSession({})
      .catch((caught: unknown) => setError(readConvexError(caught, "Local operator sign-in failed.")))
      .finally(() => setLocalPending(false));
  }, [localOperatorSignedIn, localOperatorSession]);

  async function continueAsLocalOperator() {
    setError(null);
    setLocalPending(true);
    try {
      const credentials = { email: LOCAL_DEV_OPERATOR_EMAIL, password: LOCAL_DEV_OPERATOR_PASSWORD };
      const signedUp = await authClient.signUp.email({ ...credentials, name: LOCAL_DEV_OPERATOR_NAME });
      const alreadyExists =
        signedUp.error?.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" || signedUp.error?.code === "USER_ALREADY_EXISTS";
      if (signedUp.error && !alreadyExists) {
        throw new Error(signedUp.error.message ?? "Local operator sign-in failed.");
      }
      if (alreadyExists) {
        const signedIn = await authClient.signIn.email(credentials);
        if (signedIn.error) {
          throw new Error(signedIn.error.message ?? "Local operator sign-in failed.");
        }
      }
      // Reload so Convex picks up the new session; the effect above finishes the link.
      window.location.assign("/platform/sign-in");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Local operator sign-in failed.");
      setLocalPending(false);
    }
  }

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
        await bootstrap({ email, displayName });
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

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-6 px-6 py-12">
      <div className="flex items-start justify-between gap-3">
        <div>
          <BrandLockup />
          <p className="mt-4 font-mono text-xs tracking-[0.18em] text-primary uppercase">Platform operator</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">Operator sign-in</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            Email and password plus a verification app, or a passkey. This account is not a company user and does not receive company admin access.
          </p>
        </div>
        <ThemeToggle />
      </div>
      {localDev?.enabled ? (
        <section className="flex flex-col gap-2 rounded-lg border border-dashed p-4">
          <Button type="button" variant="outline" disabled={localPending} onClick={() => void continueAsLocalOperator()}>
            {localPending ? "Signing in as local operator…" : "Continue as local operator"}
          </Button>
          <p className="text-xs text-muted-foreground">
            Local preview only. Signs in a fixed operator on this machine with no verification app. It replaces the current
            session, so use Continue as local admin on the company sign-in page to switch back.
          </p>
        </section>
      ) : null}
      {session?.state === "not_operator" && !localOperatorSignedIn ? (
        <p className="text-sm">This Microsoft or preview session is not a platform operator.</p>
      ) : null}
      {enrollment && qr ? (
        <section className="flex flex-col gap-4">
          <p className="text-sm leading-6">
            Scan this once in an authenticator app. The setup secret is shown only here and is not returned again.
          </p>
          <div className="w-48 bg-white p-2" dangerouslySetInnerHTML={{ __html: qr }} />
          <p className="font-mono text-xs break-all">{enrollment.secret}</p>
          <Field>
            <FieldLabel htmlFor="enroll-code">6-digit code</FieldLabel>
            <Input
              id="enroll-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </Field>
          <Button type="button" disabled={pending} onClick={() => void submitCode("enroll")}>
            Confirm two-factor
          </Button>
        </section>
      ) : session?.state === "ready" && search.enrolled === "1" ? (
        <section className="flex flex-col gap-4">
          <p className="text-sm leading-6">
            Two-factor is on. Add a passkey for this device, or continue with the password and verification app as your backup.
          </p>
          <OperatorPasskeys />
          <Button type="button" variant="outline" onClick={() => window.location.assign("/platform")}>
            Continue to the console
          </Button>
        </section>
      ) : session?.state === "needs_enrollment" ? (
        <Button
          type="button"
          disabled={pending}
          onClick={() => {
            setPending(true);
            void beginTotp({})
              .then((started) => setEnrollment(started))
              .catch((caught: unknown) => setError(readConvexError(caught, "Setup failed.")))
              .finally(() => setPending(false));
          }}
        >
          Set up two-factor
        </Button>
      ) : session?.state === "needs_totp" ? (
        <section className="flex flex-col gap-4">
          <p className="text-sm">Enter the current code from the verification app for {session.email}.</p>
          <Field>
            <FieldLabel htmlFor="verify-code">6-digit code</FieldLabel>
            <Input
              id="verify-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </Field>
          <Button type="button" disabled={pending} onClick={() => void submitCode("verify")}>
            Continue
          </Button>
        </section>
      ) : session === undefined ? (
        <p className="text-sm text-muted-foreground">Checking the operator session…</p>
      ) : (
        <section className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="op-email">Email</FieldLabel>
            <Input
              id="op-email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
          {setupOpen ? (
            <Field>
              <FieldLabel htmlFor="op-name">Display name</FieldLabel>
              <Input id="op-name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
            </Field>
          ) : (
            <Field>
              <FieldLabel htmlFor="op-setup">Setup code</FieldLabel>
              <Input
                id="op-setup"
                autoComplete="one-time-code"
                value={setupCode}
                onChange={(event) => setSetupCode(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Invited by email? Use the link in the invite instead. A one-time code shown by another operator goes here; leave it blank if you already set a password.
              </p>
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="op-password">Password</FieldLabel>
            <Input
              id="op-password"
              type="password"
              autoComplete={setupOpen ? "new-password" : "current-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">At least 12 characters, and not the same as the email.</p>
          </Field>
          <div className="flex flex-col gap-2">
            <Button
              type="button"
              disabled={pending || !email || password.length < 12 || (setupOpen && displayName.trim().length < 2)}
              onClick={() => void establishPassword(setupOpen ? "bootstrap" : "signin")}
            >
              {setupOpen ? "Create operator and continue" : "Sign in with password"}
            </Button>
            {!setupOpen && passkeysAvailable ? (
              <Button type="button" variant="outline" disabled={pending} onClick={() => void signInWithPasskey()}>
                Sign in with a passkey
              </Button>
            ) : null}
          </div>
          {!setupOpen ? (
            <Link to="/platform/forgot-password" className="self-start text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              Forgot password?
            </Link>
          ) : null}
        </section>
      )}
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <Link to="/" className="text-sm underline">
        Back to the marketing site
      </Link>
    </main>
  );
}
