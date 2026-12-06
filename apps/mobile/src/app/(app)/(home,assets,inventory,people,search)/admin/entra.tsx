import { api } from "@itam/convex/api";
import * as Clipboard from "expo-clipboard";
import { Stack } from "expo-router";
import { useEffect, useState } from "react";
import { ActionRow, ErrorNote, Field, FormScreen, Loading, Message, NavRow, Note, RouteError, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useLive, useMutation } from "~/lib/data";
import { useTheme } from "~/lib/theme";

export { RouteError as ErrorBoundary };

export default function AdminEntraScreen() {
  const theme = useTheme();
  const settings = useLive(api.entraConfig.getSettings, {});
  const update = useMutation(api.entraConfig.updateSettings);

  const [tenantId, setTenantId] = useState("");
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [formKey, setFormKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadedTenant = settings.data?.tenantId;
  const loadedClient = settings.data?.clientId;
  useEffect(() => {
    if (settings.status !== "ready") return;
    if (!tenantId && loadedTenant) setTenantId(loadedTenant);
    if (!clientId && loadedClient) setClientId(loadedClient);
    setFormKey((k) => k + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.status, loadedTenant, loadedClient]);

  if (settings.status === "loading") {
    return (
      <>
        <Stack.Screen options={{ title: "Microsoft Entra" }} />
        <Loading />
      </>
    );
  }
  if (settings.status === "error") {
    return (
      <>
        <Stack.Screen options={{ title: "Microsoft Entra" }} />
        <Message icon="warning" title="Couldn't load Entra settings" message={settings.error} />
      </>
    );
  }

  const data = settings.data;
  const canSave = tenantId.trim().length > 0 && clientId.trim().length > 0 && !busy;

  return (
    <>
      <Stack.Screen options={{ title: "Microsoft Entra" }} />
      <FormScreen>
        {notice ? (
          <Section>
            <SectionFooter>
              <Note>{notice}</Note>
            </SectionFooter>
          </Section>
        ) : null}
        <ErrorNote message={error} />
        {data.problem ? (
          <Section>
            <NavRow icon="warning" iconColor={theme.warning} title={data.problem} />
          </Section>
        ) : null}

        <Section title="App registration">
          <Field
            key={`tenant-${formKey}`}
            label="Directory (tenant) ID"
            defaultValue={tenantId}
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setTenantId}
          />
          <Field
            key={`client-${formKey}`}
            label="Application (client) ID"
            defaultValue={clientId}
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setClientId}
          />
          <Field
            key={`secret-${formKey}`}
            placeholder={data.clientSecretLast4 ? `Client secret (…${data.clientSecretLast4})` : "Client secret"}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setSecret}
          />
          <SectionFooter>
            <Note>
              {data.source === "environment"
                ? "Set by the server environment; saving here takes over."
                : "Leave the secret empty to keep the saved one. It is never shown again."}
            </Note>
          </SectionFooter>
        </Section>

        {data.redirectUris.length > 0 ? (
          <Section title="Redirect URIs to register">
            {data.redirectUris.map((uri) => (
              <NavRow
                key={uri}
                title={uri}
                subtitle="Tap to copy"
                onPress={() => {
                  void Clipboard.setStringAsync(uri);
                  setNotice("Redirect URI copied.");
                }}
              />
            ))}
          </Section>
        ) : null}

        <Section>
          <ActionRow
            label={busy ? "Saving…" : "Save"}
            disabled={!canSave}
            onPress={() =>
              void (async () => {
                setBusy(true);
                setError(null);
                setNotice(null);
                try {
                  await update({
                    tenantId: tenantId.trim(),
                    clientId: clientId.trim(),
                    clientSecret: secret.trim() || undefined,
                  });
                  setSecret("");
                  setFormKey((k) => k + 1);
                  setNotice("Saved.");
                } catch (caught) {
                  setError(errorMessage(caught));
                } finally {
                  setBusy(false);
                }
              })()
            }
          />
        </Section>
      </FormScreen>
    </>
  );
}
