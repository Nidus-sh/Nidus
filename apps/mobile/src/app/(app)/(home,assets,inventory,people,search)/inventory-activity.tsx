import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { DISCREPANCY_SOURCE_LABELS } from "@itam/shared";
import { Picker } from "@expo/ui";
import { useState } from "react";
import { Alert } from "react-native";
import { FormScreen, NavRow, Section } from "~/components/ui";
import { useLive, useMutation, useRun } from "~/lib/data";
import { formatDate, formatDateTime, whole } from "~/lib/format";
import { routes } from "~/lib/routes";
import { useSession } from "~/lib/session";
import { useTheme } from "~/lib/theme";
import { ScreenOptions, useIsSelected, useListRouter } from "~/lib/wide";

export { RouteError as ErrorBoundary } from "~/components/ui";

/** Open discrepancies, count history, and recent transfers and adjustments. */
export default function InventoryActivityScreen() {
  const router = useListRouter();
  const isSelected = useIsSelected();
  const theme = useTheme();
  const { can } = useSession();
  const { run } = useRun();
  const [tab, setTab] = useState<"discrepancies" | "counts" | "moves">("discrepancies");
  const [status, setStatus] = useState<"open" | "adjusted" | "dismissed">("open");
  const discrepancies = useLive(api.discrepancies.list, tab === "discrepancies" ? { status } : "skip");
  const sessions = useLive(api.counts.list, tab === "counts" ? {} : "skip");
  const operations = useLive(api.operations.list, tab === "moves" ? {} : "skip");
  const resolve = useMutation(api.discrepancies.resolve);
  const canResolve = can("inventory.write") || can("assets.write");
  const current = tab === "discrepancies" ? discrepancies : tab === "counts" ? sessions : operations;

  const describe = (json: string) => {
    try {
      const value: unknown = JSON.parse(json);
      if (value && typeof value === "object") {
        return Object.entries(value as Record<string, unknown>)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, v]) => `${key} ${String(v)}`)
          .join(", ");
      }
      return String(value);
    } catch {
      return json;
    }
  };

  return (
    <>
      <ScreenOptions options={{ title: "Counts and discrepancies", headerLargeTitle: false }} />
      <FormScreen>
        <Section>
          <Picker selectedValue={tab} onValueChange={(value) => setTab(value as typeof tab)}>
            <Picker.Item label="Discrepancies" value="discrepancies" />
            <Picker.Item label="Counts" value="counts" />
            <Picker.Item label="Moves" value="moves" />
          </Picker>
          {tab === "discrepancies" ? (
            <Picker selectedValue={status} onValueChange={(value) => setStatus(value as typeof status)}>
              <Picker.Item label="Open" value="open" />
              <Picker.Item label="Adjusted" value="adjusted" />
              <Picker.Item label="Dismissed" value="dismissed" />
            </Picker>
          ) : null}
        </Section>

        {current.status === "loading" ? (
          <Section>
            <NavRow title="Loading…" />
          </Section>
        ) : current.status === "error" ? (
          <Section>
            <NavRow icon="warning" iconColor={theme.danger} title={current.error} />
          </Section>
        ) : null}

        {tab === "discrepancies" && discrepancies.data ? (
          <Section>
            {discrepancies.data.discrepancies.length === 0 ? <NavRow title="Nothing here" /> : null}
            {discrepancies.data.discrepancies.map((row) => (
              <NavRow
                key={row.id}
                title={DISCREPANCY_SOURCE_LABELS[row.source]}
                subtitle={`Expected ${describe(row.expectedJson)} · found ${describe(row.actualJson)}\nBy ${row.actorName}${row.note ? ` · ${row.note}` : ""}`}
                value={formatDate(row.createdAt)}
                onPress={() =>
                  Alert.alert(DISCREPANCY_SOURCE_LABELS[row.source], `Expected ${describe(row.expectedJson)} · found ${describe(row.actualJson)}`, [
                    ...(row.assetId ? [{ text: "Open asset", onPress: () => router.push(routes.asset(row.assetId!)) }] : []),
                    ...(row.stockItemId ? [{ text: "Open stock item", onPress: () => router.push(routes.stock(row.stockItemId!)) }] : []),
                    ...(row.status === "open" && canResolve
                      ? [
                          { text: "Adjust to found", onPress: () => void run(() => resolve({ discrepancyId: row.id as Id<"discrepancies">, decision: "adjust" })) },
                          { text: "Dismiss", style: "destructive" as const, onPress: () => void run(() => resolve({ discrepancyId: row.id as Id<"discrepancies">, decision: "dismiss" })) },
                        ]
                      : []),
                    { text: "Close", style: "cancel" as const },
                  ])
                }
              />
            ))}
          </Section>
        ) : null}

        {tab === "counts" && sessions.data ? (
          <Section>
            {sessions.data.sessions.length === 0 ? <NavRow title="No synced counts yet" /> : null}
            {sessions.data.sessions.map((session) => (
              <NavRow key={session.id} title={session.startedByName} subtitle={session.note ?? undefined} value={formatDateTime(session.syncedAt ?? session.openedAt)} />
            ))}
          </Section>
        ) : null}

        {tab === "moves" && operations.data ? (
          <>
            <Section title="Stock transfers">
              {operations.data.stockTransfers.length === 0 ? <NavRow title="None" /> : null}
              {operations.data.stockTransfers.map((row) => (
                <NavRow
                  key={row.id}
                  title={row.sku ?? "Item"}
                  subtitle={[row.fromPath, row.toPath].filter(Boolean).join(" → ") + (row.actorName ? ` · ${row.actorName}` : "")}
                  value={whole(row.quantity)}
                />
              ))}
            </Section>
            <Section title="Adjustments">
              {operations.data.adjustments.length === 0 ? <NavRow title="None" /> : null}
              {operations.data.adjustments.map((row) => (
                <NavRow
                  key={row.id}
                  title={row.sku ?? "Item"}
                  subtitle={[row.fromPath, row.toPath].filter(Boolean).join(" → ") + (row.actorName ? ` · ${row.actorName}` : "")}
                  value={whole(row.quantity)}
                />
              ))}
            </Section>
            <Section title="Asset moves">
              {operations.data.assetTransfers.length === 0 ? <NavRow title="None" /> : null}
              {operations.data.assetTransfers.map((row) => (
                <NavRow
                  key={row.id}
                  icon={row.discrepancy ? "warning" : "assets"}
                  iconColor={row.discrepancy ? theme.warning : undefined}
                  title={row.assetTag ?? "Asset"}
                  subtitle={`${row.fromPath ?? "—"} → ${row.toPath ?? "—"}`}
                  onPress={() => router.push(routes.asset(row.assetId))} selected={isSelected(routes.asset(row.assetId))}
                />
              ))}
            </Section>
          </>
        ) : null}
      </FormScreen>
    </>
  );
}
