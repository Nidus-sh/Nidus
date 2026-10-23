import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { setCompanySlug } from "~/lib/company-session";

export const Route = createFileRoute("/signup")({
  component: SignupPage,
});

function SignupPage() {
  const available = useQuery(api.system.signupAvailable, {});
  const provision = useMutation(api.tenants.provision);
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [entraDirectoryId, setDirectory] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-6 px-6 py-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Create a company</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This stores the company, its colors, and its Microsoft app registration. It does not create your user.
          The first person who signs in with that directory becomes the admin until you map Entra groups.
        </p>
      </div>
      {available && !available.enabled ? (
        <p className="text-sm">Company signup is closed on this deployment. Ask an operator to enable it.</p>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setPending(true);
            setError(null);
            void provision({ name, slug, entraDirectoryId, clientId, clientSecret })
              .then((result) => {
                setCompanySlug(result.slug);
                void navigate({ to: "/sign-in", search: { company: result.slug } });
              })
              .catch((caught: unknown) => {
                setError(readConvexError(caught, "Signup failed."));
                setPending(false);
              });
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="signup-name">Company name</FieldLabel>
              <Input id="signup-name" value={name} onChange={(event) => setName(event.target.value)} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="signup-slug">Sign-in slug</FieldLabel>
              <Input id="signup-slug" value={slug} onChange={(event) => setSlug(event.target.value)} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="signup-directory">Entra directory ID</FieldLabel>
              <Input
                id="signup-directory"
                value={entraDirectoryId}
                onChange={(event) => setDirectory(event.target.value)}
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="signup-client">Application client ID</FieldLabel>
              <Input id="signup-client" value={clientId} onChange={(event) => setClientId(event.target.value)} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="signup-secret">Client secret</FieldLabel>
              <Input
                id="signup-secret"
                type="password"
                value={clientSecret}
                onChange={(event) => setSecret(event.target.value)}
                required
              />
            </Field>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <Button type="submit" disabled={pending || available === undefined}>
              {pending ? "Creating…" : "Create company"}
            </Button>
          </FieldGroup>
        </form>
      )}
      <Link to="/sign-in" search={{ company: "" }} className="text-sm underline">
        Back to sign in
      </Link>
    </main>
  );
}
