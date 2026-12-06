import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { Picker } from "@expo/ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { DateRow } from "~/components/date-row";
import { SheetHeader } from "~/components/sheet";
import { ErrorNote, Field, FormScreen, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useLive, useMutation } from "~/lib/data";
import { dayString } from "~/lib/format";

const WIPE_METHODS = [
  ["nist_clear", "Cleared (NIST 800-88 Clear)"],
  ["nist_purge", "Purged (NIST 800-88 Purge)"],
  ["physical", "Physically destroyed"],
  ["none", "Not wiped"],
  ["not_applicable", "No storage"],
] as const;
type Wipe = (typeof WIPE_METHODS)[number][0];

/** Record a leased asset going back to the lessor (retires it; can be undone). */
export default function LeaseReturnSheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const assetId = id as Id<"assets">;
  const router = useRouter();
  const lease = useLive(api.leaseReturns.forAsset, { assetId });
  const returnToLessor = useMutation(api.leaseReturns.returnToLessor);
  const [day, setDay] = useState<Date | null>(new Date());
  const [to, setTo] = useState<string | null>(null);
  const [wipe, setWipe] = useState<Wipe>("nist_purge");
  const [wipeRef, setWipeRef] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lessor = lease.data?.lease?.vendor ?? "";

  return (
    <>
      <SheetHeader
        title="Return to lessor"
        confirm="Record"
        busy={busy}
        disabled={!day || (wipe === "none" && !notes.trim())}
        onConfirm={() =>
          void (async () => {
            if (!day) return;
            setBusy(true);
            try {
              await returnToLessor({
                assetId,
                returnedDay: dayString(day),
                wipeMethod: wipe,
                lessor: (to ?? lessor).trim() || undefined,
                wipeCertificateRef: wipeRef.trim() || undefined,
                notes: notes.trim() || undefined,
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
      <FormScreen key={lessor}>
        <Section>
          <DateRow title="Returned on" value={day} onChange={setDay} optional={false} />
          <Field label="Returned to" placeholder="Lessor" defaultValue={lessor} onChangeText={setTo} />
          <Picker selectedValue={wipe} onValueChange={(value) => setWipe(value as Wipe)}>
            {WIPE_METHODS.map(([value, label]) => (
              <Picker.Item key={value} label={`Data wipe: ${label}`} value={value} />
            ))}
          </Picker>
          <Field label="Wipe certificate" placeholder="Number" onChangeText={setWipeRef} />
          <SectionFooter>
            <Note>Records how and when it went back, and retires the asset. You can undo it.</Note>
          </SectionFooter>
        </Section>
        <Section title="Notes">
          <Field placeholder="Return authorization, courier, tracking number" multiline numberOfLines={3} onChangeText={setNotes} />
          {wipe === "none" ? (
            <SectionFooter>
              <Note>Say why the device went back without a data wipe.</Note>
            </SectionFooter>
          ) : null}
        </Section>
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
