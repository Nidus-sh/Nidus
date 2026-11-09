import { api } from "@itam/convex/api";
import {
  DEFAULT_APEX_DOMAIN,
  LOCAL_DEV_ADMIN_EMAIL,
  LOCAL_DEV_ADMIN_NAME,
  LOCAL_DEV_ADMIN_PASSWORD,
  sanitizeReturnPath,
  signInCallbackUrl,
} from "@itam/shared";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { ChevronDown, KeyRound } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import { BrandMark } from "~/components/brand-mark";
import { ThemeToggle } from "~/components/theme-toggle";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Separator } from "~/components/ui/separator";
import { track } from "~/lib/analytics";
import { CompanyLogo } from "~/components/company-logo";
import { useCompanyTheme } from "~/hooks/use-company-theme";
import { useCompanyFavicon } from "~/hooks/use-company-favicon";
import { authClient } from "~/lib/auth-client";
import { getPasskey, passkeyErrorMessage, passkeysSupported } from "~/lib/passkey-browser";
import { setCompanySlug } from "~/lib/company-session";
import { initialSignInCompany } from "~/lib/sign-in-company";
import { signInMode } from "~/lib/sign-in-mode";
import { cn, convexIsPlaceholder } from "~/lib/utils";

export const Route = createFileRoute("/sign-in")({
  // `company` is optional: a bare /sign-in must parse and re-serialize to
  // itself, or the router canonicalizes it to `?company=` with a 307 hop.
  validateSearch: (search: Record<string, unknown>): { company?: string; redirect?: string } => ({
    ...(typeof search.company === "string" && search.company.trim() ? { company: search.company.trim() } : {}),
    ...(typeof search.redirect === "string" ? { redirect: search.redirect } : {}),
  }),
  beforeLoad: ({ context, search }) => {
    if (context.isAuthenticated) {
      throw redirect({ href: sanitizeReturnPath(search.redirect) });
    }
    // The slug the page starts with. A company host always wins over a blank
    // `?company=` so the first server render already shows that company.
    return { initialCompany: initialSignInCompany(search.company, context.hostResolution) };
  },
  // Server render fetches the company's branding and sign-in options, so the
  // first paint already has the logo, colors, and the right sign-in controls.
  loader: async ({ context }) => {
    if (convexIsPlaceholder()) {
      return;
    }
    const pending = prefetchSignIn(context.queryClient, context.initialCompany);
    if (typeof window === "undefined") {
      await pending;
    }
  },
  head: () => ({
    meta: [
      { title: "Sign in · Nidus" },
      {
        name: "description",
        content: "Sign in to your Nidus company with email and password, or with Microsoft if your company has single sign-on set up.",
      },
    ],
  }),
  component: SignInPage,
});

/** The SSO provider companies sign in with. Entra ID is the only one today. */
const SSO_PROVIDER = { id: "microsoft", name: "Microsoft", fullName: "Microsoft Entra ID" } as const;

/** Microsoft's four-square logo, in its brand colors. */
function MicrosoftLogo() {
  return (
    <svg viewBox="0 0 21 21" aria-hidden className="size-4">
      <rect x="1" y="1" width="9" height="9" fill="#f25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
      <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
      <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
    </svg>
  );
}

function slugQueryArgs(company: string) {
  const slug = company.trim();
  return slug.length < 2 ? ("skip" as const) : { slug };
}

/** Warm the Convex queries the sign-in page reads, keyed exactly as the component reads them. */
async function prefetchSignIn(queryClient: QueryClient, company: string) {
  const args = slugQueryArgs(company);
  const quiet = (promise: Promise<unknown>) => promise.catch(() => undefined);
  await Promise.all([
    quiet(queryClient.ensureQueryData(convexQuery(api.system.localDevBypass, {}))),
    quiet(queryClient.ensureQueryData(convexQuery(api.system.signupAvailable, {}))),
    ...(args === "skip"
      ? []
      : [
          quiet(queryClient.ensureQueryData(convexQuery(api.tenants.previewBySlug, args))),
          quiet(queryClient.ensureQueryData(convexQuery(api.ownerRecovery.signInAvailable, args))),
          quiet(queryClient.ensureQueryData(convexQuery(api.companyUsers.signInOptions, args))),
        ]),
  ]);
}

/** A short server message from a Better Auth error response, or the fallback. */
async function responseMessage(response: Response, fallback: string) {
  try {
    const payload = (await response.json()) as { message?: unknown };
    if (typeof payload.message === "string" && payload.message.length > 0 && payload.message.length < 200) {
      return payload.message;
    }
  } catch {
    // Not JSON: use the fallback.
  }
  return fallback;
}

function authErrorMessage(error: { message?: string } | null | undefined, fallback: string) {
  return error?.message ?? fallback;
}

async function continueAsLocalAdmin(returnTo: string) {
  const target = sanitizeReturnPath(returnTo);
  const credentials = {
    email: LOCAL_DEV_ADMIN_EMAIL,
    password: LOCAL_DEV_ADMIN_PASSWORD,
    callbackURL: target,
  };
  const signedUp = await authClient.signUp.email({
    ...credentials,
    name: LOCAL_DEV_ADMIN_NAME,
  });
  const alreadyExists =
    signedUp.error?.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" ||
    signedUp.error?.code === "USER_ALREADY_EXISTS";
  if (signedUp.error && !alreadyExists) {
    throw new Error(authErrorMessage(signedUp.error, "Local admin sign-in failed."));
  }
  const session = alreadyExists ? await authClient.signIn.email(credentials) : signedUp;
  if (session.error) {
    throw new Error(authErrorMessage(session.error, "Local admin sign-in failed."));
  }
  window.location.assign(target);
}

function SignInPage() {
  const search = Route.useSearch();
  const { initialCompany } = Route.useRouteContext();
  const returnTo = sanitizeReturnPath(search.redirect);
  const [company, setCompany] = useState(initialCompany);
  const [error, setError] = useState<{ title: string; message: string } | null>(null);
  const [pending, setPending] = useState<"microsoft" | "local" | "recovery" | "password" | "passkey" | null>(null);
  // Set after a correct password when the account has two-step verification on.
  const [codeStep, setCodeStep] = useState(false);
  // Set after "Continue" when the company signs in with a password (not SSO).
  const [passwordStep, setPasswordStep] = useState(false);
  const [signInCode, setSignInCode] = useState("");
  const [canUsePasskey, setCanUsePasskey] = useState(false);
  const beginPasskey = useMutation(api.account.beginPasskeyAuthentication);
  const [signInEmail, setSignInEmail] = useState("");
  const [signInPassword, setSignInPassword] = useState("");
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [recoveryPassword, setRecoveryPassword] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const placeholder = convexIsPlaceholder();
  const slugArgs = placeholder ? ("skip" as const) : slugQueryArgs(company);
  const { data: localDev } = useQuery(convexQuery(api.system.localDevBypass, placeholder ? "skip" : {}));
  const { data: signup } = useQuery(convexQuery(api.system.signupAvailable, placeholder ? "skip" : {}));
  const { data: branding } = useQuery(convexQuery(api.tenants.previewBySlug, slugArgs));
  const { data: recovery } = useQuery(convexQuery(api.ownerRecovery.signInAvailable, slugArgs));
  const { data: signInOptions } = useQuery(convexQuery(api.companyUsers.signInOptions, slugArgs));
  const mode = signInMode(signInOptions);
  const localPreview = localDev?.enabled === true;
  const brand = useCompanyTheme(branding);
  useCompanyFavicon(branding);

  useEffect(() => {
    setCompanySlug(company);
    setPasswordStep(false);
    setCodeStep(false);
    setSignInCode("");
  }, [company]);

  useEffect(() => {
    setCanUsePasskey(passkeysSupported());
  }, []);

  async function signInWithPasskey() {
    setPending("passkey");
    setError(null);
    setCompanySlug(slug);
    try {
      const started = await beginPasskey({ origin: window.location.origin, search: window.location.search });
      const assertion = await getPasskey(started);
      const response = await fetch("/api/auth/company/passkey/sign-in", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json", "x-itam-company": slug },
        body: JSON.stringify(assertion),
      });
      if (!response.ok) {
        throw new Error(
          await responseMessage(response, "Passkey sign-in failed. Use a passkey saved for this company, or sign in with your password."),
        );
      }
      track("sign_in_succeeded", { method: "passkey" });
      window.location.assign(returnTo);
    } catch (caught) {
      setError({
        title: "Passkey sign-in did not complete",
        message:
          caught instanceof DOMException
            ? passkeyErrorMessage(caught)
            : caught instanceof Error
              ? caught.message
              : "Passkey sign-in failed.",
      });
      setPending(null);
    }
  }

  const apexDomain = signup?.apexDomain || DEFAULT_APEX_DOMAIN;
  const slug = company.trim().toLowerCase();
  const companyFound = signInOptions?.found === true;

  function submitPassword() {
    setPending("password");
    setError(null);
    setCompanySlug(slug);
    void fetch("/api/auth/company/sign-in", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", "x-itam-company": slug },
      body: JSON.stringify({
        email: signInEmail,
        password: signInPassword,
        ...(codeStep ? { code: signInCode } : {}),
      }),
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(
            codeStep
              ? await responseMessage(response, "That verification code is not right.")
              : "Sign-in failed. Check the company, email and password.",
          );
        }
        const payload = (await response.json().catch(() => null)) as { secondFactorRequired?: boolean } | null;
        if (payload?.secondFactorRequired) {
          setCodeStep(true);
          setPending(null);
          return;
        }
        track("sign_in_succeeded", { method: "password" });
        window.location.assign(returnTo);
      })
      .catch((caught: unknown) => {
        setError({
          title: "Sign-in did not complete",
          message: caught instanceof Error ? caught.message : "Sign-in failed.",
        });
        setPending(null);
      });
  }

  function continueWithSso() {
    setPending("microsoft");
    setError(null);
    setCompanySlug(slug);
    void authClient.signIn
      .social({
        provider: SSO_PROVIDER.id,
        callbackURL: signInCallbackUrl({
          slug: company,
          apexDomain,
          pageUrl: window.location.href,
          returnTo,
        }),
      })
      .then((result) => {
        if (result.error) {
          setError({
            title: `${SSO_PROVIDER.name} sign-in did not complete`,
            message: result.error.message ?? `${SSO_PROVIDER.name} sign-in failed.`,
          });
          setPending(null);
        } else {
          track("sign_in_succeeded", { method: "microsoft" });
        }
      })
      .catch((caught: unknown) => {
        setError({
          title: `${SSO_PROVIDER.name} sign-in did not complete`,
          message: caught instanceof Error ? caught.message : `${SSO_PROVIDER.name} sign-in failed.`,
        });
        setPending(null);
      });
  }

  function submitRecovery() {
    setPending("recovery");
    setError(null);
    setCompanySlug(slug);
    void fetch("/api/auth/owner-recovery/sign-in", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", "x-itam-company": slug },
      body: JSON.stringify({ email: recoveryEmail, password: recoveryPassword, code: recoveryCode }),
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("Owner recovery sign-in failed.");
        }
        window.location.assign(returnTo);
      })
      .catch((caught: unknown) => {
        setError({
          title: "Owner recovery did not complete",
          message: caught instanceof Error ? caught.message : "Owner recovery sign-in failed.",
        });
        setPending(null);
      });
  }

  const emailLooksValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(signInEmail.trim());
  // Still asking Convex what this slug supports: wait before choosing SSO or password.
  const optionsLoading = !placeholder && slug.length >= 2 && signInOptions === undefined;
  // SSO companies sign in at Microsoft, so they only need the company slug.
  const canContinue = slug.length >= 2 && (mode.showSso || emailLooksValid) && !optionsLoading && pending === null;

  /** Step 1 → decide: SSO companies go straight to their sign-in, everyone else gets the password step. */
  function continueFromIdentify() {
    if (!canContinue) return;
    setError(null);
    setCompanySlug(slug);
    if (mode.showSso) {
      continueWithSso();
      return;
    }
    if (mode.showUnconfigured) {
      setError({
        title: "No sign-in method yet",
        message: "This company has no sign-in method configured yet. Ask your company admin.",
      });
      return;
    }
    setPasswordStep(true);
  }

  function backToIdentify() {
    setPasswordStep(false);
    setCodeStep(false);
    setSignInCode("");
    setSignInPassword("");
    setError(null);
  }

  const heading = codeStep
    ? "Two-step verification"
    : passwordStep
      ? "Enter your password"
      : branding
        ? `Sign in to ${branding.name}`
        : "Sign in to Nidus";
  const subheading = codeStep
    ? `Enter the 6-digit code from your authenticator app for ${signInEmail}.`
    : passwordStep
      ? "Passwords are per company. The same email in another company has a separate password."
      : mode.showSso
        ? `Your company signs in with ${SSO_PROVIDER.fullName}.`
        : "Enter your company and work email to continue.";

  return (
    <main
      className={cn(
        "relative flex min-h-screen flex-col bg-background text-foreground",
        brand && "brand-tint",
      )}
      style={brand ? (brand as CSSProperties) : undefined}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(60%_100%_at_50%_0%,color-mix(in_oklab,var(--primary)_14%,transparent),transparent)]"
      />
      <header className="relative flex items-center justify-between px-4 py-4 md:px-8">
        <Link to="/" className="flex items-center gap-2 text-sm font-semibold tracking-tight">
          <BrandMark className="size-6 text-primary" />
          Nidus
        </Link>
        <ThemeToggle />
      </header>

      <div className="relative flex flex-1 items-center justify-center px-4 pb-16 pt-4">
        <div className="flex w-full max-w-sm flex-col gap-6">
          <div className="flex flex-col items-center gap-4 text-center">
            {branding?.logoUrl ? (
              <CompanyLogo
                className="size-14 rounded-xl shadow-sm"
                logoUrl={branding.logoUrl}
                backgroundColor={branding.logoBackgroundColor}
                fallback={branding.brandName.slice(0, 2).toUpperCase()}
              />
            ) : (
              <div className="flex size-14 items-center justify-center rounded-xl border bg-card shadow-sm">
                <BrandMark className="size-8 text-primary" />
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <h1 className="text-2xl font-semibold tracking-tight">{heading}</h1>
              <p className="text-sm text-muted-foreground">{subheading}</p>
            </div>
          </div>

          <div className="flex flex-col gap-5 rounded-xl border bg-card p-6 text-card-foreground shadow-sm">
            {placeholder ? (
              <Alert>
                <AlertTitle>Convex is still a placeholder</AlertTitle>
                <AlertDescription>
                  Set VITE_CONVEX_URL and VITE_CONVEX_SITE_URL in apps/web/.env.local, then restart the web app.
                </AlertDescription>
              </Alert>
            ) : null}
            {error ? (
              <Alert variant="destructive">
                <AlertTitle>{error.title}</AlertTitle>
                <AlertDescription>{error.message}</AlertDescription>
              </Alert>
            ) : null}

            {!passwordStep && !codeStep ? (
              <form
                className="flex flex-col gap-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  continueFromIdentify();
                }}
              >
                <Field>
                  <FieldLabel htmlFor="company-slug">Company</FieldLabel>
                  <div className="relative">
                    <Input
                      id="company-slug"
                      value={company}
                      autoComplete="organization"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      enterKeyHint="next"
                      placeholder="northwind"
                      className="pr-24"
                      onChange={(event) => setCompany(event.target.value)}
                      required
                    />
                    <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center font-mono text-xs text-muted-foreground">
                      .{apexDomain}
                    </span>
                  </div>
                </Field>
                {mode.showSso ? null : (
                  <Field>
                    <FieldLabel htmlFor="sign-in-email">Work email</FieldLabel>
                    <Input
                      id="sign-in-email"
                      type="email"
                      autoComplete="username webauthn"
                      autoCapitalize="none"
                      enterKeyHint="go"
                      placeholder="you@company.com"
                      value={signInEmail}
                      onChange={(e) => setSignInEmail(e.target.value)}
                      required
                    />
                  </Field>
                )}
                <Button type="submit" size="lg" disabled={!canContinue}>
                  {mode.showSso && pending !== "microsoft" ? <MicrosoftLogo /> : null}
                  {pending === "microsoft"
                    ? `Redirecting to ${SSO_PROVIDER.name}…`
                    : optionsLoading
                      ? "Checking company…"
                      : mode.showSso
                        ? `Continue with ${SSO_PROVIDER.name}`
                        : "Continue"}
                </Button>
                {canUsePasskey && !mode.showSso ? (
                  <>
                    <div className="flex items-center gap-3 text-xs uppercase tracking-wide text-muted-foreground">
                      <Separator className="flex-1" />
                      or
                      <Separator className="flex-1" />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      disabled={pending !== null || slug.length < 2}
                      onClick={() => void signInWithPasskey()}
                    >
                      <KeyRound />
                      {pending === "passkey" ? "Waiting for your passkey…" : "Sign in with a passkey"}
                    </Button>
                  </>
                ) : null}
              </form>
            ) : (
              <form
                className="flex flex-col gap-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  submitPassword();
                }}
              >
                <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/40 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{signInEmail}</p>
                    <p className="truncate font-mono text-xs text-muted-foreground">
                      {slug}.{apexDomain}
                    </p>
                  </div>
                  <Button type="button" variant="ghost" size="sm" disabled={pending !== null} onClick={backToIdentify}>
                    Change
                  </Button>
                </div>
                {/* Lets password managers pair the saved password with this email. */}
                <input
                  className="sr-only"
                  type="email"
                  autoComplete="username"
                  value={signInEmail}
                  readOnly
                  tabIndex={-1}
                  aria-hidden
                />
                {codeStep ? (
                  <>
                    <Field>
                      <FieldLabel htmlFor="sign-in-code">Verification code</FieldLabel>
                      <Input
                        id="sign-in-code"
                        autoComplete="one-time-code"
                        inputMode="numeric"
                        autoFocus
                        maxLength={20}
                        value={signInCode}
                        onChange={(e) => setSignInCode(e.target.value)}
                        required
                      />
                    </Field>
                    <p className="text-xs leading-5 text-muted-foreground">
                      No phone? Enter one of your recovery codes instead. If you have none left, ask a company admin to reset your password.
                    </p>
                  </>
                ) : (
                  <Field>
                    <div className="flex items-center justify-between">
                      <FieldLabel htmlFor="sign-in-password">Password</FieldLabel>
                      <Link
                        to="/forgot-password"
                        search={slug ? { company: slug } : {}}
                        className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                      >
                        Forgot password?
                      </Link>
                    </div>
                    <Input
                      id="sign-in-password"
                      type="password"
                      autoComplete="current-password"
                      autoFocus
                      value={signInPassword}
                      onChange={(e) => setSignInPassword(e.target.value)}
                      required
                    />
                  </Field>
                )}
                <Button type="submit" size="lg" disabled={pending !== null}>
                  {pending === "password" ? (codeStep ? "Checking…" : "Signing in…") : codeStep ? "Verify and sign in" : "Sign in"}
                </Button>
              </form>
            )}

            {localPreview && !passwordStep && !codeStep ? (
              <div className="flex flex-col gap-2 border-t pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={pending !== null}
                  onClick={() => {
                    setPending("local");
                    setError(null);
                    void continueAsLocalAdmin(returnTo).catch((caught: unknown) => {
                      setError({
                        title: "Local admin sign-in did not complete",
                        message: caught instanceof Error ? caught.message : "Local admin sign-in failed.",
                      });
                      setPending(null);
                    });
                  }}
                >
                  {pending === "local" ? "Signing in as local admin…" : "Continue as local admin"}
                </Button>
                <p className="text-center text-xs leading-5 text-muted-foreground">
                  Local preview only. Signs in a fixed admin on this machine.
                </p>
              </div>
            ) : null}
          </div>

          {mode.showSso && companyFound && !placeholder ? (
            <Collapsible className="rounded-xl border bg-card/60 px-4 py-3 text-card-foreground">
              <CollapsibleTrigger className="group flex w-full items-center justify-between text-sm font-medium">
                Owner recovery
                <ChevronDown className="size-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-3 flex flex-col gap-3">
                <p className="text-xs leading-5 text-muted-foreground">
                  Company owners only, when {SSO_PROVIDER.name} sign-in is unavailable. Works on this company only.
                </p>
                {recovery?.available ? (
                  <>
                    <Field>
                      <FieldLabel htmlFor="recovery-email">Email</FieldLabel>
                      <Input
                        id="recovery-email"
                        type="email"
                        autoComplete="username"
                        value={recoveryEmail}
                        onChange={(event) => setRecoveryEmail(event.target.value)}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="recovery-password">Password</FieldLabel>
                      <Input
                        id="recovery-password"
                        type="password"
                        autoComplete="current-password"
                        value={recoveryPassword}
                        onChange={(event) => setRecoveryPassword(event.target.value)}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="recovery-code">Authenticator code</FieldLabel>
                      <Input
                        id="recovery-code"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        value={recoveryCode}
                        onChange={(event) => setRecoveryCode(event.target.value)}
                      />
                    </Field>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={pending !== null || !recoveryEmail || recoveryPassword.length < 12 || recoveryCode.trim().length < 6}
                      onClick={submitRecovery}
                    >
                      {pending === "recovery" ? "Checking recovery sign-in…" : "Sign in as owner"}
                    </Button>
                  </>
                ) : (
                  <p className="text-xs leading-5 text-muted-foreground">
                    {recovery === undefined
                      ? "Checking whether this company has owner recovery."
                      : "Owner recovery is not enrolled for this company."}
                  </p>
                )}
              </CollapsibleContent>
            </Collapsible>
          ) : null}

          <p className="text-center text-xs leading-5 text-muted-foreground">
            {signup?.enabled ? (
              <>
                <Link to="/start" className="underline underline-offset-4 hover:text-foreground">
                  Start a company
                </Link>
                {" · "}
              </>
            ) : null}
            <Link to="/" className="underline underline-offset-4 hover:text-foreground">
              nidus.sh
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}
