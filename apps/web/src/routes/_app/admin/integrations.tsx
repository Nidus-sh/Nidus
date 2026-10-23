import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { AdminSectionNav } from "~/components/admin-section-nav";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

export const Route = createFileRoute("/_app/admin/integrations")({
  component: IntegrationsPage,
});

function IntegrationsPage() {
  const access = useQuery(api.authz.getMyAccess, {});
  const allowed = access?.permissions.includes("admin.access") ?? false;
  const settings = useQuery(api.discovery.getSettings, allowed ? {} : "skip");

  if (access === undefined || (allowed && settings === undefined)) {
    return <p className="text-sm text-muted-foreground">Loading integrations…</p>;
  }
  if (!allowed || !settings) {
    return (
      <Alert>
        <AlertTitle>Administration is closed</AlertTitle>
        <AlertDescription>Intune and Datto settings require the Admin role.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <AdminSectionNav current="integrations" />
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">Discovery integrations</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Each company stores its own Intune and Datto connection. Secrets are write-only.
            Hourly sync writes source devices only. A person still approves every official asset.
          </p>
        </div>
      </div>
      <IntuneForm
        key={`intune:${settings.intune.updatedAt ?? "none"}:${settings.intune.clientSecretLast4 ?? "none"}`}
        settings={settings.intune}
      />
      <DattoForm
        key={`datto:${settings.datto.updatedAt ?? "none"}:${settings.datto.apiSecretLast4 ?? "none"}`}
        settings={settings.datto}
      />
    </div>
  );
}

function IntuneForm({
  settings,
}: {
  settings: {
    enabled: boolean;
    source: "database" | "environment" | "unconfigured";
    credentialSource: "entra" | "custom";
    directoryId: string | null;
    clientId: string | null;
    clientSecretConfigured: boolean;
    clientSecretLast4: string | null;
    problem: string | null;
  };
}) {
  const update = useMutation(api.discovery.updateIntune);
  const [enabled, setEnabled] = useState(settings.enabled);
  const [credentialSource, setCredentialSource] = useState(settings.credentialSource);
  const [directoryId, setDirectoryId] = useState(settings.directoryId ?? "");
  const [clientId, setClientId] = useState(settings.clientId ?? "");
  const [clientSecret, setClientSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Intune</CardTitle>
        <CardDescription>
          Microsoft Graph managed devices. Use this company’s Entra app when that app has
          DeviceManagementManagedDevices.Read.All, or save a separate application.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <StatusLine
          source={settings.source}
          problem={settings.problem}
          configured={settings.credentialSource === "entra" || settings.clientSecretConfigured}
          secretLabel={
            settings.clientSecretLast4 ? `Client secret ending in ${settings.clientSecretLast4}` : null
          }
        />
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setPending(true);
            setError(null);
            const secret = clientSecret.trim();
            void update({
              enabled,
              credentialSource,
              ...(credentialSource === "custom"
                ? {
                    directoryId,
                    clientId,
                    ...(secret ? { clientSecret: secret } : {}),
                  }
                : {}),
            })
              .then(() => {
                setClientSecret("");
                toast.success("Intune settings saved");
              })
              .catch((caught: unknown) => setError(readConvexError(caught, "Intune settings were rejected.")))
              .finally(() => setPending(false));
          }}
        >
          <FieldGroup>
            <EnableField id="intune-enabled" enabled={enabled} onChange={setEnabled} />
            <Field>
              <FieldLabel htmlFor="intune-source">Credentials</FieldLabel>
              <select
                id="intune-source"
                value={credentialSource}
                onChange={(event) => setCredentialSource(event.target.value as "entra" | "custom")}
                className="h-9 w-full rounded-md border bg-transparent px-3 text-sm"
              >
                <option value="entra">This company’s Entra app</option>
                <option value="custom">Separate Graph application</option>
              </select>
            </Field>
            {credentialSource === "custom" ? (
              <>
                <Field>
                  <FieldLabel htmlFor="intune-directory">Directory ID</FieldLabel>
                  <Input id="intune-directory" value={directoryId} onChange={(event) => setDirectoryId(event.target.value)} className="font-mono" />
                </Field>
                <Field>
                  <FieldLabel htmlFor="intune-client">Application (client) ID</FieldLabel>
                  <Input id="intune-client" value={clientId} onChange={(event) => setClientId(event.target.value)} className="font-mono" />
                </Field>
                <Field>
                  <FieldLabel htmlFor="intune-secret">Client secret</FieldLabel>
                  <Input
                    id="intune-secret"
                    type="password"
                    value={clientSecret}
                    onChange={(event) => setClientSecret(event.target.value)}
                    placeholder={settings.clientSecretConfigured ? "Leave blank to keep the saved secret" : "Paste the client secret"}
                    autoComplete="new-password"
                  />
                  <FieldDescription>Write-only. The full secret is never shown again.</FieldDescription>
                </Field>
              </>
            ) : null}
            {error ? (
              <Alert variant="destructive">
                <AlertTitle>Settings were not saved</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save Intune"}
            </Button>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}

function DattoForm({
  settings,
}: {
  settings: {
    enabled: boolean;
    source: "database" | "environment" | "unconfigured";
    apiUrl: string | null;
    username: string | null;
    apiKeyConfigured: boolean;
    apiKeyLast4: string | null;
    apiSecretConfigured: boolean;
    apiSecretLast4: string | null;
    passwordConfigured: boolean;
    problem: string | null;
  };
}) {
  const update = useMutation(api.discovery.updateDatto);
  const [enabled, setEnabled] = useState(settings.enabled);
  const [apiUrl, setApiUrl] = useState(settings.apiUrl ?? "");
  const [username, setUsername] = useState(settings.username ?? "");
  const [apiKey, setApiKey] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Datto RMM</CardTitle>
        <CardDescription>
          API URL on centrastage.net or datto.com, plus the API key, API secret, username, and
          password. All three secrets stay write-only.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <StatusLine
          source={settings.source}
          problem={settings.problem}
          configured={settings.apiKeyConfigured && settings.apiSecretConfigured && settings.passwordConfigured}
          secretLabel={settings.apiSecretLast4 ? `API secret ending in ${settings.apiSecretLast4}` : null}
        />
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setPending(true);
            setError(null);
            const key = apiKey.trim();
            const secret = apiSecret.trim();
            const nextPassword = password.trim();
            void update({
              enabled,
              apiUrl,
              username,
              ...(key ? { apiKey: key } : {}),
              ...(secret ? { apiSecret: secret } : {}),
              ...(nextPassword ? { password: nextPassword } : {}),
            })
              .then(() => {
                setApiKey("");
                setApiSecret("");
                setPassword("");
                toast.success("Datto settings saved");
              })
              .catch((caught: unknown) => setError(readConvexError(caught, "Datto settings were rejected.")))
              .finally(() => setPending(false));
          }}
        >
          <FieldGroup>
            <EnableField id="datto-enabled" enabled={enabled} onChange={setEnabled} />
            <Field>
              <FieldLabel htmlFor="datto-url">API URL</FieldLabel>
              <Input id="datto-url" value={apiUrl} onChange={(event) => setApiUrl(event.target.value)} placeholder="https://pinotage-api.centrastage.net" className="font-mono" />
            </Field>
            <Field>
              <FieldLabel htmlFor="datto-user">API username</FieldLabel>
              <Input id="datto-user" value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="off" />
            </Field>
            <SecretField id="datto-key" label="API key" value={apiKey} onChange={setApiKey} configured={settings.apiKeyConfigured} last4={settings.apiKeyLast4} />
            <SecretField id="datto-secret" label="API secret" value={apiSecret} onChange={setApiSecret} configured={settings.apiSecretConfigured} last4={settings.apiSecretLast4} />
            <SecretField id="datto-password" label="API password" value={password} onChange={setPassword} configured={settings.passwordConfigured} last4={null} />
            {error ? (
              <Alert variant="destructive">
                <AlertTitle>Settings were not saved</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save Datto"}
            </Button>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}

function EnableField({ id, enabled, onChange }: { id: string; enabled: boolean; onChange: (value: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-sm">
      <input id={id} type="checkbox" checked={enabled} onChange={(event) => onChange(event.target.checked)} />
      Hourly sync enabled
    </label>
  );
}

function SecretField({
  id,
  label,
  value,
  onChange,
  configured,
  last4,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  configured: boolean;
  last4: string | null;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type="password"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={configured ? "Leave blank to keep the saved value" : `Paste the ${label.toLowerCase()}`}
        autoComplete="new-password"
      />
      <FieldDescription>
        {last4 ? `Saved value ending in ${last4}. ` : null}
        Write-only. The full value is never shown again.
      </FieldDescription>
    </Field>
  );
}

function StatusLine({
  source,
  problem,
  configured,
  secretLabel,
}: {
  source: "database" | "environment" | "unconfigured";
  problem: string | null;
  configured: boolean;
  secretLabel: string | null;
}) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      {problem ? (
        <Alert variant="destructive">
          <AlertTitle>Saved settings need attention</AlertTitle>
          <AlertDescription>{problem}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={source === "database" ? "secondary" : "outline"}>
          {source === "database" ? "Saved in ITAM" : source === "environment" ? "Bootstrap from environment" : "Not configured"}
        </Badge>
        <Badge variant={configured ? "secondary" : "outline"}>{configured ? "Credentials configured" : "Credentials missing"}</Badge>
        {secretLabel ? <span className="font-mono text-xs text-muted-foreground">{secretLabel}</span> : null}
      </div>
    </div>
  );
}
