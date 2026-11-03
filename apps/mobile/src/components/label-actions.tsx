import { api } from "@itam/convex/api";
import {
  DEFAULT_LABEL_SIZE_ID,
  LABEL_SIZE_IDS,
  LABEL_SIZES,
  type LabelContent,
  type LabelSizeId,
} from "@itam/shared";
import { useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { loadLabelSize, printLabels, saveLabelSize, shareLabelsPdf } from "../lib/labels";

/**
 * Print label / Share PDF for one or more labels. The chosen Dymo size is
 * remembered on this device.
 */
export function LabelActions({ labels }: { labels: LabelContent[] }) {
  const access = useQuery(api.authz.getMyAccess, {});
  const [sizeId, setSizeId] = useState<LabelSizeId>(DEFAULT_LABEL_SIZE_ID);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const brand = access?.company?.brandName || access?.company?.name || undefined;

  useEffect(() => {
    void loadLabelSize().then(setSizeId);
  }, []);

  async function run(kind: "print" | "share") {
    setBusy(true);
    setMessage(null);
    try {
      const request = { labels, sizeId, brand };
      if (kind === "print") {
        await printLabels(request);
      } else {
        await shareLabelsPdf(request);
      }
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      // Closing the print or share sheet is not an error.
      if (!/cancel/i.test(text)) {
        setMessage(text || "Could not print the label.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.stack}>
      <Text style={styles.meta}>Label size</Text>
      <View style={styles.row}>
        {LABEL_SIZE_IDS.map((id) => (
          <Pressable
            key={id}
            accessibilityRole="radio"
            accessibilityState={{ selected: id === sizeId }}
            accessibilityLabel={`${LABEL_SIZES[id].name}, ${LABEL_SIZES[id].nominal}`}
            style={[styles.chip, id === sizeId ? styles.chipOn : null]}
            onPress={() => {
              setSizeId(id);
              void saveLabelSize(id);
            }}
          >
            <Text style={[styles.chipText, id === sizeId ? styles.chipTextOn : null]}>{id}</Text>
            <Text style={[styles.chipSub, id === sizeId ? styles.chipTextOn : null]}>{LABEL_SIZES[id].nominal}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.row}>
        <Pressable style={[styles.button, busy ? styles.disabled : null]} disabled={busy} onPress={() => void run("print")}>
          <Text style={styles.buttonText}>Print label</Text>
        </Pressable>
        <Pressable style={[styles.secondary, busy ? styles.disabled : null]} disabled={busy} onPress={() => void run("share")}>
          <Text style={styles.secondaryText}>Share PDF</Text>
        </Pressable>
      </View>
      {message ? <Text style={styles.error}>{message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 8 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  meta: { color: "#5c6f6b", fontSize: 14 },
  chip: {
    borderColor: "#c9d6d3",
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  chipOn: { backgroundColor: "#0f6e66", borderColor: "#0f6e66" },
  chipText: { color: "#14221f", fontSize: 14, fontWeight: "700" },
  chipSub: { color: "#5c6f6b", fontSize: 12 },
  chipTextOn: { color: "#f4fbf8" },
  button: {
    alignSelf: "flex-start",
    backgroundColor: "#143531",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  buttonText: { color: "#f4fbf8", fontWeight: "600" },
  secondary: {
    alignSelf: "flex-start",
    borderColor: "#143531",
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  secondaryText: { color: "#143531", fontWeight: "600" },
  disabled: { opacity: 0.5 },
  error: { color: "#9b2c2c", fontSize: 14 },
});
