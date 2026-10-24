import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { brandCssVars } from "~/lib/brand-theme";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

export const Route = createFileRoute("/_app/admin/branding")({
  component: BrandingPage,
});

function BrandingPage() {
  const access = useQuery(api.authz.getMyAccess, {});
  if (!access?.company || !access.permissions.includes("admin.access")) {
    return <p className="text-sm text-muted-foreground">Branding requires the Admin role.</p>;
  }
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Branding</h1>
        <p className="text-sm text-muted-foreground">
          These colors and the logo apply to this company only. The same deployment serves every company.
        </p>
      </div>
      <BrandingForm
        key={`${access.company.name}:${access.company.primaryColor}:${access.company.accentColor}`}
        name={access.company.name}
        brandName={access.company.brandName}
        primaryColor={access.company.primaryColor}
        accentColor={access.company.accentColor}
        logoUrl={access.company.logoUrl}
      />
    </div>
  );
}

function BrandingForm({
  name,
  brandName,
  primaryColor,
  accentColor,
  logoUrl,
}: {
  name: string;
  brandName: string;
  primaryColor: string;
  accentColor: string;
  logoUrl: string | null;
}) {
  const update = useMutation(api.tenants.updateBranding);
  const uploadUrl = useMutation(api.tenants.generateLogoUploadUrl);
  const setLogo = useMutation(api.tenants.setLogo);
  const [draftName, setName] = useState(name);
  const [draftBrand, setBrand] = useState(brandName);
  const [primary, setPrimary] = useState(primaryColor);
  const [accent, setAccent] = useState(accentColor);

  return (
    <div className="flex flex-col gap-6">
      <form
        className="max-w-lg"
        onSubmit={(event) => {
          event.preventDefault();
          void update({
            name: draftName,
            brandName: draftBrand,
            primaryColor: primary,
            accentColor: accent,
          })
            .then(() => toast.success("Branding saved"))
            .catch((error: unknown) => toast.error(readConvexError(error, "Could not save branding.")));
        }}
      >
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="company-name">Company name</FieldLabel>
            <Input id="company-name" value={draftName} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="brand-name">Brand name</FieldLabel>
            <Input id="brand-name" value={draftBrand} onChange={(event) => setBrand(event.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="primary">Primary color</FieldLabel>
            <Input id="primary" value={primary} onChange={(event) => setPrimary(event.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="accent">Accent color</FieldLabel>
            <Input id="accent" value={accent} onChange={(event) => setAccent(event.target.value)} />
          </Field>
          <Button type="submit">Save branding</Button>
        </FieldGroup>
      </form>
      <BrandPreview primary={primary} accent={accent} name={draftName} brandName={draftBrand} />
      <div className="flex flex-col gap-2">
        {logoUrl ? (
          <img src={logoUrl} alt="" className="size-12 rounded-md border object-contain" />
        ) : null}
        <Field className="max-w-lg">
          <FieldLabel htmlFor="logo">Logo</FieldLabel>
          <Input
            id="logo"
            type="file"
            accept="image/*"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) {
                return;
              }
              void uploadUrl({})
                .then(async (url) => {
                  const response = await fetch(url, {
                    method: "POST",
                    headers: { "Content-Type": file.type || "application/octet-stream" },
                    body: file,
                  });
                  const body = (await response.json()) as { storageId: string };
                  await setLogo({ storageId: body.storageId as never });
                  toast.success("Logo updated");
                })
                .catch((error: unknown) => toast.error(readConvexError(error, "Logo upload failed.")));
            }}
          />
        </Field>
      </div>
    </div>
  );
}

function BrandPreview({
  primary,
  accent,
  name,
  brandName,
}: {
  primary: string;
  accent: string;
  name: string;
  brandName: string;
}) {
  const brand = brandCssVars(primary, accent);
  if (!brand) {
    return <p className="text-sm text-muted-foreground">Enter hex colors like #143531 to preview contrast.</p>;
  }
  return (
    <Card className="max-w-lg" style={brand as CSSProperties}>
      <CardHeader>
        <CardTitle>Preview</CardTitle>
        <CardDescription>
          {brandName || "Brand"} on {name || "this company"}. Text on the brand color is adjusted when the saved hex
          would miss WCAG AA.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-center gap-3 rounded-md bg-sidebar px-3 py-3 text-sidebar-foreground">
          <span className="font-mono text-xs tracking-[0.16em] text-sidebar-primary uppercase">
            {brandName || "Nidus"}
          </span>
          <span className="text-sm">{name || "Company"}</span>
        </div>
        <Button type="button" className="w-fit">
          Primary action
        </Button>
      </CardContent>
    </Card>
  );
}
