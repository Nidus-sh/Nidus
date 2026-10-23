import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { FieldNav } from "../components/field-nav";

export default function MoveScreen() {
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={styles.title}>Transfer and receipt</Text>
      <Text style={styles.body}>Confirm a stock receipt, a stock transfer, or an asset location. This does not retire anything.</Text>
      <StockMove />
      <AssetMove />
      <FieldNav />
    </ScrollView>
  );
}

function StockMove() {
  const move = useMutation(api.stock.move);
  const confirm = useMutation(api.stock.confirmTransfer);
  const stock = useQuery(api.stock.list, {});
  const locations = useQuery(api.locations.list, {});
  const [sku, setSku] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [expectedQuantity, setExpectedQuantity] = useState("1");
  const [fromCode, setFromCode] = useState("");
  const [toCode, setToCode] = useState("");
  const [kind, setKind] = useState<"receipt" | "transfer">("receipt");
  const [message, setMessage] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(newKey);

  return (
    <View style={styles.card}>
      <Text style={styles.heading}>{kind === "receipt" ? "Stock receipt" : "Stock transfer"}</Text>
      <Pressable onPress={() => setKind(kind === "receipt" ? "transfer" : "receipt")}>
        <Text style={styles.link}>Switch to {kind === "receipt" ? "transfer" : "receipt"}</Text>
      </Pressable>
      <TextInput value={sku} placeholder="SKU" style={styles.input} autoCapitalize="characters" onChangeText={setSku} />
      {kind === "transfer" ? (
        <TextInput
          value={expectedQuantity}
          placeholder="Expected quantity"
          style={styles.input}
          keyboardType="number-pad"
          onChangeText={setExpectedQuantity}
        />
      ) : null}
      <TextInput
        value={quantity}
        placeholder={kind === "transfer" ? "Confirmed quantity" : "Quantity"}
        style={styles.input}
        keyboardType="number-pad"
        onChangeText={setQuantity}
      />
      {kind === "transfer" ? (
        <TextInput value={fromCode} placeholder="From location code" style={styles.input} autoCapitalize="characters" onChangeText={setFromCode} />
      ) : null}
      <TextInput value={toCode} placeholder="To location code" style={styles.input} autoCapitalize="characters" onChangeText={setToCode} />
      {message ? <Text style={styles.meta}>{message}</Text> : null}
      <Pressable
        style={styles.button}
        onPress={() => {
          const item = stock?.items.find((row) => row.sku === sku.trim().toUpperCase());
          const to = locations?.locations.find((row) => row.code === toCode.trim().toUpperCase());
          const from = locations?.locations.find((row) => row.code === fromCode.trim().toUpperCase());
          if (!item || !to || (kind === "transfer" && !from)) {
            setMessage("SKU and location codes must already exist in this company.");
            return;
          }
          if (kind === "receipt") {
            void move({
              stockItemId: item.id,
              movementType: "receipt",
              quantity: Number(quantity),
              toLocationId: to.id,
              idempotencyKey,
            })
              .then(() => {
                setIdempotencyKey(newKey());
                setMessage("Receipt confirmed.");
              })
              .catch((error: unknown) => setMessage(readConvexError(error, "Movement failed.")));
            return;
          }
          void confirm({
            stockItemId: item.id,
            fromLocationId: from!.id,
            toLocationId: to.id,
            expectedQuantity: Number(expectedQuantity),
            actualQuantity: Number(quantity),
            idempotencyKey,
          })
            .then((result) => {
              setIdempotencyKey(newKey());
              setMessage(
                result.applied
                  ? result.discrepancyId
                    ? "Transfer confirmed. The quantity difference was saved for review."
                    : "Transfer confirmed."
                  : "On-hand was not changed. The shortfall was saved for review.",
              );
            })
            .catch((error: unknown) => setMessage(readConvexError(error, "Transfer failed. Nothing was dropped from this screen.")));
        }}
      >
        <Text style={styles.buttonText}>Confirm</Text>
      </Pressable>
    </View>
  );
}

function AssetMove() {
  const transfer = useMutation(api.assets.transferLocation);
  const assets = useQuery(api.assets.list, {});
  const locations = useQuery(api.locations.list, {});
  const [tag, setTag] = useState("");
  const [foundCode, setFoundCode] = useState("");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(newKey);
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Move a tagged asset</Text>
      <Text style={styles.meta}>An assigned asset stays assigned. Only the location changes.</Text>
      <TextInput value={tag} placeholder="Asset tag" style={styles.input} autoCapitalize="characters" onChangeText={setTag} />
      <TextInput value={foundCode} placeholder="Found at location code" style={styles.input} autoCapitalize="characters" onChangeText={setFoundCode} />
      <TextInput value={code} placeholder="Move to location code" style={styles.input} autoCapitalize="characters" onChangeText={setCode} />
      {message ? <Text style={styles.meta}>{message}</Text> : null}
      <Pressable
        style={styles.button}
        onPress={() => {
          const wanted = tag.trim().toUpperCase().replace(/\s+/g, "-");
          const asset = assets?.assets.find((row) => row.assetTag === wanted);
          const location = locations?.locations.find((row) => row.code === code.trim().toUpperCase());
          const found = locations?.locations.find((row) => row.code === foundCode.trim().toUpperCase());
          if (!asset || !location) {
            setMessage("Tag and location must already exist.");
            return;
          }
          void transfer({
            assetId: asset.id,
            toLocationId: location.id,
            ...(asset.locationId ? { expectedFromLocationId: asset.locationId } : {}),
            ...(found && found.id !== asset.locationId ? { actualFromLocationId: found.id } : {}),
            idempotencyKey,
          })
            .then((result) => {
              setIdempotencyKey(newKey());
              setMessage(
                result.discrepancyId
                  ? "Location confirmed. Where it was found was saved for review."
                  : "Asset location confirmed.",
              );
            })
            .catch((error: unknown) => setMessage(readConvexError(error, "Transfer failed.")));
        }}
      >
        <Text style={styles.buttonText}>Confirm location</Text>
      </Pressable>
    </View>
  );
}

function newKey() {
  return `mobile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

const styles = StyleSheet.create({
  page: { gap: 12, padding: 20 },
  card: { backgroundColor: "#ffffff", borderRadius: 12, gap: 8, padding: 14 },
  title: { color: "#14221f", fontSize: 22, fontWeight: "700" },
  heading: { fontSize: 16, fontWeight: "700" },
  body: { color: "#3d4f4c", fontSize: 16, lineHeight: 23 },
  meta: { color: "#5c6f6b", fontSize: 14 },
  input: { backgroundColor: "#f3f7f5", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  button: { alignSelf: "flex-start", backgroundColor: "#143531", borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12 },
  buttonText: { color: "#f4fbf8", fontWeight: "600" },
  link: { color: "#0f6e66" },
});
