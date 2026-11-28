import { api } from "@itam/convex/api";
import { useAction } from "convex/react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { SheetHeader } from "~/components/sheet";
import { ErrorNote, Field, FormScreen, Section } from "~/components/ui";
import { errorMessage } from "~/lib/data";

/** Link a Freshdesk ticket to an asset by its number or link. */
export default function LinkTicketSheet() {
  const params = useLocalSearchParams<{ assetTag?: string }>();
  const router = useRouter();
  const link = useAction(api.support.linkManual);
  const [ticket, setTicket] = useState("");
  const [subject, setSubject] = useState("");
  const [tag, setTag] = useState(params.assetTag ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <SheetHeader
        title="Link ticket"
        confirm="Link"
        busy={busy}
        disabled={!ticket.trim() || !tag.trim()}
        onConfirm={() =>
          void (async () => {
            setBusy(true);
            try {
              await link({ freshdeskTicketId: ticket.trim(), subject: subject.trim() || undefined, assetTag: tag.trim() });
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
        <Section>
          <Field placeholder="Ticket number or link" keyboardType="url" autoCapitalize="none" onChangeText={setTicket} autoFocus />
          <Field placeholder="Subject (optional)" onChangeText={setSubject} />
          <Field placeholder="Asset tag" defaultValue={params.assetTag ?? ""} autoCapitalize="characters" onChangeText={setTag} />
        </Section>
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
