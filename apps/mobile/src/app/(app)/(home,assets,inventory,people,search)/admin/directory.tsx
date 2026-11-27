import { api } from "@itam/convex/api";
import { Switch } from "@expo/ui";
import { Stack } from "expo-router";
import { useState } from "react";
import { ActionRow, ErrorNote, FormScreen, InfoRow, Loading, Message, NavRow, Note, RouteError, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useLive, useMutation } from "~/lib/data";
import { whole } from "~/lib/format";
import { useTheme } from "~/lib/theme";

export { RouteError as ErrorBoundary };

export default function AdminDirectoryScreen() {
  const theme = useTheme();
  const status = useLive(api.directory.status, {});
  const syncNow = useMutation(api.directory.syncNow);
  const update = useMutation(api.directory.updateSettings);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  if (status.status === "loading") {
    return (
      <>
        <Stack.Screen options={{ title: "Directory sync" }} />
        <Loading />
      </>
    );
  }
  if (status.status === "error") {
    return (
      <>
        <Stack.Screen options={{ title: "Directory sync" }} />
        <Message icon="warning" title="Couldn't load directory sync" message={status.error} />
      </>
    );
  }

  const data = status.data;
  const s = data.settings;

  return (
    <>
      <Stack.Screen options={{ title: "Directory sync" }} />
      <FormScreen>
        {notice ? (
          <Section>
            <SectionFooter>
              <Note>{notice}</Note>
            </SectionFooter>
          </Section>
        ) : null}
        <ErrorNote message={error} />
        {data.blocker ? (
          <Section>
            <NavRow icon="warning" iconColor={theme.warning} title={data.blocker} />
          </Section>
        ) : null}

        <Section title="People">
          <InfoRow label="Total" value={whole(data.counts.total)} />
          <InfoRow label="Active" value={whole(data.counts.active)} />
          <InfoRow label="Departed" value={whole(data.counts.departed)} />
          <InfoRow label="Guests" value={whole(data.counts.guests)} />
          <InfoRow label="Unlicensed" value={whole(data.counts.unlicensed)} />
          <ActionRow label="Sync now" disabled={busy} onPress={() => void act("Directory sync started.", () => syncNow({}))} />
        </Section>

        <Section title="Settings">
          <Switch label="Sync people from Entra" value={s.syncEnabled} onValueChange={(v) => void act("Saved.", () => update({ syncEnabled: v }))} />
          <Switch label="Include guests" value={s.includeGuests} onValueChange={(v) => void act("Saved.", () => update({ includeGuests: v }))} />
          <Switch label="Sync cost center" value={s.syncCostCenter} onValueChange={(v) => void act("Saved.", () => update({ syncCostCenter: v }))} />
          <Switch label="Allow editing in Nidus" value={s.allowEditing} onValueChange={(v) => void act("Saved.", () => update({ allowEditing: v }))} />
          <Switch label="Hide unlicensed people" value={s.hideUnlicensed} onValueChange={(v) => void act("Saved.", () => update({ hideUnlicensed: v }))} />
          <SectionFooter>
            <Note>Sync runs every hour with app-only User.Read.All.</Note>
          </SectionFooter>
        </Section>
      </FormScreen>
    </>
  );
}
