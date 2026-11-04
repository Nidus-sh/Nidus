import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { accentSuggestions, brandCssVars, darkTintCssVars, parseHexColor, toHex } from "~/lib/brand-theme";
import { CompanyLogo } from "~/components/company-logo";
import { FaviconSettings } from "~/components/favicon-settings";
import { LogoColorSuggestions } from "~/components/logo-color-suggestions";
import { cn } from "~/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

export const Route = createFileRoute("/_app/admin/branding")({
  component: BrandingPage,
});

const PRIMARY_PRESETS = [
  "#143531",
  "#0f4c4c",
  "#1d3557",
  "#334155",
  "#1e4d2b",
  "#5b2333",
  "#4a3220",
  "#26292b",
] as const;

const ACCENT_PRESETS = [
  "#1f8a7b",
  "#2a9d8f",
  "#0e7490",
  "#1d6fb8",
  "#4d7c0f",
  "#b45309",
  "#c2410c",
  "#be3455",
] as const;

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
        key={`${access.company.name}:${access.company.brandName}:${access.company.primaryColor}:${access.company.accentColor}:${access.company.logoBackgroundColor ?? ""}`}
        name={access.company.name}
        brandName={access.company.brandName}
        primaryColor={access.company.primaryColor}
        accentColor={access.company.accentColor}
        logoUrl={access.company.logoUrl}
        logoBackgroundColor={access.company.logoBackgroundColor ?? null}
        favicon={{
          faviconUrl: access.company.faviconUrl ?? null,
          faviconBackgroundColor: access.company.faviconBackgroundColor ?? null,
          faviconUseLogo: access.company.faviconUseLogo ?? true,
        }}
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
  logoBackgroundColor,
  favicon,
}: {
  name: string;
  brandName: string;
  primaryColor: string;
  accentColor: string;
  logoUrl: string | null;
  logoBackgroundColor: string | null;
  favicon: { faviconUrl: string | null; faviconBackgroundColor: string | null; faviconUseLogo: boolean };
}) {
  const update = useMutation(api.tenants.updateBranding);
  const uploadUrl = useMutation(api.tenants.generateLogoUploadUrl);
  const setLogo = useMutation(api.tenants.setLogo);
  const removeLogo = useMutation(api.tenants.removeLogo);
  const saveLogoBackground = useMutation(api.tenants.setLogoBackground);
  const [logoBg, setLogoBg] = useState(logoBackgroundColor ?? "");
  const [draftName, setName] = useState(name);
  const [draftBrand, setBrand] = useState(brandName);
  const [primary, setPrimary] = useState(primaryColor);
  const [accent, setAccent] = useState(accentColor);

  const primaryRgb = parseHexColor(primary);
  const accentRgb = parseHexColor(accent);
  const primaryValid = primaryRgb !== null || primary.trim() === "";
  const accentValid = accentRgb !== null || accent.trim() === "";
  const accentPresets = accentSuggestions(primary) ?? ACCENT_PRESETS;
  const colorsValid = primaryValid && accentValid;
  const logoBgRgb = parseHexColor(logoBg);
  const logoBgTransparent = logoBg.trim() === "";
  const logoBgValid = logoBgTransparent || logoBgRgb !== null;
  const logoBgNormalized = logoBgRgb ? toHex(logoBgRgb) : null;
  const logoBgDirty = (logoBgNormalized ?? null) !== (logoBackgroundColor ?? null);
  const logoBgPresets = Array.from(
    new Set(["#ffffff", "#f4f4f5", "#18181b", "#000000", primaryRgb ? toHex(primaryRgb) : null, accentRgb ? toHex(accentRgb) : null].filter(
      (value): value is string => value !== null,
    )),
  );

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <form
        className="flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault();
          void update({
            name: draftName,
            brandName: draftBrand,
            primaryColor: primaryRgb ? toHex(primaryRgb) : PRIMARY_PRESETS[0],
            accentColor: accentRgb ? toHex(accentRgb) : ACCENT_PRESETS[0],
          })
            .then(() => toast.success("Branding saved"))
            .catch((error: unknown) => toast.error(readConvexError(error, "Could not save branding.")));
        }}
      >
        <Card>
          <CardHeader>
            <CardTitle>Names</CardTitle>
            <CardDescription>The brand name is what users see in the sidebar and on sign-in.</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="company-name">Company name</FieldLabel>
                <Input id="company-name" value={draftName} onChange={(event) => setName(event.target.value)} />
              </Field>
              <Field>
                <FieldLabel htmlFor="brand-name">Brand name</FieldLabel>
                <Input id="brand-name" value={draftBrand} onChange={(event) => setBrand(event.target.value)} />
              </Field>
            </FieldGroup>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Colors</CardTitle>
            <CardDescription>
              Pick a swatch, use the color picker, or type a hex value. The preview updates as you type.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <ColorField
                id="primary"
                label="Primary color"
                help="Sidebar, primary buttons, and badges in this company. Leave empty to reset. Error and status colors stay fixed."
                value={primary}
                valid={primaryValid}
                presets={PRIMARY_PRESETS}
                onChange={setPrimary}
              />
              <ColorField
                id="accent"
                label="Accent color"
                help="Focus rings and the brand mark in the sidebar. Leave empty to reset. Suggestions update to work with your primary color."
                value={accent}
                valid={accentValid}
                presets={accentPresets}
                onChange={setAccent}
              />
            </FieldGroup>
          </CardContent>
        </Card>

        <LogoColorSuggestions
          logoUrl={logoUrl}
          logoBackground={logoBgNormalized}
          primary={primary}
          accent={accent}
          onApply={(suggestion) => {
            setPrimary(suggestion.primary);
            setAccent(suggestion.accent);
          }}
          onApplyLogoBackground={setLogoBg}
        />

        <div className="flex items-center gap-3">
          <Button type="submit" disabled={!colorsValid}>
            Save branding
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setPrimary(PRIMARY_PRESETS[0]);
              setAccent(ACCENT_PRESETS[0]);
            }}
          >
            Reset colors
          </Button>
          {!colorsValid ? (
            <p className="text-sm text-destructive">Fix the invalid color to save.</p>
          ) : null}
        </div>
      </form>

      <div className="flex flex-col gap-6 lg:sticky lg:top-6">
        <BrandPreview
          primary={primary.trim() === "" ? PRIMARY_PRESETS[0] : primary}
          accent={accent.trim() === "" ? ACCENT_PRESETS[0] : accent}
          name={draftName}
          brandName={draftBrand}
          logoUrl={logoUrl}
          logoBackground={logoBgNormalized}
        />
        <Card>
          <CardHeader>
            <CardTitle>Logo</CardTitle>
            <CardDescription>Replaces the default mark in the sidebar and on sign-in.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {logoUrl ? (
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2" data-testid="logo-preview">
                  <div className="rounded-lg border bg-white p-2" title="On a light page">
                    <CompanyLogo className="size-14" logoUrl={logoUrl} backgroundColor={logoBgNormalized} fallback="" />
                  </div>
                  <div className="rounded-lg border bg-zinc-900 p-2" title="On a dark page">
                    <CompanyLogo className="size-14" logoUrl={logoUrl} backgroundColor={logoBgNormalized} fallback="" />
                  </div>
                </div>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button type="button" variant="outline" size="sm">
                      Remove logo
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Remove this logo?</AlertDialogTitle>
                      <AlertDialogDescription>
                        The uploaded file is deleted and the default Nidus mark is used in the sidebar and on
                        sign-in. You can upload a new logo at any time.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        variant="destructive"
                        onClick={() => {
                          void removeLogo({})
                            .then(() => toast.success("Logo removed"))
                            .catch((error: unknown) =>
                              toast.error(readConvexError(error, "Could not remove the logo.")),
                            );
                        }}
                      >
                        Remove logo
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No logo yet. The default Nidus mark is used.</p>
            )}
            <Field>
              <FieldLabel htmlFor="logo-background">Logo background</FieldLabel>
              <div className="flex items-center gap-2">
                <label
                  className="relative size-10 shrink-0 cursor-pointer overflow-hidden rounded-md border shadow-xs pointer-coarse:size-11"
                  style={
                    logoBgNormalized
                      ? { backgroundColor: logoBgNormalized }
                      : {
                          backgroundImage:
                            "linear-gradient(45deg, #d4d4d8 25%, transparent 25%, transparent 75%, #d4d4d8 75%), linear-gradient(45deg, #d4d4d8 25%, transparent 25%, transparent 75%, #d4d4d8 75%)",
                          backgroundSize: "10px 10px",
                          backgroundPosition: "0 0, 5px 5px",
                        }
                  }
                  title="Pick logo background"
                >
                  <span className="sr-only">Pick logo background</span>
                  <input
                    type="color"
                    aria-label="Pick logo background"
                    className="absolute inset-0 cursor-pointer opacity-0"
                    value={logoBgNormalized ?? "#ffffff"}
                    onChange={(event) => setLogoBg(event.target.value)}
                  />
                </label>
                <Input
                  id="logo-background"
                  value={logoBg}
                  placeholder="Transparent"
                  onChange={(event) => setLogoBg(event.target.value)}
                  className="font-mono uppercase placeholder:normal-case"
                  aria-invalid={!logoBgValid}
                  spellCheck={false}
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Logo background presets">
                <Button
                  type="button"
                  variant={logoBgTransparent ? "secondary" : "outline"}
                  size="sm"
                  aria-pressed={logoBgTransparent}
                  onClick={() => setLogoBg("")}
                >
                  Transparent
                </Button>
                {logoBgPresets.map((preset) => {
                  const selected = logoBgNormalized === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      title={preset}
                      aria-label={`Logo background ${preset}`}
                      aria-pressed={selected}
                      onClick={() => setLogoBg(preset)}
                      className={cn(
                        "size-6 rounded-md border transition-transform hover:scale-110 pointer-coarse:size-11",
                        selected && "ring-2 ring-ring ring-offset-2 ring-offset-background",
                      )}
                      style={{ backgroundColor: preset }}
                    />
                  );
                })}
              </div>
              {logoBgValid ? (
                <p className="text-xs text-muted-foreground">
                  Fills the rounded tile behind the logo in the sidebar and on sign-in. Transparent keeps the logo as
                  uploaded.
                </p>
              ) : (
                <p className="text-xs text-destructive">Use a hex color like #ffffff, or Transparent.</p>
              )}
              <Button
                type="button"
                size="sm"
                className="w-fit"
                disabled={!logoBgValid || !logoBgDirty}
                onClick={() => {
                  void saveLogoBackground({ color: logoBgNormalized })
                    .then(() => toast.success(logoBgNormalized ? "Logo background saved" : "Logo background cleared"))
                    .catch((error: unknown) =>
                      toast.error(readConvexError(error, "Could not save the logo background.")),
                    );
                }}
              >
                Save logo background
              </Button>
            </Field>
            <Field>
              <FieldLabel htmlFor="logo">Upload logo</FieldLabel>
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
          </CardContent>
        </Card>
        <FaviconSettings
          key={`${favicon.faviconUrl ?? ""}:${favicon.faviconBackgroundColor ?? ""}:${favicon.faviconUseLogo}`}
          brandName={brandName}
          logoUrl={logoUrl}
          {...favicon}
        />
      </div>
    </div>
  );
}

function ColorField({
  id,
  label,
  help,
  value,
  valid,
  presets,
  onChange,
}: {
  id: string;
  label: string;
  help: string;
  value: string;
  valid: boolean;
  presets: readonly string[];
  onChange: (value: string) => void;
}) {
  const rgb = parseHexColor(value);
  const normalized = rgb ? toHex(rgb) : null;
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex items-center gap-2">
        <label
          className="relative size-10 shrink-0 cursor-pointer overflow-hidden rounded-md border shadow-xs pointer-coarse:size-11"
          style={{ backgroundColor: normalized ?? "transparent" }}
          title={`Pick ${label.toLowerCase()}`}
        >
          <span className="sr-only">Pick {label.toLowerCase()}</span>
          <input
            type="color"
            aria-label={`Pick ${label.toLowerCase()}`}
            className="absolute inset-0 cursor-pointer opacity-0"
            value={normalized ?? "#143531"}
            onChange={(event) => onChange(event.target.value)}
          />
        </label>
        <Input
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="font-mono uppercase"
          aria-invalid={!valid}
          spellCheck={false}
        />
      </div>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`${label} presets`}>
        {presets.map((preset) => {
          const selected = normalized === preset;
          return (
            <button
              key={preset}
              type="button"
              title={preset}
              aria-label={`${label} ${preset}`}
              aria-pressed={selected}
              onClick={() => onChange(preset)}
              className={cn(
                "size-6 rounded-md border transition-transform hover:scale-110 pointer-coarse:size-11",
                selected && "ring-2 ring-ring ring-offset-2 ring-offset-background",
              )}
              style={{ backgroundColor: preset }}
            />
          );
        })}
      </div>
      {valid ? (
        <p className="text-xs text-muted-foreground">{help}</p>
      ) : (
        <p className="text-xs text-destructive">Use a hex color like #143531.</p>
      )}
    </Field>
  );
}

function BrandPreview({
  primary,
  accent,
  name,
  brandName,
  logoUrl,
  logoBackground,
}: {
  primary: string;
  accent: string;
  name: string;
  brandName: string;
  logoUrl: string | null;
  logoBackground: string | null;
}) {
  const brand = brandCssVars(primary, accent);
  const tint = darkTintCssVars(accent);
  if (!brand) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Preview</CardTitle>
          <CardDescription>Enter hex colors like #143531 to preview contrast.</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  return (
    <Card style={brand as CSSProperties}>
      <CardHeader>
        <CardTitle>Preview</CardTitle>
        <CardDescription>
          {brandName || "Brand"} on {name || "this company"}. Text on the brand color is adjusted when the saved hex
          would miss WCAG AA.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-center gap-3 rounded-md bg-sidebar px-3 py-3 text-sidebar-foreground">
          {logoUrl ? (
            <CompanyLogo className="size-8" logoUrl={logoUrl} backgroundColor={logoBackground} fallback="" />
          ) : null}
          <span className="font-mono text-xs tracking-[0.16em] text-sidebar-primary uppercase">
            {brandName || "Nidus"}
          </span>
          <span className="text-sm">{name || "Company"}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" className="w-fit">
            Primary action
          </Button>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="size-3.5 rounded-sm border bg-primary" aria-hidden="true" />
            {primary.toUpperCase()}
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="size-3.5 rounded-sm border bg-[var(--sidebar-primary)]" aria-hidden="true" />
            {accent.toUpperCase()}
          </span>
        </div>
        <div className="dark" data-testid="dark-preview">
          <div
            className="brand-tint flex flex-col gap-2 rounded-md border bg-background p-3 text-foreground"
            style={{ ...(tint ?? {}), ...brand } as CSSProperties}
          >
            <p className="text-xs font-medium text-muted-foreground">Dark mode, tinted toward the accent</p>
            <div className="rounded-md border bg-card p-3 text-card-foreground">
              <p className="text-sm font-medium">Card</p>
              <p className="text-xs text-muted-foreground">Muted text on a card</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">Muted</span>
              <span className="rounded-md bg-accent px-2 py-1 text-xs text-accent-foreground">Hover</span>
              <Button type="button" size="sm" className="ml-auto">
                Action
              </Button>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
