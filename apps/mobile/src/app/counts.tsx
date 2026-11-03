import { api } from "@itam/convex/api";
import {
  COUNT_SYNC_BATCH_SIZE,
  applyScanToDraft,
  createOfflineCountDraft,
  normalizeScanCode,
  planCountSyncBatches,
  readConvexError,
  removeCountLine,
  runCountSyncBatches,
  setLineQuantity,
  type OfflineCountDraft,
} from "@itam/shared";
import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { FieldNav } from "../components/field-nav";
import type { Id } from "@itam/convex/dataModel";
import { CountLinePhotos } from "../components/count-line-photos";
import { loadCountDraft, loadLastSyncedSession, saveCountDraft, saveLastSyncedSession } from "../lib/offline-counts";
import { BarcodeScanner } from "../scan/barcode-scanner";

export default function CountsScreen() {
  const sync = useMutation(api.counts.sync);
  const [draft, setDraft] = useState<OfflineCountDraft | null>(null);
  const [typed, setTyped] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [lastSessionId, setLastSessionId] = useState<string | null>(null);

  useEffect(() => {
    void loadCountDraft().then(setDraft);
    void loadLastSyncedSession().then(setLastSessionId);
  }, []);

  async function update(next: OfflineCountDraft) {
    setDraft(next);
    await saveCountDraft(next);
  }

  if (!draft) {
    return <Text style={styles.meta}>Loading the offline count…</Text>;
  }

  const synced = new Set(draft.syncedLineKeys);
  const pendingBatches = planCountSyncBatches(draft).length;

  async function syncAll(current: OfflineCountDraft) {
    setSyncing(true);
    setMessage(`Syncing in batches of ${COUNT_SYNC_BATCH_SIZE}…`);
    const locationCode = current.locationCode.trim();
    try {
      const outcome = await runCountSyncBatches(
        current,
        (batch) =>
          sync({
            clientSessionKey: current.clientSessionKey,
            ...(locationCode ? { locationCode } : {}),
            lines: batch.lines,
          }),
        // Progress is saved after every accepted batch, so a dropped
        // connection or a closed app resumes from the next batch.
        update,
      );
      if (outcome.status === "partial") {
        setMessage(
          `${readConvexError(outcome.error, "Sync stopped.")} ${outcome.draft.syncedLineKeys.length} of ${outcome.draft.lines.length} lines are synced and locked. The rest are still on this device; tap Sync count again to send them.`,
        );
        return;
      }
      const next = createOfflineCountDraft();
      await update(next);
      const { totals } = outcome;
      if (totals.sessionId) {
        await saveLastSyncedSession(totals.sessionId);
        setLastSessionId(totals.sessionId);
      }
      setMessage(
        totals.applied === 0
          ? "Those lines were already synced. On-hand was not changed."
          : `Synced ${totals.applied} lines in ${totals.batchesSent} batch${totals.batchesSent === 1 ? "" : "es"}. ${totals.discrepancies} discrepancies. ${totals.unresolved} unresolved. On-hand was not changed.`,
      );
    } finally {
      setSyncing(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={styles.title}>Physical count</Text>
      <Text style={styles.body}>
        Lines stay on this device until you sync. A typed code works without the camera. Unknown codes are stored
        and do not create assets. Sync does not change on-hand.
      </Text>
      <TextInput
        value={draft.locationCode}
        placeholder="Location code"
        style={styles.input}
        autoCapitalize="characters"
        editable={draft.syncedLineKeys.length === 0}
        onChangeText={(locationCode) => void update({ ...draft, locationCode })}
      />
      <TextInput
        value={typed}
        placeholder="Type a tag, SKU:, or LOC: code"
        style={styles.input}
        autoCapitalize="characters"
        onChangeText={setTyped}
        onSubmitEditing={() => {
          void update(applyScanToDraft(draft, normalizeScanCode(typed)));
          setTyped("");
        }}
      />
      <Pressable
        style={styles.button}
        onPress={() => {
          void update(applyScanToDraft(draft, normalizeScanCode(typed)));
          setTyped("");
        }}
      >
        <Text style={styles.buttonText}>Add code</Text>
      </Pressable>
      <BarcodeScanner
        onCode={(scannedCode) => {
          void update(applyScanToDraft(draft, scannedCode));
        }}
      />
      {draft.lines.length > 0 ? (
        <Text style={styles.meta}>
          {draft.lines.length} line{draft.lines.length === 1 ? "" : "s"}
          {draft.syncedLineKeys.length > 0
            ? `, ${draft.syncedLineKeys.length} already synced. ${pendingBatches} batch${pendingBatches === 1 ? "" : "es"} left.`
            : "."}
        </Text>
      ) : null}
      {draft.lines.map((line) => {
        const locked = synced.has(line.clientLineKey);
        return (
          <View key={line.clientLineKey} style={styles.card}>
            <Text style={styles.name}>{line.scannedCode}</Text>
            {locked ? (
              <Text style={styles.meta}>Counted {line.countedQuantity} · synced</Text>
            ) : (
              <>
                <TextInput
                  value={String(line.countedQuantity)}
                  keyboardType="number-pad"
                  style={styles.input}
                  onChangeText={(value) => {
                    void update(setLineQuantity(draft, line.clientLineKey, Number(value)));
                  }}
                />
                <Pressable onPress={() => void update(removeCountLine(draft, line.clientLineKey))}>
                  <Text style={styles.link}>Remove</Text>
                </Pressable>
              </>
            )}
          </View>
        );
      })}
      {message ? <Text style={styles.meta}>{message}</Text> : null}
      <Pressable
        style={[styles.button, syncing ? styles.disabled : null]}
        disabled={syncing}
        onPress={() => {
          if (draft.lines.length === 0) {
            setMessage("Add a count line before syncing.");
            return;
          }
          void syncAll(draft);
        }}
      >
        <Text style={styles.buttonText}>
          {syncing ? "Syncing…" : draft.syncedLineKeys.length > 0 ? "Resume sync" : "Sync count"}
        </Text>
      </Pressable>
      {lastSessionId ? <CountLinePhotos sessionId={lastSessionId as Id<"countSessions">} /> : null}
      <FieldNav />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { gap: 12, padding: 20 },
  title: { color: "#14221f", fontSize: 22, fontWeight: "700" },
  body: { color: "#3d4f4c", fontSize: 16, lineHeight: 23 },
  meta: { color: "#5c6f6b", fontSize: 14 },
  input: { backgroundColor: "#ffffff", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  card: { backgroundColor: "#ffffff", borderRadius: 12, gap: 8, padding: 14 },
  name: { fontWeight: "700" },
  button: {
    alignSelf: "flex-start",
    backgroundColor: "#143531",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  buttonText: { color: "#f4fbf8", fontWeight: "600" },
  disabled: { opacity: 0.5 },
  link: { color: "#0f6e66" },
});
