import { api } from "@itam/convex/api";
import {
  applyScanToDraft,
  createOfflineCountDraft,
  normalizeScanCode,
  readConvexError,
  removeCountLine,
  setLineQuantity,
  type OfflineCountDraft,
} from "@itam/shared";
import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { FieldNav } from "../components/field-nav";
import { loadCountDraft, saveCountDraft } from "../lib/offline-counts";
import { BarcodeScanner } from "../scan/barcode-scanner";

export default function CountsScreen() {
  const sync = useMutation(api.counts.sync);
  const [draft, setDraft] = useState<OfflineCountDraft | null>(null);
  const [typed, setTyped] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void loadCountDraft().then(setDraft);
  }, []);

  async function update(next: OfflineCountDraft) {
    setDraft(next);
    await saveCountDraft(next);
  }

  if (!draft) {
    return <Text style={styles.meta}>Loading the offline count…</Text>;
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
      {draft.lines.map((line) => (
        <View key={line.clientLineKey} style={styles.card}>
          <Text style={styles.name}>{line.scannedCode}</Text>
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
        </View>
      ))}
      {message ? <Text style={styles.meta}>{message}</Text> : null}
      <Pressable
        style={styles.button}
        onPress={() => {
          if (draft.lines.length === 0) {
            setMessage("Add a count line before syncing.");
            return;
          }
          void sync({
            clientSessionKey: draft.clientSessionKey,
            ...(draft.locationCode.trim() ? { locationCode: draft.locationCode.trim() } : {}),
            lines: draft.lines,
          })
            .then(async (result) => {
              const next = createOfflineCountDraft();
              await saveCountDraft(next);
              setDraft(next);
              setMessage(
                result.replayed
                  ? "Those lines were already synced. On-hand was not changed."
                  : `Synced ${result.applied} lines. ${result.discrepancies} discrepancies. ${result.unresolved} unresolved. On-hand was not changed.`,
              );
            })
            .catch((error: unknown) =>
              setMessage(readConvexError(error, "Sync failed. The lines are still on this device.")),
            );
        }}
      >
        <Text style={styles.buttonText}>Sync count</Text>
      </Pressable>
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
  link: { color: "#0f6e66" },
});
