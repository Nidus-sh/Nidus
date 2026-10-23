import { Link } from "expo-router";
import { StyleSheet, Text, View } from "react-native";

const links = [
  ["/", "Sign in"],
  ["/home", "Home"],
  ["/scan", "Scan"],
  ["/counts", "Counts"],
  ["/move", "Move"],
  ["/inbox", "Inbox"],
] as const;

export function FieldNav() {
  return (
    <View style={styles.row}>
      {links.map(([href, label]) => (
        <Link key={href} href={href} style={styles.link}>
          {label}
        </Link>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  link: { color: "#0f6e66", fontSize: 15, fontWeight: "600" },
});
