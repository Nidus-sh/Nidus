import { api } from "@itam/convex/api";
import { useQuery } from "convex/react";
import { Link } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { FieldNav } from "../components/field-nav";
import { BarcodeScanner } from "../scan/barcode-scanner";

export default function ScanScreen() {
  const [code, setCode] = useState("");
  const result = useQuery(api.scan.identify, code.trim() ? { code } : "skip");

  return (
    <View style={styles.page}>
      <Text style={styles.title}>Scan</Text>
      <Text style={styles.body}>
        Looks up an asset tag, serial, SKU, or LOC: code in your company. A scan never creates a record.
      </Text>
      <BarcodeScanner onCode={setCode} />
      <TextInput
        value={code}
        placeholder="Or type a tag, serial, or SKU"
        style={styles.input}
        autoCapitalize="characters"
        onChangeText={setCode}
      />
      {(result?.matches ?? []).map((match) => {
        if (match.kind === "asset") {
          return (
            <Link key={match.assetId} href={`/asset/${match.assetId}`} style={styles.card}>
              <Text style={styles.name}>{match.assetTag}</Text>
              <Text>{match.name}</Text>
            </Link>
          );
        }
        if (match.kind === "stock") {
          return (
            <View key={match.stockItemId} style={styles.card}>
              <Text style={styles.name}>{match.sku}</Text>
              <Text>{match.name}</Text>
            </View>
          );
        }
        return (
          <View key={match.locationId} style={styles.card}>
            <Text style={styles.name}>LOC:{match.code}</Text>
            <Text>{match.name}</Text>
          </View>
        );
      })}
      {result && result.matches.length === 0 ? (
        <Text style={styles.body}>No match in this company. Nothing was created.</Text>
      ) : null}
      <FieldNav />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 12, padding: 20 },
  title: { color: "#14221f", fontSize: 22, fontWeight: "700" },
  body: { color: "#3d4f4c", fontSize: 16, lineHeight: 23 },
  input: { backgroundColor: "#ffffff", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  card: { backgroundColor: "#ffffff", borderRadius: 12, padding: 14 },
  name: { color: "#14221f", fontSize: 16, fontWeight: "700" },
});
