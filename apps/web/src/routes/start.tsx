import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { MarketingFooter, MarketingHeader } from "~/components/marketing/site-header";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { setCompanySlug } from "~/lib/company-session";

export const Route = createFileRoute("/start")({
  head: () => ({
    meta: [
      { title: "Start a company · Nidus" },
      {
        name: "description",
        content: "Reserve a company subdomain, save its Microsoft app registration, and sign in with Entra. Signup does not create a user.",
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
  const [entraDirectoryId, setDirectory] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setSecret] = useState("");
  const [primaryColor, setPrimary] = useState("");
  const [accentColor, setAccent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState<{ slug: string; url: string } | null>(null);
  const preview = useQuery(api.tenants.previewSignup, slug.trim().length >= 2 ? { name, slug } : "skip");

  return (
    <div className="min-h-screen bg-background text-foreground">
      <MarketingHeader />
      <main className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[0.85fr_1.15fr]">
        <section>
          <p className="font-mono text-xs tracking-[0.18em] text-primary uppercase">Onboarding</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-tight text-balance">Reserve a company subdomain.</h1>
          <p className="mt-4 text-sm leading-6 text-muted-foreground">
            This stores the company, its colors, and its Microsoft app registration. It does not create a user, and the client secret is not shown again. The first person who signs in with that directory on the company host becomes the admin and the owner until you map Entra groups.
          </p>
          <ol className="mt-6 list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
            <li>Choose a slug that is not reserved.</li>
            <li>Save the directory, client id, and secret.</li>
            <li>Sign in with Microsoft on the new host.</li>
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
                with a Microsoft account in that directory. That first sign-in is the admin until group mappings replace it.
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
                setPending(true);
                setError(null);
                void provision({
                  name,
                  slug,
                  entraDirectoryId,
                  clientId,
                  clientSecret,
                  primaryContactName: contactName || undefined,
                  primaryContactEmail: contactEmail || undefined,
                  primaryColor: primaryColor || undefined,
                  accentColor: accentColor || undefined,
                })
                  .then((result) => {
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
                    <Input id="start-name" value={name} onChange={(event) => setName(event.target.value)} required />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="start-slug">Subdomain</FieldLabel>
                    <Input
                      id="start-slug"
                      value={slug}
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
                      onChange={(event) => setContactName(event.target.value)}
                      required
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="start-contact-email">Contact email</FieldLabel>
                    <Input
                      id="start-contact-email"
                      type="email"
                      value={contactEmail}
                      onChange={(event) => setContactEmail(event.target.value)}
                      required
                    />
                  </Field>
                </fieldset>
                <fieldset className="grid gap-4">
                  <legend className="text-sm font-medium">Microsoft directory</legend>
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
                </fieldset>
                <fieldset className="grid gap-4">
                  <legend className="text-sm font-medium">Brand colors</legend>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="start-primary">Primary color</FieldLabel>
                      <Input
                        id="start-primary"
                        value={primaryColor}
                        placeholder="#143531"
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
                  <p className="text-sm">Public signup is closed. The address above is a dry run and will not be reserved.</p>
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
