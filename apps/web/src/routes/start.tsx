import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { MarketingFooter, MarketingHeader } from "~/components/marketing/site-header";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Checkbox } from "~/components/ui/checkbox";
import { Field, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { track } from "~/lib/analytics";
import { setCompanySlug } from "~/lib/company-session";

export const Route = createFileRoute("/start")({
  head: () => ({
    meta: [
      { title: "Start a company · Nidus" },
      { name: "robots", content: "noindex, nofollow" },
      {
        name: "description",
        content: "Reserve a company subdomain and sign in with email and password. Microsoft Entra single sign-on is an optional paid add-on.",
      },
    ],
  }),
  component: StartPage,
});

function StartPage() {
  const provision = useMutation(api.tenants.provision);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [ssoAddon, setSsoAddon] = useState(false);
  const [ownerPassword, setOwnerPassword] = useState("");
  const [entraDirectoryId, setDirectory] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setSecret] = useState("");
  const [primaryColor, setPrimary] = useState("");
  const [accentColor, setAccent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState<{ slug: string; url: string; ssoAddonEnabled?: boolean } | null>(null);
  const preview = useQuery(api.tenants.previewSignup, slug.trim().length >= 2 ? { name, slug } : "skip");

  return (
    <div className="min-h-screen bg-background text-foreground">
      <MarketingHeader />
      <main className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[0.85fr_1.15fr]">
        <section>
          <p className="font-mono text-xs tracking-[0.18em] text-primary uppercase">Onboarding</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-tight text-balance">Reserve a company subdomain.</h1>
          <p className="mt-4 text-sm leading-6 text-muted-foreground">
            By default your company signs in with email and password. Set an owner password below and that contact becomes the first admin and owner, who can then add people and assign roles. Microsoft Entra single sign-on is an optional paid add-on: tick the box only if you want it, and you will add your directory details next.
          </p>
          <ol className="mt-6 list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
            <li>Choose a slug that is not reserved.</li>
            <li>Set the first owner sign-in (email and password, or Entra if you add the add-on).</li>
            <li>Sign in on the new host and add your team.</li>
          </ol>
          <p className="mt-6 text-sm">
            <Link to="/" className="underline">
              Back to the overview
            </Link>
          </p>
        </section>
        {created ? (
          <Card>
            <CardHeader>
              <CardTitle>Company reserved</CardTitle>
              <CardDescription>
                Sign in at{" "}
                <a className="font-mono underline" href={created.url}>
                  {created.url}
                </a>{" "}
                {created.ssoAddonEnabled
                  ? "with a Microsoft account in that directory. That first sign-in is the admin and owner until group mappings replace it. After signing in, check Administration → Entra for the exact redirect URIs to register."
                  : "with the contact email and the owner password you just set. Then add people and assign roles from Administration → Users."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button
                type="button"
                onClick={() => {
                  setCompanySlug(created.slug);
                  window.location.assign(`/sign-in?company=${encodeURIComponent(created.slug)}`);
                }}
              >
                Continue to company sign-in
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <form
              className="px-6 pb-6"
              onSubmit={(event) => {
                event.preventDefault();
                track("signup_started");
                setPending(true);
                setError(null);
                void provision({
                  name,
                  slug,
                  ssoAddonEnabled: ssoAddon,
                  ...(ssoAddon
                    ? { entraDirectoryId, clientId, clientSecret }
                    : { ownerPassword }),
                  primaryContactName: contactName || undefined,
                  primaryContactEmail: contactEmail || undefined,
                  primaryColor: primaryColor || undefined,
                  accentColor: accentColor || undefined,
                })
                  .then((result) => {
                    track("signup_completed", { ssoAddon: result.ssoAddonEnabled ?? ssoAddon });
                    setCompanySlug(result.slug);
                    setCreated(result);
                  })
                  .catch((caught: unknown) => {
                    setError(readConvexError(caught, "Signup failed."));
                    setPending(false);
                  });
              }}
            >
              <FieldGroup>
                <fieldset className="grid gap-4">
                  <legend className="text-sm font-medium">Company</legend>
                  <Field>
                    <FieldLabel htmlFor="start-name">Company name</FieldLabel>
                    <Input id="start-name" value={name} onChange={(event) => setName(event.target.value)} required autoComplete="organization" />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="start-slug">Subdomain</FieldLabel>
                    <Input
                      id="start-slug"
                      value={slug}
                      autoComplete="off"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      placeholder="northwind"
                      onChange={(event) => setSlug(event.target.value)}
                      required
                    />
                    <p className="text-xs text-muted-foreground">
                      {preview?.url ?? "Letters, numbers, and hyphens. www, app, admin, api, platform, auth, mail, status, and docs are reserved."}
                      {preview ? ` ${preview.message}` : ""}
                    </p>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="start-contact-name">Primary contact</FieldLabel>
                    <Input
                      id="start-contact-name"
                      value={contactName}
                      autoComplete="name"
                      onChange={(event) => setContactName(event.target.value)}
                      required
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="start-contact-email">Contact email</FieldLabel>
                    <Input
                      id="start-contact-email"
                      type="email"
                      autoComplete="email"
                      value={contactEmail}
                      onChange={(event) => setContactEmail(event.target.value)}
                      required
                    />
                  </Field>
                </fieldset>
                <fieldset className="grid gap-4">
                  <legend className="text-sm font-medium">Sign-in</legend>
                  <label className="flex items-start gap-3 text-sm" htmlFor="start-sso-addon">
                    <Checkbox
                      id="start-sso-addon"
                      checked={ssoAddon}
                      onCheckedChange={(value) => setSsoAddon(value === true)}
                    />
                    <span>
                      Add Microsoft Entra single sign-on (paid add-on)
                      <span className="block text-xs leading-5 text-muted-foreground">
                        Optional. Leave this unticked to use email and password sign-in only. No charge is made now.
                      </span>
                    </span>
                  </label>
                  {ssoAddon ? (
                    <>
                      <Field>
                        <FieldLabel htmlFor="start-directory">Entra directory ID</FieldLabel>
                        <Input
                          id="start-directory"
                          value={entraDirectoryId}
                          onChange={(event) => setDirectory(event.target.value)}
                          required
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="start-client">Application client ID</FieldLabel>
                        <Input id="start-client" value={clientId} onChange={(event) => setClientId(event.target.value)} required />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="start-secret">Client secret</FieldLabel>
                        <Input
                          id="start-secret"
                          type="password"
                          autoComplete="new-password"
                          value={clientSecret}
                          onChange={(event) => setSecret(event.target.value)}
                          required
                        />
                      </Field>
                      <p className="text-xs leading-5 text-muted-foreground">
                        After the company is created, sign in with Microsoft on the company host. Administration → Entra lists the exact redirect URIs for the app registration and the sign-in callback guidance.
                      </p>
                    </>
                  ) : (
                    <Field>
                      <FieldLabel htmlFor="start-owner-password">Owner password</FieldLabel>
                      <Input
                        id="start-owner-password"
                        type="password"
                        autoComplete="new-password"
                        minLength={12}
                        value={ownerPassword}
                        onChange={(event) => setOwnerPassword(event.target.value)}
                        required
                      />
                      <p className="text-xs text-muted-foreground">
                        For the primary contact above. This is the first admin and owner sign-in for this company only.
                      </p>
                    </Field>
                  )}
                </fieldset>
                <fieldset className="grid gap-4">
                  <legend className="text-sm font-medium">Brand colors</legend>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="start-primary">Primary color</FieldLabel>
                      <Input
                        id="start-primary"
                        value={primaryColor}
                        placeholder="#18181b"
                        onChange={(event) => setPrimary(event.target.value)}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="start-accent">Accent color</FieldLabel>
                      <Input
                        id="start-accent"
                        value={accentColor}
                        placeholder="#d7a15f"
                        onChange={(event) => setAccent(event.target.value)}
                      />
                    </Field>
                  </div>
                  <p className="text-xs text-muted-foreground">Optional. The marketing site stays on the Nidus brand.</p>
                </fieldset>
                {preview && !preview.signupEnabled ? (
                  <p className="text-sm">
                    Public signup is closed. The address above is a dry run and will not be reserved.{" "}
                    <Link to="/contact" className="font-medium text-primary underline-offset-4 hover:underline">
                      Request access
                    </Link>{" "}
                    and we will set up your company.
                  </p>
                ) : null}
                {error ? (
                  <Alert variant="destructive">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                ) : null}
                <Button type="submit" disabled={pending || preview?.signupEnabled === false || preview?.ok === false}>
                  {pending ? "Reserving…" : "Reserve company"}
                </Button>
              </FieldGroup>
            </form>
          </Card>
        )}
      </main>
      <MarketingFooter />
    </div>
  );
}
