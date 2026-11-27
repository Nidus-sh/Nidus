import { api } from "@itam/convex/api";
import { RNHostView } from "@expo/ui";
import { Stack } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { ActionRow, Field, FormScreen, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useMutation } from "~/lib/data";
import { useSession } from "~/lib/session";
import { ACCENT_PRESETS, foregroundOn, NIDUS_ACCENT, NIDUS_PRIMARY, parseHex, PRIMARY_PRESETS, toHex, useTheme } from "~/lib/theme";

const normalize = (hex: string | null | undefined) => {
  const rgb = parseHex(hex);
  return rgb ? toHex(rgb) : null;
};

/** The person's own primary and accent colors, previewed live across the app until saved or discarded. */
export default function MyColorsScreen() {
  const { access } = useSession();
  const theme = useTheme();
  const setAppearance = useMutation(api.profile.setMyAppearance);
  const company = access?.company;
  const companyPrimary = normalize(company?.primaryColor) ?? NIDUS_PRIMARY;
  const companyAccent = normalize(company?.accentColor) ?? NIDUS_ACCENT;
  const savedPrimary = normalize(access?.appearance?.primaryColor) ?? companyPrimary;
  const savedAccent = normalize(access?.appearance?.accentColor) ?? companyAccent;
  const [primary, setPrimary] = useState(savedPrimary);
  const [accent, setAccent] = useState(savedAccent);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const dirty = primary !== savedPrimary || accent !== savedAccent;

  useEffect(() => {
    theme.setPreview(dirty ? { primary, accent } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primary, accent, dirty]);
  useEffect(() => () => theme.setPreview(null), [theme.setPreview]);

  async function save(nextPrimary: string | null, nextAccent: string | null, done: string) {
    setBusy(true);
    try {
      // A color equal to the company's is stored as "follow the company", so later branding changes reach it.
      await setAppearance({
        primaryColor: nextPrimary && nextPrimary !== companyPrimary ? nextPrimary : null,
        accentColor: nextAccent && nextAccent !== companyAccent ? nextAccent : null,
      });
      setMessage(done);
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const swatches = (hexes: string[], selected: string, pick: (hex: string) => void) => (
    <RNHostView matchContents>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 4 }}>
        {hexes.map((hex) => (
          <Pressable
            key={hex}
            accessibilityRole="button"
            accessibilityLabel={`Color ${hex}`}
            accessibilityState={{ selected: hex === selected }}
            onPress={() => {
              pick(hex);
              setFormKey((key) => key + 1);
            }}
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: hex,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 1,
              borderColor: theme.separator,
            }}
          >
            {hex === selected ? <Text style={{ color: toHex(foregroundOn(parseHex(hex)!)), fontWeight: "700" }}>✓</Text> : null}
          </Pressable>
        ))}
      </ScrollView>
    </RNHostView>
  );

  return (
    <>
      <Stack.Screen options={{ title: "My colors" }} />
      <FormScreen key={formKey}>
        <Section>
          <RNHostView matchContents>
            <View style={{ gap: 10, paddingVertical: 6 }}>
              <View style={{ backgroundColor: theme.tint, borderRadius: 12, paddingVertical: 12, alignItems: "center" }}>
                <Text style={{ color: theme.onTint, fontWeight: "600", fontSize: 16 }}>Primary button</Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: theme.highlight }} />
                <Text style={{ color: theme.text }}>Unread marker and highlights</Text>
              </View>
            </View>
          </RNHostView>
        </Section>
        <Section title="Primary">
          {swatches([companyPrimary, ...PRIMARY_PRESETS.filter((hex) => hex !== companyPrimary)], primary, setPrimary)}
          <Field label="Hex" defaultValue={primary} autoCapitalize="none" autoCorrect={false} onChangeText={(text) => normalize(text) && setPrimary(normalize(text)!)} />
          <SectionFooter>
            <Note>Buttons, links, and the selected tab. The first swatch is your company's.</Note>
          </SectionFooter>
        </Section>
        <Section title="Accent">
          {swatches([companyAccent, ...ACCENT_PRESETS.filter((hex) => hex !== companyAccent)], accent, setAccent)}
          <Field label="Hex" defaultValue={accent} autoCapitalize="none" autoCorrect={false} onChangeText={(text) => normalize(text) && setAccent(normalize(text)!)} />
          <SectionFooter>
            <Note>Highlights, counts, and unread markers.</Note>
          </SectionFooter>
        </Section>
        {message ? (
          <Section>
            <SectionFooter>
              <Note>{message}</Note>
            </SectionFooter>
          </Section>
        ) : null}
        <Section>
          <ActionRow label="Save colors" disabled={!dirty || busy} onPress={() => void save(primary, accent, "Your colors are saved.")} />
          {dirty ? (
            <ActionRow
              label="Discard changes"
              onPress={() => {
                setPrimary(savedPrimary);
                setAccent(savedAccent);
                setFormKey((key) => key + 1);
              }}
            />
          ) : null}
          <ActionRow
            label="Use company colors"
            destructive
            disabled={busy || (!access?.appearance && primary === companyPrimary && accent === companyAccent)}
            onPress={() => {
              setPrimary(companyPrimary);
              setAccent(companyAccent);
              setFormKey((key) => key + 1);
              void save(null, null, "You're using your company's colors.");
            }}
          />
          <SectionFooter>
            <Note>{`Only you see these colors, on every device you sign in to. They do not change ${company?.brandName ?? "your company"}'s branding.`}</Note>
          </SectionFooter>
        </Section>
      </FormScreen>
    </>
  );
}
