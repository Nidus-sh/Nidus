import { useConvex } from "convex/react";
import { Alert } from "react-native";
import { discardDraft, syncDrafts, useDrafts } from "~/lib/drafts";
import { formatDay } from "~/lib/format";
import { useSession } from "~/lib/session";
import { useTheme } from "~/lib/theme";
import { ActionRow, NavRow, Note, Section, SectionFooter } from "./ui";

/** Trips or time saved on this device while offline, with Send now. */
export function DraftsSection({ kind }: { kind: "trip" | "time" }) {
  const convex = useConvex();
  const theme = useTheme();
  const { draftAccount } = useSession();
  const { drafts, syncing } = useDrafts(kind, draftAccount);
  if (!drafts.length) return null;
  return (
    <Section title="Waiting to send">
      {drafts.map((draft) => {
        const input = draft.input as { purpose?: string; minutes?: number; day?: string };
        const title = kind === "trip" ? (input.purpose ?? "Trip") : `${Math.floor((input.minutes ?? 0) / 60)}:${String((input.minutes ?? 0) % 60).padStart(2, "0")} hours`;
        return (
          <NavRow
            key={draft.id}
            icon="sync"
            iconColor={draft.lastError ? theme.danger : theme.secondaryText}
            title={title}
            subtitle={[formatDay(input.day), draft.photoCount ? `${draft.photoCount} photo${draft.photoCount === 1 ? "" : "s"}` : null, draft.lastError].filter(Boolean).join(" · ")}
            onPress={() =>
              Alert.alert("Discard this entry?", "It is only on this device and has not been sent.", [
                { text: "Keep", style: "cancel" },
                { text: "Discard", style: "destructive", onPress: () => void discardDraft(draft.id) },
              ])
            }
          />
        );
      })}
      <ActionRow icon="sync" label={syncing ? "Sending…" : "Send now"} disabled={syncing} onPress={() => void syncDrafts(convex, draftAccount)} />
      <SectionFooter>
        <Note>Saved on this device while Nidus could not be reached. They are sent when you are back online.</Note>
      </SectionFooter>
    </Section>
  );
}
