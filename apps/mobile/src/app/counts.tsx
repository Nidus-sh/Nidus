import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { FieldNav } from "../components/field-nav";
import { BarcodeScanner } from "../scan/barcode-scanner";
import { loadCountDraft, saveCountDraft, type CountDraft } from "../lib/offline-counts";

export default function CountsScreen() {
  const sync = useMutation(api.counts.sync);
  const [draft, setDraft] = useState<CountDraft | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void loadCountDraft().then(setDraft);
  }, []);

  async function update(next: CountDraft) {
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
        Lines stay on this device until you sync. Unknown codes are stored and do not create assets.
      </Text>
      <TextInput
        value={draft.locationCode}
        placeholder="Location code"
        style={styles.input}
        autoCapitalize="characters"
        onChangeText={(locationCode) => void update({ ...draft, locationCode })}
      />
      <BarcodeScanner
        onCode={(scannedCode) => {
          void update({
            ...draft,
            lines: [
              ...draft.lines,
              {
                clientLineKey: `line-${Date.now().toString(36)}`,
                scannedCode,
                countedQuantity: 1,
              },
            ],
          });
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
              const countedQuantity = Number(value);
              void update({
                ...draft,
                lines: draft.lines.map((item) =>
                  item.clientLineKey === line.clientLineKey
                    ? { ...item, countedQuantity: Number.isFinite(countedQuantity) ? countedQuantity : 0 }
                    : item,
                ),
              });
            }}
          />
        </View>
      ))}
      {message ? <Text style={styles.meta}>{message}</Text> : null}
      <Pressable
        style={styles.button}
        onPress={() => {
          void sync({
            clientSessionKey: draft.clientSessionKey,
            ...(draft.locationCode.trim() ? { locationCode: draft.locationCode.trim() } : {}),
            lines: draft.lines,
          })
            .then((result) => {
              setMessage(`Synced ${result.applied} lines. ${result.unresolved} unresolved. ${result.skipped} already stored.`);
            })
            .catch((error: unknown) => setMessage(readConvexError(error, "Sync failed. The lines are still on this device.")));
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
  meta: { color: "#5c6f6b", fontSize: 14, padding: 20 },
  input: { backgroundColor: "#ffffff", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  card: { backgroundColor: "#ffffff", borderRadius: 12, gap: 8, padding: 14 },
  name: { fontWeight: "700" },
  button: { alignSelf: "flex-start", backgroundColor: "#143531", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12 },
  buttonText: { color: "#f4fbf8", fontWeight: "600" },
});
