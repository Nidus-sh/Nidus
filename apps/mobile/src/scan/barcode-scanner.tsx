import { INITIAL_SCAN_GATE, SCAN_BARCODE_TYPES, gateScan, type ScanGateState } from "@itam/shared";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useEffect, useRef, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";

/**
 * The one camera scanner in the app. Codes are normalized with the shared
 * `normalizeScanCode` before `onCode` runs. While a code stays in view it is
 * reported once; it is reported again after it leaves view for
 * SCAN_REPEAT_GAP_MS, or right away after "Scan again". A different code is
 * reported immediately.
 */
export function BarcodeScanner({ onCode }: { onCode: (code: string) => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [lastCode, setLastCode] = useState<string | null>(null);
  const [torch, setTorch] = useState(false);
  const [mountError, setMountError] = useState<string | null>(null);
  const [cameraKey, setCameraKey] = useState(0);
  const gate = useRef<ScanGateState>(INITIAL_SCAN_GATE);
  const onCodeRef = useRef(onCode);

  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  if (!permission) {
    return <Text style={styles.note}>Checking camera permission…</Text>;
  }

  if (!permission.granted) {
    if (!permission.canAskAgain) {
      return (
        <View style={styles.stack}>
          <Text style={styles.note}>
            Camera access is turned off for Nidus Field. Turn it on in Settings to scan, or type the code below.
          </Text>
          <Pressable style={styles.button} onPress={() => void Linking.openSettings()}>
            <Text style={styles.buttonText}>Open Settings</Text>
          </Pressable>
        </View>
      );
    }
    return (
      <View style={styles.stack}>
        <Text style={styles.note}>
          Camera permission is required to scan asset tags, stock, and location labels. You can also type the code
          below.
        </Text>
        <Pressable style={styles.button} onPress={() => void requestPermission()}>
          <Text style={styles.buttonText}>Allow camera</Text>
        </Pressable>
      </View>
    );
  }

  if (mountError) {
    return (
      <View style={styles.stack}>
        <Text style={styles.note}>The camera is not available: {mountError}. Type the code below instead.</Text>
        <Pressable
          style={styles.button}
          onPress={() => {
            setMountError(null);
            setCameraKey((key) => key + 1);
          }}
        >
          <Text style={styles.buttonText}>Try camera again</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.stack}>
      <CameraView
        key={cameraKey}
        style={styles.camera}
        facing="back"
        enableTorch={torch}
        barcodeScannerSettings={{ barcodeTypes: [...SCAN_BARCODE_TYPES] }}
        onMountError={(event) => setMountError(event.message || "unknown error")}
        onBarcodeScanned={({ data }) => {
          const result = gateScan(gate.current, data, Date.now());
          gate.current = result.state;
          if (result.accept) {
            setLastCode(result.code);
            onCodeRef.current(result.code);
          }
        }}
      />
      <View style={styles.row}>
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: torch }}
          style={[styles.button, torch ? styles.buttonOn : null]}
          onPress={() => setTorch((on) => !on)}
        >
          <Text style={styles.buttonText}>{torch ? "Torch off" : "Torch on"}</Text>
        </Pressable>
        {lastCode ? (
          <Pressable
            style={styles.secondary}
            onPress={() => {
              gate.current = INITIAL_SCAN_GATE;
              setLastCode(null);
            }}
          >
            <Text style={styles.secondaryText}>Scan again</Text>
          </Pressable>
        ) : null}
      </View>
      <Text style={styles.note}>
        {lastCode
          ? `Last scan ${lastCode}. Move away and back, or tap Scan again, to read the same code again.`
          : "Point at a barcode or QR code."}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  camera: { borderRadius: 12, height: 240, overflow: "hidden" },
  note: { color: "#3d4f4c", fontSize: 15, lineHeight: 22 },
  button: {
    alignSelf: "flex-start",
    backgroundColor: "#143531",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  buttonOn: { backgroundColor: "#0f6e66" },
  buttonText: { color: "#f4fbf8", fontSize: 15, fontWeight: "600" },
  secondary: {
    alignSelf: "flex-start",
    borderColor: "#143531",
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  secondaryText: { color: "#143531", fontSize: 15, fontWeight: "600" },
});
