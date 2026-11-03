import { scanValueForField, type ScanFieldKind } from "@itam/shared";
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { BarcodeScanner } from "../scan/barcode-scanner";

/**
 * A text field with a Scan button. Scanning uses the shared camera scanner
 * and fills the field (a `SKU:` or `LOC:` label is unwrapped for its own
 * field and refused for the others). Typing still works without a camera.
 */
export function ScanField({
  value,
  onChangeText,
  placeholder,
  kind,
}: {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  kind: ScanFieldKind;
}) {
  const [scanning, setScanning] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <View style={styles.stack}>
      <View style={styles.row}>
        <TextInput
          value={value}
          placeholder={placeholder}
          accessibilityLabel={placeholder}
          style={[styles.input, styles.grow]}
          autoCapitalize="characters"
          onChangeText={(next) => {
            setNote(null);
            onChangeText(next);
          }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={scanning ? `Close scanner for ${placeholder}` : `Scan ${placeholder}`}
          style={styles.scanButton}
          onPress={() => {
            setNote(null);
            setScanning((open) => !open);
          }}
        >
          <Text style={styles.scanText}>{scanning ? "Close" : "Scan"}</Text>
        </Pressable>
      </View>
      {scanning ? (
        <BarcodeScanner
          onCode={(code) => {
            const result = scanValueForField(code, kind);
            if (!result.ok) {
              setNote(result.reason);
              return;
            }
            onChangeText(result.value);
            setNote(`Scanned ${result.value}.`);
            setScanning(false);
          }}
        />
      ) : null}
      {note ? <Text style={styles.note}>{note}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 6 },
  row: { alignItems: "center", flexDirection: "row", gap: 8 },
  grow: { flex: 1 },
  input: { backgroundColor: "#f3f7f5", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  scanButton: { borderColor: "#143531", borderRadius: 10, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10 },
  scanText: { color: "#143531", fontWeight: "600" },
  note: { color: "#5c6f6b", fontSize: 14 },
});
