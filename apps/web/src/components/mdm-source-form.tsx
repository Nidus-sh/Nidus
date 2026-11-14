import { api } from "@itam/convex/api";
import { readConvexError, type MdmSource } from "@itam/shared";
import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { SwitchField } from "~/components/switch-field";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";

type Settings = {
  provider: MdmSource;
  label: string;
  enabled: boolean;
  entitled: boolean;
  fields: Record<string, string | null>;
  secretConfigured: boolean;
  secretLast4: string | null;
  problem: string | null;
};

const COPY: Record<MdmSource, { intro: string; fields: Array<{ key: string; label: string; placeholder: string; hint?: string }>; secretLabel: string; secretHint: string }> = {
  jamf: {
    intro: "Jamf Pro computers and mobile devices. Create an API client in Jamf Pro (Settings → API roles and clients) with Read Computers and Read Mobile Devices.",
    fields: [
      { key: "baseUrl", label: "Jamf Pro URL", placeholder: "https://yourco.jamfcloud.com" },
      { key: "clientId", label: "API client ID", placeholder: "" },
    ],
    secretLabel: "API client secret",
    secretHint: "Write-only once saved.",
  },
  kandji: {
    intro: "Every Kandji device. Create an API token in Kandji (Settings → Access → API token) with the Device list permission.",
    fields: [{ key: "apiUrl", label: "API URL", placeholder: "https://yourco.api.kandji.io" }],
    secretLabel: "API token",
    secretHint: "Write-only once saved.",
  },
  google: {
    intro:
      "ChromeOS devices in Google Workspace. Use a service account with domain-wide delegation for the read-only ChromeOS device scope (admin.directory.device.chromeos.readonly), acting as a Workspace admin.",
    fields: [
      { key: "customerId", label: "Customer ID", placeholder: "my_customer", hint: "Leave as my_customer unless you manage several." },
      { key: "adminEmail", label: "Admin to act as", placeholder: "admin@yourschool.org" },
      { key: "serviceAccountEmail", label: "Service account email", placeholder: "nidus@project.iam.gserviceaccount.com" },
    ],
    secretLabel: "Service account key (JSON)",
    secretHint: "Paste the downloaded JSON key file. Only the private key is kept, and it is never shown again.",
  },
};

export function MdmSourceForm({ settings }: { settings: Settings }) {
  const save = useMutation(api.deviceSources.saveSettings);
  const copy = COPY[settings.provider];
  const [enabled, setEnabled] = useState(settings.enabled);
  const [fields, setFields] = useState<Record<string, string>>(
    Object.fromEntries(copy.fields.map((field) => [field.key, settings.fields[field.key] ?? ""])),
  );
  const [secret, setSecret] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = (key: string) => `${settings.provider}-${key}`;

  return (
    <section className="grid gap-4 border-t pt-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <div className="flex flex-col gap-1">
        <h2 className="flex items-center gap-2 font-medium">
          {settings.label}
          {!settings.entitled ? <Badge variant="secondary">Needs the Datto add-on</Badge> : null}
        </h2>
        <p className="text-sm text-muted-foreground">{copy.intro}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-4 rounded-lg border bg-card p-4">
        <p className="text-sm text-muted-foreground">
          {settings.problem ??
            (settings.secretConfigured
              ? `Saved${settings.secretLast4 ? `, secret ending in ${settings.secretLast4}` : ""}. ${settings.enabled ? "Syncs hourly." : "Sync is off."}`
              : "Not set up.")}
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setPending(true);
            setError(null);
            void save({ provider: settings.provider, enabled, fields, ...(secret.trim() ? { secret } : {}) })
              .then(() => {
                setSecret("");
                toast.success(`${settings.label} settings saved`);
              })
              .catch((caught: unknown) => setError(readConvexError(caught, `${settings.label} settings were rejected.`)))
              .finally(() => setPending(false));
          }}
        >
          <FieldGroup>
            <SwitchField id={id("enabled")} label="Hourly sync enabled" checked={enabled} onCheckedChange={setEnabled} />
            {copy.fields.map((field) => (
              <Field key={field.key}>
                <FieldLabel htmlFor={id(field.key)}>{field.label}</FieldLabel>
                <Input
                  id={id(field.key)}
                  value={fields[field.key] ?? ""}
                  placeholder={field.placeholder}
                  className="font-mono"
                  autoComplete="off"
                  onChange={(event) => setFields((current) => ({ ...current, [field.key]: event.target.value }))}
                />
                {field.hint ? <FieldDescription>{field.hint}</FieldDescription> : null}
              </Field>
            ))}
            <Field>
              <FieldLabel htmlFor={id("secret")}>{copy.secretLabel}</FieldLabel>
              {settings.provider === "google" ? (
                <Textarea id={id("secret")} rows={4} className="font-mono text-xs" value={secret} onChange={(event) => setSecret(event.target.value)} placeholder={settings.secretConfigured ? "Saved. Paste a new key to replace it." : ""} />
              ) : (
                <Input id={id("secret")} type="password" autoComplete="off" value={secret} onChange={(event) => setSecret(event.target.value)} placeholder={settings.secretConfigured ? `Saved (ends in ${settings.secretLast4 ?? "…"}). Leave blank to keep it.` : ""} />
              )}
              <FieldDescription>{copy.secretHint}</FieldDescription>
            </Field>
            {error ? <p className="text-sm text-destructive">{error}</p> : null}
            <div>
              <Button type="submit" disabled={pending}>
                Save {settings.label}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </div>
    </section>
  );
}
