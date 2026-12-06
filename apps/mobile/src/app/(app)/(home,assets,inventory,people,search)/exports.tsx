import { api } from "@itam/convex/api";
import { ASSET_STATUS_LABELS, ASSET_STATUSES, type AssetStatus } from "@itam/shared";
import { Picker, Switch } from "@expo/ui";
import { Stack } from "expo-router";
import { useState } from "react";
import { Linking } from "react-native";
import { ActionRow, FormScreen, NavRow, Note, Section, SectionFooter } from "~/components/ui";
import { useLive, useMutation, useRun } from "~/lib/data";
import { formatDate, whole } from "~/lib/format";
import { useSession } from "~/lib/session";
import { useTheme } from "~/lib/theme";

export { RouteError as ErrorBoundary } from "~/components/ui";

const KINDS = [
  ["assets", "Assets", ["assets.read"]],
  ["stock", "Stock", ["inventory.read"]],
  ["tickets", "Tickets", ["support.read"]],
  ["locations", "Locations", ["assets.read", "inventory.read"]],
  ["categories", "Categories", ["assets.read", "inventory.read"]],
] as const;

/** Background CSV exports, kept for 7 days. The list updates live as jobs finish. */
export default function ExportsScreen() {
  const theme = useTheme();
  const { can } = useSession();
  const { busy, run } = useRun();
  const kinds = KINDS.filter(([, , perms]) => perms.some((perm) => can(perm)));
  const [kind, setKind] = useState<string>(kinds[0]?.[0] ?? "assets");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [status, setStatus] = useState<AssetStatus | "">("");
  const jobs = useLive(api.dataExports.listMine, {});
  const start = useMutation(api.dataExports.start);
  return (
    <>
      <Stack.Screen options={{ title: "Exports" }} />
      <FormScreen>
        <Section>
          <Picker selectedValue={kind} onValueChange={(value) => setKind(String(value))}>
            {kinds.map(([value, label]) => (
              <Picker.Item key={value} label={label} value={value} />
            ))}
          </Picker>
          {kind !== "tickets" ? <Switch label="Include archived" value={includeArchived} onValueChange={setIncludeArchived} /> : null}
          {kind === "assets" ? (
            <Picker selectedValue={status} onValueChange={(value) => setStatus(value as AssetStatus | "")}>
              <Picker.Item label="Status: any" value="" />
              {ASSET_STATUSES.map((value) => (
                <Picker.Item key={value} label={`Status: ${ASSET_STATUS_LABELS[value]}`} value={value} />
              ))}
            </Picker>
          ) : null}
          <ActionRow
            icon="download"
            label="Start export"
            disabled={busy}
            onPress={() =>
              void run(() =>
                start({ kind: kind as never, includeArchived: kind === "tickets" ? undefined : includeArchived, assetStatus: kind === "assets" && status ? status : undefined }),
              )
            }
          />
          <SectionFooter>
            <Note>Exports build in the background. Files are kept for 7 days.</Note>
          </SectionFooter>
        </Section>
        <Section title="Your exports">
          {(jobs.data?.jobs ?? []).length === 0 ? <NavRow title="No exports yet" /> : null}
          {(jobs.data?.jobs ?? []).map((job) => (
            <NavRow
              key={job.id}
              icon={job.status === "ready" ? "download" : job.status === "failed" ? "warning" : "clock"}
              iconColor={job.status === "failed" ? theme.danger : undefined}
              title={job.fileName}
              subtitle={
                job.status === "ready"
                  ? `${whole(job.rowCount ?? 0)} rows${job.truncated ? " (truncated)" : ""} · expires ${formatDate(job.expiresAt)}`
                  : job.status === "failed"
                    ? (job.error ?? "Failed")
                    : `${job.status.charAt(0).toUpperCase()}${job.status.slice(1)}…`
              }
              onPress={job.downloadUrl ? () => void Linking.openURL(job.downloadUrl!) : undefined}
            />
          ))}
        </Section>
      </FormScreen>
    </>
  );
}
