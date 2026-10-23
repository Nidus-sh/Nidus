import { CameraView, useCameraPermissions } from "expo-camera";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

/**
 * Milestone 1 only mounts the native camera. A scanned value is shown and
 * then discarded. It does not look up, create, or move an asset.
 */
export function ScannerScaffold() {
  const [permission, requestPermission] = useCameraPermissions();
  const [lastCode, setLastCode] = useState<string | null>(null);

  if (!permission) {
    return <Text style={styles.note}>Checking camera permission…</Text>;
  }

  if (!permission.granted) {
    return (
      <View style={styles.stack}>
        <Text style={styles.note}>
          Camera permission is required before a later milestone can scan asset tags.
        </Text>
        <Pressable style={styles.button} onPress={() => void requestPermission()}>
          <Text style={styles.buttonText}>Allow camera</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.stack}>
      <CameraView
        style={styles.camera}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ["qr", "code128", "ean13"] }}
        onBarcodeScanned={({ data }) => setLastCode(data)}
      />
      <Text style={styles.note}>
        {lastCode
          ? `Saw ${lastCode}. Lookup is not connected in this milestone.`
          : "Point at a barcode. This preview does not search ITAM."}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  camera: { height: 240, borderRadius: 12, overflow: "hidden" },
  note: { color: "#3d4f4c", fontSize: 15, lineHeight: 22 },
  button: {
    alignSelf: "flex-start",
    backgroundColor: "#143531",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  buttonText: { color: "#f4fbf8", fontSize: 15, fontWeight: "600" },
});
