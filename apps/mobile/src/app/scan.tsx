import { StyleSheet, Text, View } from "react-native";
import { ScannerScaffold } from "../scan/scanner-scaffold";

export default function ScanScreen() {
  return (
    <View style={styles.page}>
      <Text style={styles.title}>Scanner scaffold</Text>
      <Text style={styles.body}>
        expo-camera is mounted for a later count and lookup workflow. Nothing scanned
        here is written to Convex.
      </Text>
      <ScannerScaffold />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 12, padding: 20 },
  title: { color: "#14221f", fontSize: 22, fontWeight: "700" },
  body: { color: "#3d4f4c", fontSize: 16, lineHeight: 23 },
});
