import { CameraView, useCameraPermissions } from "expo-camera";
import { Pressable, StyleSheet, Text, View } from "react-native";

/** @deprecated Use BarcodeScanner. Kept so older imports still mount a camera. */
export function ScannerScaffold({ onCode }: { onCode?: (code: string) => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  if (!permission?.granted) {
    return (
      <Pressable onPress={() => void requestPermission()}>
        <Text>Allow camera</Text>
      </Pressable>
    );
  }
  return (
    <View>
      <CameraView
        style={styles.camera}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ["qr", "code128", "ean13"] }}
        onBarcodeScanned={({ data }) => onCode?.(data)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  camera: { borderRadius: 12, height: 240, overflow: "hidden" },
});
