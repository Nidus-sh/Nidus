import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";
import { type Recipient, RecipientSearch } from "~/components/pickers";
import { SheetHeader } from "~/components/sheet";
import { ErrorNote, Field, FormScreen, Note, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useMutation } from "~/lib/data";

/** Email a signed receipt's PDF to someone in the company or any address. */
export default function SendReceiptCopySheet() {
  const { receiptId, reference } = useLocalSearchParams<{ receiptId: string; reference: string }>();
  const router = useRouter();
  const send = useMutation(api.receipts.sendSignedCopyTo);
  const [person, setPerson] = useState<Recipient | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = !!person || /^[^\s@]+@[^\s@]+$/.test(email.trim());
  return (
    <>
      <SheetHeader
        title="Send a copy"
        confirm="Send"
        busy={busy}
        disabled={!ready}
        onConfirm={() =>
          void (async () => {
            setBusy(true);
            try {
              const result = await send({
                receiptId: receiptId as Id<"staffReceipts">,
                userId: (person?.userId ?? undefined) as Id<"users"> | undefined,
                personId: (person && !person.userId ? person.personId : undefined) as Id<"directoryPeople"> | undefined,
                email: person ? undefined : email.trim(),
              });
              const to = (result as { to?: string } | null)?.to ?? person?.email ?? email.trim();
              Alert.alert(`The signed copy is on its way to ${to}.`);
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
        <Section title="From people and the directory">
          <RecipientSearch selected={person} onSelect={(next) => setPerson(next)} />
          {person ? (
            <SectionFooter>
              <Note>{person.email ?? "Their address on file is used."}</Note>
            </SectionFooter>
          ) : null}
        </Section>
        {!person ? (
          <Section title="Or an email address">
            <Field placeholder="name@example.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" onChangeText={setEmail} />
            <SectionFooter>
              <Note>{`The signed PDF of receipt ${reference} is attached to the email.`}</Note>
            </SectionFooter>
          </Section>
        ) : null}
        <ErrorNote message={error} />
      </FormScreen>
    </>
  );
}
