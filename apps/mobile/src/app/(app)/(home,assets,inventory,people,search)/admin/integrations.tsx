import { api } from "@itam/convex/api";
import type { MdmSource } from "@itam/shared";
import { Picker, Switch } from "@expo/ui";
import { Stack } from "expo-router";
import { useEffect, useState } from "react";
import { ActionRow, ErrorNote, Field, FormScreen, InfoRow, Loading, Message, Note, RouteError, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useAction, useLive, useMutation } from "~/lib/data";
import { formatDateTime } from "~/lib/format";

export { RouteError as ErrorBoundary };

type SourceFieldSpec = { key: string; label: string; placeholder: string };

const MDM_META: Record<MdmSource, { fields: SourceFieldSpec[]; secretLabel: string; help: string }> = {
  jamf: {
    fields: [
      { key: "baseUrl", label: "Jamf Pro URL", placeholder: "https://yourco.jamfcloud.com" },
      { key: "clientId", label: "API client ID", placeholder: "" },
    ],
    secretLabel: "API client secret",
    help: "In Jamf Pro, create an API role with Read Computers and Read Mobile Devices, then an API client for it.",
  },
  kandji: {
    fields: [{ key: "apiUrl", label: "Kandji API URL", placeholder: "https://yourco.api.kandji.io" }],
    secretLabel: "API token",
    help: "In Kandji, Settings → Access → API Token: create a token with Device list permission.",
  },
  google: {
    fields: [
      { key: "customerId", label: "Customer ID", placeholder: "my_customer" },
      { key: "adminEmail", label: "Workspace admin email", placeholder: "admin@yourco.com" },
      { key: "serviceAccountEmail", label: "Service account email", placeholder: "…iam.gserviceaccount.com" },
    ],
    secretLabel: "Service account JSON key or private key",
    help: "Grant domain-wide delegation for https://www.googleapis.com/auth/admin.directory.device.chromeos.readonly.",
  },
};

function DeviceSourceSection({
  source,
  onSave,
  onSync,
}: {
  source: {
    provider: MdmSource;
    label: string;
    entitled: boolean;
    enabled: boolean;
    fields: Record<string, string | null>;
    secretConfigured: boolean;
    secretLast4: string | null;
    problem: string | null;
  };
  onSave: (enabled: boolean, fields: Record<string, string>, secret?: string) => Promise<void>;
  onSync: () => Promise<void>;
}) {
  const meta = MDM_META[source.provider];
  const [enabled, setEnabled] = useState(source.enabled);
  const [fields, setFields] = useState<Record<string, string>>(() =>
    Object.fromEntries(meta.fields.map((f) => [f.key, source.fields[f.key] ?? ""])),
  );
  const [secret, setSecret] = useState("");
  const [formKey, setFormKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEnabled(source.enabled);
    setFields(Object.fromEntries(meta.fields.map((f) => [f.key, source.fields[f.key] ?? ""])));
    setFormKey((k) => k + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source.enabled, JSON.stringify(source.fields)]);

  return (
    <Section title={source.label}>
      {!source.entitled ? (
        <SectionFooter>
          <Note>Comes with the Device management add-on or the Business plan.</Note>
        </SectionFooter>
      ) : (
        <>
          <Switch label={source.label} value={enabled} onValueChange={setEnabled} />
          {meta.fields.map((f) => (
            <Field
              key={`${source.provider}-${f.key}-${formKey}`}
              label={f.label}
              placeholder={f.placeholder || f.label}
              defaultValue={fields[f.key] ?? ""}
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={(text) => setFields((prev) => ({ ...prev, [f.key]: text }))}
            />
          ))}
          <Field
            key={`${source.provider}-secret-${formKey}`}
            placeholder={
              source.secretConfigured
                ? source.secretLast4
                  ? `${meta.secretLabel} (…${source.secretLast4})`
                  : `${meta.secretLabel} (saved)`
                : meta.secretLabel
            }
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setSecret}
          />
          <ActionRow
            label={busy ? "Saving…" : `Save ${source.label}`}
            disabled={busy}
            onPress={() =>
              void (async () => {
                setBusy(true);
                setError(null);
                setNotice(null);
                try {
                  const cleaned = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.trim()]));
                  await onSave(enabled, cleaned, secret.trim() || undefined);
                  setSecret("");
                  setFormKey((k) => k + 1);
                  setNotice(`${source.label} saved.`);
                } catch (caught) {
                  setError(errorMessage(caught));
                } finally {
                  setBusy(false);
                }
              })()
            }
          />
          <ActionRow
            label={`Sync ${source.label} now`}
            disabled={busy || !(source.enabled && source.secretConfigured && !source.problem)}
            onPress={() =>
              void (async () => {
                setBusy(true);
                setError(null);
                setNotice(null);
                try {
                  await onSync();
                  setNotice(`${source.label} sync started.`);
                } catch (caught) {
                  setError(errorMessage(caught));
                } finally {
                  setBusy(false);
                }
              })()
            }
          />
          <SectionFooter>
            <Note tone={error ? "danger" : "secondary"}>{error ?? source.problem ?? notice ?? meta.help}</Note>
          </SectionFooter>
        </>
      )}
    </Section>
  );
}

export default function AdminIntegrationsScreen() {
  const discovery = useLive(api.discovery.getSettings, {});
  const deviceSources = useLive(api.deviceSources.getSettings, {});
  const freshdesk = useLive(api.support.getSettings, {});

  const updateIntune = useMutation(api.discovery.updateIntune);
  const updateDatto = useMutation(api.discovery.updateDatto);
  const syncDiscovery = useMutation(api.discovery.syncNow);
  const saveDeviceSource = useMutation(api.deviceSources.saveSettings);
  const updateFreshdesk = useMutation(api.support.updateSettings);
  const testFreshdesk = useAction(api.support.testConnection);
  const syncFreshdesk = useMutation(api.support.syncNow);

  const [intuneOn, setIntuneOn] = useState(false);
  const [intuneCustom, setIntuneCustom] = useState(false);
  const [intuneDirectory, setIntuneDirectory] = useState("");
  const [intuneClient, setIntuneClient] = useState("");
  const [intuneSecret, setIntuneSecret] = useState("");

  const [dattoOn, setDattoOn] = useState(false);
  const [dattoUrl, setDattoUrl] = useState("");
  const [dattoKey, setDattoKey] = useState("");
  const [dattoSecret, setDattoSecret] = useState("");

  const [fdOn, setFdOn] = useState(false);
  const [fdDomain, setFdDomain] = useState("");
  const [fdField, setFdField] = useState("");
  const [fdKey, setFdKey] = useState("");
  const [fdWebhook, setFdWebhook] = useState("");

  const [formKey, setFormKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (discovery.status !== "ready") return;
    setIntuneOn(discovery.data.intune.enabled);
    setIntuneCustom(discovery.data.intune.credentialSource === "custom");
    setIntuneDirectory(discovery.data.intune.directoryId ?? "");
    setIntuneClient(discovery.data.intune.clientId ?? "");
    setDattoOn(discovery.data.datto.enabled);
    setDattoUrl(discovery.data.datto.apiUrl ?? "");
    setFormKey((k) => k + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discovery.status, discovery.data?.intune.updatedAt, discovery.data?.datto.updatedAt]);

  useEffect(() => {
    if (freshdesk.status !== "ready") return;
    setFdOn(freshdesk.data.enabled);
    setFdDomain(freshdesk.data.domain ?? "");
    setFdField(freshdesk.data.assetTagField ?? "");
    setFormKey((k) => k + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freshdesk.status, freshdesk.data?.updatedAt]);

  async function act(ok: string, fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(ok);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  if (discovery.status === "loading") {
    return (
      <>
        <Stack.Screen options={{ title: "Integrations" }} />
        <Loading />
      </>
    );
  }
  if (discovery.status === "error") {
    return (
      <>
        <Stack.Screen options={{ title: "Integrations" }} />
        <Message icon="warning" title="Couldn't load integrations" message={discovery.error} />
      </>
    );
  }

  const intune = discovery.data.intune;
  const datto = discovery.data.datto;
  const fd = freshdesk.status === "ready" ? freshdesk.data : null;

  return (
    <>
      <Stack.Screen options={{ title: "Integrations" }} />
      <FormScreen>
        {notice ? (
          <Section>
            <SectionFooter>
              <Note>{notice}</Note>
            </SectionFooter>
          </Section>
        ) : null}
        <ErrorNote message={error} />

        <Section title="Microsoft Intune">
          <Switch label="Intune" value={intuneOn} onValueChange={setIntuneOn} />
          <Picker selectedValue={intuneCustom ? "custom" : "entra"} onValueChange={(v) => setIntuneCustom(v === "custom")}>
            <Picker.Item label="Use Entra sign-in app" value="entra" />
            <Picker.Item label="Separate app" value="custom" />
          </Picker>
          {intuneCustom ? (
            <>
              <Field
                key={`intune-dir-${formKey}`}
                label="Directory ID"
                defaultValue={intuneDirectory}
                autoCapitalize="none"
                autoCorrect={false}
                onChangeText={setIntuneDirectory}
              />
              <Field
                key={`intune-client-${formKey}`}
                label="Client ID"
                defaultValue={intuneClient}
                autoCapitalize="none"
                autoCorrect={false}
                onChangeText={setIntuneClient}
              />
              <Field
                key={`intune-secret-${formKey}`}
                placeholder={intune.clientSecretLast4 ? `Client secret (…${intune.clientSecretLast4})` : "Client secret"}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                onChangeText={setIntuneSecret}
              />
            </>
          ) : null}
          <ActionRow
            label="Save Intune"
            disabled={busy}
            onPress={() =>
              void act("Intune saved.", async () => {
                await updateIntune({
                  enabled: intuneOn,
                  credentialSource: intuneCustom ? "custom" : "entra",
                  directoryId: intuneDirectory.trim() || undefined,
                  clientId: intuneClient.trim() || undefined,
                  clientSecret: intuneSecret.trim() || undefined,
                });
                setIntuneSecret("");
                setFormKey((k) => k + 1);
              })
            }
          />
          <ActionRow label="Sync Intune now" disabled={busy} onPress={() => void act("Intune sync started.", () => syncDiscovery({ provider: "intune" }))} />
          <SectionFooter>
            <Note>{intune.problem ?? "Needs DeviceManagementManagedDevices.Read.All (application)."}</Note>
          </SectionFooter>
        </Section>

        <Section title="Datto RMM">
          <Switch label="Datto RMM" value={dattoOn} onValueChange={setDattoOn} />
          <Field
            key={`datto-url-${formKey}`}
            label="API URL"
            placeholder="https://…-api.centrastage.net"
            defaultValue={dattoUrl}
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setDattoUrl}
          />
          <Field
            key={`datto-key-${formKey}`}
            placeholder={datto.apiKeyLast4 ? `API key (…${datto.apiKeyLast4})` : "API key"}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setDattoKey}
          />
          <Field
            key={`datto-secret-${formKey}`}
            placeholder={datto.apiSecretLast4 ? `API secret key (…${datto.apiSecretLast4})` : "API secret key"}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setDattoSecret}
          />
          <ActionRow
            label="Save Datto"
            disabled={busy}
            onPress={() =>
              void act("Datto saved.", async () => {
                await updateDatto({
                  enabled: dattoOn,
                  apiUrl: dattoUrl.trim(),
                  apiKey: dattoKey.trim() || undefined,
                  apiSecret: dattoSecret.trim() || undefined,
                });
                setDattoKey("");
                setDattoSecret("");
                setFormKey((k) => k + 1);
              })
            }
          />
          <ActionRow label="Sync Datto now" disabled={busy} onPress={() => void act("Datto sync started.", () => syncDiscovery({ provider: "datto" }))} />
          <SectionFooter>
            <Note>{datto.problem ?? "In Datto RMM, Setup → Users: generate API keys for a user with API access, then copy the API URL, key and secret key."}</Note>
          </SectionFooter>
        </Section>

        {(deviceSources.data?.settings ?? []).map((source) => (
          <DeviceSourceSection
            key={source.provider}
            source={source}
            onSave={async (enabled, fields, secret) => {
              await saveDeviceSource({ provider: source.provider, enabled, fields, secret });
            }}
            onSync={async () => {
              await syncDiscovery({ provider: source.provider });
            }}
          />
        ))}

        <Section title="Freshdesk">
          <Switch label="Freshdesk" value={fdOn} onValueChange={setFdOn} />
          <Field
            key={`fd-domain-${formKey}`}
            label="Domain"
            placeholder="company.freshdesk.com"
            defaultValue={fdDomain}
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setFdDomain}
          />
          <Field
            key={`fd-field-${formKey}`}
            label="Asset tag field"
            placeholder="Optional"
            defaultValue={fdField}
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setFdField}
          />
          <Field
            key={`fd-key-${formKey}`}
            placeholder={fd?.apiKeyLast4 ? `API key (…${fd.apiKeyLast4})` : "API key"}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setFdKey}
          />
          <Field
            key={`fd-webhook-${formKey}`}
            placeholder={fd?.webhookSecretLast4 ? `Webhook secret (…${fd.webhookSecretLast4})` : "Webhook secret"}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setFdWebhook}
          />
          {fd?.lastSync ? <InfoRow label="Last sync" value={`${fd.lastSync.status} · ${formatDateTime(fd.lastSync.startedAt)}`} /> : null}
          <ActionRow
            label="Save Freshdesk"
            disabled={busy}
            onPress={() =>
              void act("Freshdesk saved.", async () => {
                await updateFreshdesk({
                  enabled: fdOn,
                  domain: fdDomain.trim(),
                  assetTagField: fdField.trim() || undefined,
                  apiKey: fdKey.trim() || undefined,
                  webhookSecret: fdWebhook.trim() || undefined,
                });
                setFdKey("");
                setFdWebhook("");
                setFormKey((k) => k + 1);
              })
            }
          />
          <ActionRow
            label="Test Freshdesk connection"
            disabled={busy}
            onPress={() =>
              void (async () => {
                setBusy(true);
                setError(null);
                setNotice(null);
                try {
                  const res = await testFreshdesk({});
                  if (res.ok) setNotice(`Connected as ${res.agentName}.`);
                  else setError(res.message);
                } catch (caught) {
                  setError(errorMessage(caught));
                } finally {
                  setBusy(false);
                }
              })()
            }
          />
          <ActionRow label="Sync Freshdesk now" disabled={busy} onPress={() => void act("Freshdesk sync started.", () => syncFreshdesk({}))} />
          <SectionFooter>
            <Note>{fd?.problem ?? "Secrets are never shown again; leave a field empty to keep it."}</Note>
          </SectionFooter>
        </Section>
      </FormScreen>
    </>
  );
}
