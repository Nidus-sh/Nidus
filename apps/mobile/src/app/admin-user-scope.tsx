import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { ListItem, Text } from "@expo/ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { SheetHeader } from "~/components/sheet";
import { ErrorNote, FormScreen, Glyph, Loading, Message, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useLive, useMutation } from "~/lib/data";
import { useTheme } from "~/lib/theme";

export default function AdminUserScopeSheet() {
  const { userId, selected } = useLocalSearchParams<{ userId: string; selected?: string }>();
  const router = useRouter();
  const theme = useTheme();
  const locations = useLive(api.locations.list, {});
  const setScope = useMutation(api.companyUsers.setLocationScope);

  const [picked, setPicked] = useState<Set<string>>(() => new Set((selected ?? "").split(",").filter(Boolean)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (locations.status === "loading") {
    return (
      <>
        <SheetHeader title="Locations" />
        <Loading />
      </>
    );
  }
  if (locations.status === "error") {
    return (
      <>
        <SheetHeader title="Locations" />
        <Message icon="warning" title="Couldn't load locations" message={locations.error} />
      </>
    );
  }

  function toggle(id: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <>
      <SheetHeader
        title="Locations"
        confirm="Save"
        busy={busy}
        onConfirm={() =>
          void (async () => {
            setBusy(true);
            setError(null);
            try {
              await setScope({
                userId: userId as Id<"users">,
                locationIds: Array.from(picked) as Id<"locations">[],
              });
              router.back();
            } catch (caught) {
              setError(errorMessage(caught));
            } finally {
              setBusy(false);
            }
          })()
        }
      />
      <FormScreen>
        <ErrorNote message={error} />
        <Section>
          {locations.data.locations.map((loc) => {
            const on = picked.has(loc.id);
            return (
              <ListItem
                key={loc.id}
                onPress={() => toggle(loc.id)}
                trailing={on ? <Glyph name="check" size={18} color={theme.tint} /> : undefined}
              >
                <Text textStyle={{ color: theme.text }}>{loc.path ?? loc.name}</Text>
              </ListItem>
            );
          })}
          <SectionFooter>
            <Note>{picked.size === 0 ? "None selected: every location." : `${picked.size} selected.`}</Note>
          </SectionFooter>
        </Section>
      </FormScreen>
    </>
  );
}
