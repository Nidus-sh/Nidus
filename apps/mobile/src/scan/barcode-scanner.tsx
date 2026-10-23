import { CameraView, useCameraPermissions } from "expo-camera";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

export function BarcodeScanner({ onCode }: { onCode: (code: string) => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [lastCode, setLastCode] = useState<string | null>(null);

  if (!permission) {
    return <Text style={styles.note}>Checking camera permission…</Text>;
  }

  if (!permission.granted) {
    return (
      <View style={styles.stack}>
        <Text style={styles.note}>Camera permission is required to scan asset tags, stock, and location labels.</Text>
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
        onBarcodeScanned={({ data }) => {
          if (data && data !== lastCode) {
            setLastCode(data);
            onCode(data);
          }
        }}
      />
      <Text style={styles.note}>{lastCode ? `Last scan ${lastCode}` : "Point at a barcode or QR code."}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  camera: { borderRadius: 12, height: 240, overflow: "hidden" },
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
