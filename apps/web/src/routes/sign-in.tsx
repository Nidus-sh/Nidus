import { api } from "@itam/convex/api";
import {
  DEFAULT_APEX_DOMAIN,
  LOCAL_DEV_ADMIN_EMAIL,
  LOCAL_DEV_ADMIN_NAME,
  LOCAL_DEV_ADMIN_PASSWORD,
  signInCallbackUrl,
} from "@itam/shared";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useConvexConnectionState, useQuery } from "convex/react";
import { useEffect, useState, type CSSProperties } from "react";
import { BrandMark } from "~/components/brand-mark";
import { ThemeToggle } from "~/components/theme-toggle";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "~/components/ui/avatar";
import { Button } from "~/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { brandCssVars } from "~/lib/brand-theme";
import { authClient } from "~/lib/auth-client";
import { companySlugFromBrowser } from "~/lib/company-host";
import { setCompanySlug } from "~/lib/company-session";
import { convexIsPlaceholder } from "~/lib/utils";

export const Route = createFileRoute("/sign-in")({
  validateSearch: (search: Record<string, unknown>) => ({
    company: typeof search.company === "string" ? search.company : "",
  }),
  beforeLoad: ({ context }) => {
    if (context.isAuthenticated) {
      throw redirect({ to: "/dashboard" });
    }
  },
  head: () => ({
    meta: [
      { title: "Find your company · Nidus" },
      {
        name: "description",
        content: "Find a Nidus company by slug and sign in with Microsoft Entra.",
      },
    ],
  }),
  component: SignInPage,
});

function authErrorMessage(error: { message?: string } | null | undefined, fallback: string) {
  return error?.message ?? fallback;
}

async function continueAsLocalAdmin() {
  const credentials = {
    email: LOCAL_DEV_ADMIN_EMAIL,
    password: LOCAL_DEV_ADMIN_PASSWORD,
    callbackURL: "/dashboard",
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
  window.location.assign("/dashboard");
}

function SignInPage() {
  const search = Route.useSearch();
  const [company, setCompany] = useState(search.company);
  const [error, setError] = useState<{ title: string; message: string } | null>(null);
  const [pending, setPending] = useState<"microsoft" | "local" | "recovery" | null>(null);
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [recoveryPassword, setRecoveryPassword] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const placeholder = convexIsPlaceholder();
  const connection = useConvexConnectionState();
  const health = useQuery(api.system.health, placeholder ? "skip" : {});
  const localDev = useQuery(api.system.localDevBypass, placeholder ? "skip" : {});
  const signup = useQuery(api.system.signupAvailable, placeholder ? "skip" : {});
  const branding = useQuery(
    api.tenants.previewBySlug,
    placeholder || company.trim().length < 2 ? "skip" : { slug: company },
  );
  const recovery = useQuery(
    api.ownerRecovery.signInAvailable,
    placeholder || company.trim().length < 2 ? "skip" : { slug: company },
  );
  const localPreview = localDev?.enabled === true;
  const brand = branding ? brandCssVars(branding.primaryColor, branding.accentColor) : null;

  useEffect(() => {
    if (!search.company) {
      const fromHost = companySlugFromBrowser();
      if (fromHost) {
        setCompany(fromHost);
      }
    }
  }, [search.company]);

  useEffect(() => {
    setCompanySlug(company);
  }, [company]);

  return (
    <main
      className="grid min-h-screen lg:grid-cols-[1.1fr_0.9fr]"
      style={brand ? (brand as CSSProperties) : undefined}
    >
      <section className="flex flex-col justify-between bg-sidebar px-6 py-8 text-sidebar-foreground md:px-10">
        <div>
          <div className="flex items-center gap-3">
            {branding?.logoUrl ? (
              <Avatar className="size-10 rounded-md">
                <AvatarImage src={branding.logoUrl} alt="" className="object-contain" />
                <AvatarFallback className="rounded-md">
                  {branding.brandName.slice(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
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
            assign it. Access is an Entra security group mapped to a Nidus role,
            or it is denied.
          </p>
        </div>
        <p className="mt-10 font-mono text-xs text-sidebar-foreground/60">
          Organization tenant only
        </p>
      </section>
      <section className="flex flex-col justify-center gap-6 px-6 py-10 md:px-12">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-2">
          <h2 className="text-2xl font-semibold tracking-tight">Find your company</h2>
          <p className="text-sm text-muted-foreground">
            Enter the company slug. Colors appear when that company exists. Then continue with Microsoft in that directory.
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
            placeholder="northwind"
            onChange={(event) => setCompany(event.target.value)}
          />
        </Field>
        {placeholder ? (
          <Alert>
            <AlertTitle>Convex is still a placeholder</AlertTitle>
            <AlertDescription>
              Set VITE_CONVEX_URL and VITE_CONVEX_SITE_URL in apps/web/.env.local,
              then restart the web app. Sign-in also needs the Microsoft variables
              on the Convex deployment.
            </AlertDescription>
          </Alert>
        ) : (
          <p className="font-mono text-xs text-muted-foreground">
            {connection.isWebSocketConnected && health?.ok
              ? "Connected to Convex"
              : "Connecting to Convex…"}
          </p>
        )}
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>{error.title}</AlertTitle>
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        ) : null}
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
                }),
              })
              .then((result) => {
                if (result.error) {
                  setError({
                    title: "Microsoft sign-in did not complete",
                    message: result.error.message ?? "Microsoft sign-in failed.",
                  });
                  setPending(null);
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
                          window.location.assign("/dashboard");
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
                    : "Owner recovery is not enrolled for this company. Use Microsoft sign-in."}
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
                void continueAsLocalAdmin()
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
          Entra needs an exact Web redirect URI for the host that starts sign-in and for{" "}
          <span className="font-mono">
            https://{signup?.apexDomain || DEFAULT_APEX_DOMAIN}/api/auth/callback/microsoft
          </span>
          . A wildcard hostname is not accepted. The flow uses the authorization code with PKCE.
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
