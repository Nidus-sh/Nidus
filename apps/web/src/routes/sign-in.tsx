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
import { KeyRound } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";
import { BrandMark } from "~/components/brand-mark";
import { ThemeToggle } from "~/components/theme-toggle";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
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
      { title: "Find your company · Nidus" },
      {
        name: "description",
        content: "Find a Nidus company by slug and sign in with email and password, or with Microsoft if your company uses Entra single sign-on.",
      },
    ],
  }),
  component: SignInPage,
});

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
    setCodeStep(false);
    setSignInCode("");
  }, [company]);

  useEffect(() => {
    setCanUsePasskey(passkeysSupported());
  }, []);

  async function signInWithPasskey() {
    setPending("passkey");
    setError(null);
    const slug = company.trim().toLowerCase();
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

  return (
    <main
      className={cn("grid min-h-screen bg-background text-foreground lg:grid-cols-[1.1fr_0.9fr]", brand && "brand-tint")}
      style={brand ? (brand as CSSProperties) : undefined}
    >
      <section className="flex flex-col justify-between bg-sidebar px-6 py-8 text-sidebar-foreground md:px-10">
        <div>
          <div className="flex items-center gap-3">
            {branding?.logoUrl ? (
              <CompanyLogo
                className="size-10"
                logoUrl={branding.logoUrl}
                backgroundColor={branding.logoBackgroundColor}
                fallback={branding.brandName.slice(0, 2).toUpperCase()}
              />
            ) : (
              <BrandMark className="size-8 text-sidebar-primary" />
            )}
            <p className="text-sm font-semibold tracking-tight text-sidebar-primary">
              {branding?.brandName ?? "Nidus"}
            </p>
          </div>
          <h1 className="mt-6 max-w-md text-4xl font-semibold tracking-tight">
            {branding ? branding.name : "Tagged devices and stock, with a human on every custody change."}
          </h1>
          <p className="mt-4 max-w-md text-sm leading-6 text-sidebar-foreground/75">
            Intune and Datto can suggest a match. They never create an asset or
            assign it. Access is a role assigned in Nidus, or an Entra security
            group mapped to a role for companies with single sign-on, or it is denied.
          </p>
        </div>
        <p className="mt-10 font-mono text-xs text-sidebar-foreground/60">
          Company sign-in
        </p>
      </section>
      <section className="flex flex-col justify-center gap-6 px-6 py-10 md:px-12">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-2">
          <h2 className="text-2xl font-semibold tracking-tight">Find your company</h2>
          <p className="text-sm text-muted-foreground">
            Enter the company slug. Colors appear when that company exists. Then sign in with email and password, or with Microsoft if your company uses single sign-on.
          </p>
          </div>
          <ThemeToggle />
        </div>
        <Field>
          <FieldLabel htmlFor="company-slug">Company slug</FieldLabel>
          <Input
            id="company-slug"
            value={company}
            autoComplete="organization"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            placeholder="northwind"
            onChange={(event) => setCompany(event.target.value)}
          />
        </Field>
        {placeholder ? (
          <Alert>
            <AlertTitle>Convex is still a placeholder</AlertTitle>
            <AlertDescription>
              Set VITE_CONVEX_URL and VITE_CONVEX_SITE_URL in apps/web/.env.local,
              then restart the web app.
            </AlertDescription>
          </Alert>
        ) : null}
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>{error.title}</AlertTitle>
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        ) : null}
        {mode.showPassword ? (
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              setPending("password");
              setError(null);
              const slug = company.trim().toLowerCase();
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
                        : "Sign-in failed. Check your email and password for this company.",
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
            }}
          >
            {codeStep ? (
              <>
                <p className="text-sm">
                  Enter the 6-digit code from your authenticator app for <span className="font-medium">{signInEmail}</span>.
                </p>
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
              <>
                <Field>
                  <FieldLabel htmlFor="sign-in-email">Email</FieldLabel>
                  <Input id="sign-in-email" type="email" autoComplete="username webauthn" value={signInEmail} onChange={(e) => setSignInEmail(e.target.value)} required />
                </Field>
                <Field>
                  <FieldLabel htmlFor="sign-in-password">Password</FieldLabel>
                  <Input id="sign-in-password" type="password" autoComplete="current-password" value={signInPassword} onChange={(e) => setSignInPassword(e.target.value)} required />
                </Field>
                <Link
                  to="/forgot-password"
                  search={company.trim() ? { company: company.trim().toLowerCase() } : {}}
                  className="-mt-1 self-end text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  Forgot password?
                </Link>
              </>
            )}
            <Button type="submit" disabled={pending !== null}>
              {pending === "password" ? (codeStep ? "Checking…" : "Signing in…") : codeStep ? "Verify and sign in" : "Sign in"}
            </Button>
            {codeStep ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setCodeStep(false);
                  setSignInCode("");
                  setSignInPassword("");
                  setError(null);
                }}
              >
                Use a different account
              </Button>
            ) : canUsePasskey ? (
              <Button type="button" variant="outline" disabled={pending !== null} onClick={() => void signInWithPasskey()}>
                <KeyRound />
                {pending === "passkey" ? "Waiting for your passkey…" : "Sign in with a passkey"}
              </Button>
            ) : null}
            <p className="text-xs leading-5 text-muted-foreground">
              This password works only for this company. The same email in another company has a separate password.
            </p>
          </form>
        ) : null}
        {mode.showMicrosoft ? (
        <Button
          type="button"
          disabled={pending !== null}
          onClick={() => {
            setPending("microsoft");
            setError(null);
            void authClient
              .signIn.social({
                provider: "microsoft",
                callbackURL: signInCallbackUrl({
                  slug: company,
                  apexDomain: signup?.apexDomain || DEFAULT_APEX_DOMAIN,
                  pageUrl: window.location.href,
                  returnTo,
                }),
              })
              .then((result) => {
                if (result.error) {
                  setError({
                    title: "Microsoft sign-in did not complete",
                    message: result.error.message ?? "Microsoft sign-in failed.",
                  });
                  setPending(null);
                } else {
                  track("sign_in_succeeded", { method: "microsoft" });
                }
              })
              .catch((caught: unknown) => {
                setError({
                  title: "Microsoft sign-in did not complete",
                  message: caught instanceof Error ? caught.message : "Microsoft sign-in failed.",
                });
                setPending(null);
              });
          }}
        >
          {pending === "microsoft" ? "Redirecting to Microsoft…" : "Continue with Microsoft"}
        </Button>
        ) : null}
        {mode.showUnconfigured ? (
          <p className="text-sm text-muted-foreground">This company has no sign-in method configured yet. Ask your company admin.</p>
        ) : null}
        {company.trim().length >= 2 && !placeholder ? (
          <Collapsible className="rounded-md border px-3 py-2">
            <CollapsibleTrigger className="text-sm font-medium">Owner recovery</CollapsibleTrigger>
            <CollapsibleContent className="mt-3 flex flex-col gap-3">
              <p className="text-xs leading-5 text-muted-foreground">
                Company owners only, when Microsoft sign-in is unavailable. This password works on
                this company and does not sign in to another company.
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
                    onClick={() => {
                      setPending("recovery");
                      setError(null);
                      const slug = company.trim().toLowerCase();
                      setCompanySlug(slug);
                      void fetch("/api/auth/owner-recovery/sign-in", {
                        method: "POST",
                        credentials: "include",
                        headers: {
                          "content-type": "application/json",
                          "x-itam-company": slug,
                        },
                        body: JSON.stringify({
                          email: recoveryEmail,
                          password: recoveryPassword,
                          code: recoveryCode,
                        }),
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
                    }}
                  >
                    {pending === "recovery" ? "Checking recovery sign-in…" : "Sign in as owner"}
                  </Button>
                </>
              ) : (
                <p className="text-xs leading-5 text-muted-foreground">
                  {recovery === undefined
                    ? "Checking whether this company has owner recovery."
                    : "Owner recovery is not enrolled for this company. Use your company sign-in above."}
                </p>
              )}
            </CollapsibleContent>
          </Collapsible>
        ) : null}
        {localPreview ? (
          <div className="flex flex-col gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending !== null}
              onClick={() => {
                setPending("local");
                setError(null);
                void continueAsLocalAdmin(returnTo)
                  .catch((caught: unknown) => {
                    setError({
                      title: "Local admin sign-in did not complete",
                      message:
                        caught instanceof Error ? caught.message : "Local admin sign-in failed.",
                    });
                    setPending(null);
                  });
              }}
            >
              {pending === "local" ? "Signing in as local admin…" : "Continue as local admin"}
            </Button>
            <p className="text-xs leading-5 text-muted-foreground">
              Local preview only. This signs in a fixed admin on this machine and does not
              contact Microsoft.
            </p>
          </div>
        ) : null}
        <p className="text-xs leading-5 text-muted-foreground">
          {mode.showMicrosoft ? (
            <>
              For companies with Microsoft single sign-on: Entra needs an exact Web redirect URI for the host that starts sign-in and for{" "}
              <span className="font-mono">
                https://{signup?.apexDomain || DEFAULT_APEX_DOMAIN}/api/auth/callback/microsoft
              </span>
              . A wildcard hostname is not accepted. The flow uses the authorization code with PKCE.
            </>
          ) : (
            <>Use the email and password your company admin set for this company.</>
          )}
          {signup?.enabled ? (
            <>
              {" "}
              <Link to="/start" className="underline">
                Start a company
              </Link>
              .
            </>
          ) : null}{" "}
          <Link to="/" className="underline">
            Marketing site
          </Link>
        </p>
      </section>
    </main>
  );
}
