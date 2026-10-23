import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { renderSVG } from "uqr";
import { OperatorPasskeys } from "~/components/operator-passkeys";
import { ThemeToggle } from "~/components/theme-toggle";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { authClient } from "~/lib/auth-client";
import { setCompanySlug } from "~/lib/company-session";
import { getOperatorPasskey, passkeyErrorMessage } from "~/lib/passkey-browser";

export const Route = createFileRoute("/platform/sign-in")({
  component: PlatformSignInPage,
});

function authErrorMessage(error: { message?: string; code?: string } | null | undefined, fallback: string) {
  return error?.message ?? fallback;
}

function alreadyExists(error: { code?: string } | null | undefined) {
  return error?.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" || error?.code === "USER_ALREADY_EXISTS";
}

function PlatformSignInPage() {
  const session = useQuery(api.platform.session, {});
  const bootstrapStatus = useQuery(api.platform.bootstrapStatus, {});
  const bootstrap = useMutation(api.platform.bootstrap);
  const linkSession = useMutation(api.platform.linkSession);
  const beginTotp = useMutation(api.platform.beginTotpEnrollment);
  const confirmTotp = useMutation(api.platform.confirmTotp);
  const verifyTotp = useMutation(api.platform.verifyTotp);
  const beginPasskey = useMutation(api.platform.beginPasskeyAuthentication);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [enrollment, setEnrollment] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [stayForPasskey, setStayForPasskey] = useState(false);
  const [passkeysAvailable, setPasskeysAvailable] = useState(false);

  useEffect(() => {
    setCompanySlug("");
  }, []);

  useEffect(() => {
    setPasskeysAvailable(typeof PublicKeyCredential !== "undefined");
  }, []);

  useEffect(() => {
    if (session?.state === "ready" && !stayForPasskey) {
      window.location.assign("/platform");
    }
  }, [session?.state, stayForPasskey]);

  async function establishPassword(mode: "bootstrap" | "signin") {
    setPending(true);
    setError(null);
    try {
      if (mode === "bootstrap") {
        await bootstrap({ email, displayName });
      }
      const signedUp = await authClient.signUp.email({
        email,
        password,
        name: displayName || email,
        callbackURL: "/platform",
      });
      const exists = alreadyExists(signedUp.error);
      if (signedUp.error && !exists) {
        throw new Error(authErrorMessage(signedUp.error, "Operator sign-up failed."));
      }
      const signedIn = exists
        ? await authClient.signIn.email({ email, password, callbackURL: "/platform" })
        : signedUp;
      if (signedIn.error) {
        throw new Error(authErrorMessage(signedIn.error, "Operator sign-in failed."));
      }
      await linkSession({});
      if (mode === "bootstrap" || session?.state === "needs_enrollment") {
        const started = await beginTotp({});
        setEnrollment(started);
      }
    } catch (caught) {
      setError(readConvexError(caught, caught instanceof Error ? caught.message : "Sign-in failed."));
    } finally {
      setPending(false);
    }
  }

  async function submitCode(kind: "enroll" | "verify") {
    setPending(true);
    setError(null);
    try {
      if (kind === "enroll") {
        await confirmTotp({ code });
        setEnrollment(null);
        setStayForPasskey(true);
        setPending(false);
      } else {
        await verifyTotp({ code });
        window.location.assign("/platform");
      }
    } catch (caught) {
      setError(readConvexError(caught, "That code did not match."));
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
        <p className="font-mono text-xs tracking-[0.18em] text-primary uppercase">Platform operator</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Operator sign-in</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Email and password plus a verification app, or a passkey. This account is not a company user and
          does not receive company admin access.
        </p>
        </div>
        <ThemeToggle />
      </div>
      {session?.state === "not_operator" ? (
        <p className="text-sm">This Microsoft or preview session is not the platform operator.</p>
      ) : null}
      {enrollment && qr ? (
        <section className="flex flex-col gap-4">
          <p className="text-sm leading-6">
            Scan this once in an authenticator app. The setup secret is shown only here and is not
            returned again.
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
      ) : stayForPasskey && session?.state === "ready" ? (
        <section className="flex flex-col gap-4">
          <p className="text-sm leading-6">
            Two-factor is on. Add a passkey for this device, or continue with the password and verification
            app as your backup.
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
          ) : null}
          <Field>
            <FieldLabel htmlFor="op-password">Password</FieldLabel>
            <Input
              id="op-password"
              type="password"
              autoComplete={setupOpen ? "new-password" : "current-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
          <div className="flex flex-col gap-2">
            <Button
              type="button"
              disabled={pending || !email || !password || (setupOpen && displayName.trim().length < 2)}
              onClick={() => void establishPassword(setupOpen ? "bootstrap" : "signin")}
            >
              {setupOpen ? "Create operator and set up two-factor" : "Sign in with password"}
            </Button>
            {!setupOpen && passkeysAvailable ? (
              <Button type="button" variant="outline" disabled={pending} onClick={() => void signInWithPasskey()}>
                Sign in with a passkey
              </Button>
            ) : null}
          </div>
          {!setupOpen && bootstrapStatus?.emailConfigured ? (
            <p className="text-xs leading-5 text-muted-foreground">
              The first operator is created only while none exists, and only for the email in
              ITAM_PLATFORM_ADMIN_EMAIL.
            </p>
          ) : null}
          {bootstrapStatus && !bootstrapStatus.emailConfigured ? (
            <p className="text-sm">
              Set ITAM_PLATFORM_ADMIN_EMAIL on the Convex deployment before the first operator can be created.
            </p>
          ) : null}
        </section>
      )}
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <Link to="/" className="text-sm underline">
        Back to the overview
      </Link>
    </main>
  );
}
