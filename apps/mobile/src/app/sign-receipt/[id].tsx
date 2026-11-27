import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { Column, Host, RNHostView, Switch, Text } from "@expo/ui";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert } from "react-native";
import { ReceiptItems } from "~/components/receipt-items";
import { HeaderTextButton } from "~/components/sheet";
import { type Point, SignaturePad, strokesJson } from "~/components/signature-pad";
import { ActionRow, ErrorNote, Field, FormScreen, Glyph, Loading, Message, Note, PrimaryButton, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useLive, useMutation } from "~/lib/data";
import { useSession } from "~/lib/session";
import { useTheme } from "~/lib/theme";

const IN_PERSON_TEXT =
  "I confirm that I personally received the items listed on this receipt, in the quantities shown. I am signing for myself, in person, on a device handed to me by IT. Nidus records the IT person who handed it to me as the witness, the time, and my signature, and emails me a signed copy.";
const OWN_TEXT =
  "I confirm that I personally received the items listed on this receipt, in the quantities shown. I am signing for myself, not for anyone else. Nidus records how I opened this receipt (my sign-in or the link emailed to me), the time, and my signature as a record of this receipt.";

/** The person signs (or declines) on this device: in person with IT as witness, or for their own receipt. */
export default function SignReceiptScreen() {
  const { id, mode } = useLocalSearchParams<{ id: string; mode: "inPerson" | "own" }>();
  const receiptId = id as Id<"staffReceipts">;
  const router = useRouter();
  const theme = useTheme();
  const { access } = useSession();
  const receipt = useLive(api.receipts.get, { receiptId });
  const signInPerson = useMutation(api.receipts.signInPerson);
  const signOwn = useMutation(api.receipts.sign);
  const declineInPerson = useMutation(api.receipts.declineInPerson);
  const declineOwn = useMutation(api.receipts.decline);
  const [name, setName] = useState<string | null>(null);
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<{ kind: "signed"; copyTo: string | null } | { kind: "declined" } | null>(null);
  const [padKey, setPadKey] = useState(0);
  const witness = access?.user?.displayName ?? "IT";
  const inPerson = mode === "inPerson";
  const r = receipt.data;
  useEffect(() => {
    if (r && name == null) setName(r.recipientName);
  }, [r, name]);

  if (receipt.status === "loading") return <Loading />;
  if (receipt.status === "error") return <Message icon="warning" title="Couldn't load" message={receipt.error} />;
  if (!r) return <Message icon="signature" title="This receipt was not found." />;
  if (!outcome && inPerson && !r.canSignInPerson) {
    return (
      <Message
        icon="signature"
        title="Can't sign here"
        message={
          r.viewerIsRecipient
            ? "This is your own receipt. Someone else in IT has to hand you their device."
            : r.status !== "pending"
              ? "This receipt is no longer waiting for a signature."
              : "Some items changed. Reissue the receipt on the web first."
        }
        actionLabel="Close"
        onAction={() => router.back()}
      />
    );
  }

  if (outcome) {
    const first = r.recipientName.split(" ")[0] || r.recipientName;
    return (
      <>
        <Stack.Screen options={{ title: "", headerLeft: () => null }} />
        <Host style={{ flex: 1, backgroundColor: theme.groupedBackground }}>
          <Column alignment="center" spacing={16} style={{ padding: 32 }}>
            <Glyph name={outcome.kind === "signed" ? "checkCircle" : "cancel"} size={56} color={outcome.kind === "signed" ? theme.success : theme.secondaryText} />
            <Text textStyle={{ fontSize: 22, fontWeight: "bold", color: theme.text, textAlign: "center" }}>
              {outcome.kind === "signed" ? `Thanks, ${first}. You're all set.` : "Thanks. IT has been told."}
            </Text>
            {outcome.kind === "signed" ? (
              <Text textStyle={{ color: theme.secondaryText, textAlign: "center" }}>
                {outcome.copyTo
                  ? `A signed copy (PDF) is on its way to ${outcome.copyTo}.`
                  : inPerson
                    ? "There is no email address on file, so IT can share the receipt with you."
                    : ""}
              </Text>
            ) : null}
            {inPerson ? <Text textStyle={{ fontWeight: "600", color: theme.text, textAlign: "center" }}>{`Please hand the device back to ${witness}.`}</Text> : null}
            <ActionRow label="Done" onPress={() => router.back()} />
          </Column>
        </Host>
      </>
    );
  }

  async function sign() {
    setBusy(true);
    setError(null);
    try {
      const args = { receiptId, signerName: (name ?? "").trim(), strokesJson: strokesJson(strokes), confirmed: true as const };
      if (inPerson) {
        const result = await signInPerson(args);
        setOutcome({ kind: "signed", copyTo: (result as { copyEmailedTo?: string | null } | null)?.copyEmailedTo ?? null });
      } else {
        await signOwn(args);
        setOutcome({ kind: "signed", copyTo: r!.email.to ?? null });
      }
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  function decline() {
    const run = async (reason?: string) => {
      setBusy(true);
      try {
        if (inPerson) await declineInPerson({ receiptId, reason: reason?.trim() || undefined });
        else await declineOwn({ receiptId, reason: reason?.trim() || undefined });
        setOutcome({ kind: "declined" });
      } catch (caught) {
        setError(errorMessage(caught));
      } finally {
        setBusy(false);
      }
    };
    if (Alert.prompt) {
      Alert.prompt("Something is wrong", "Nothing is signed. IT can correct the receipt and ask again.", [
        { text: "Back", style: "cancel" },
        { text: "Decline receipt", style: "destructive", onPress: (reason?: string) => void run(reason) },
      ]);
    } else {
      Alert.alert("Something is wrong", "Nothing is signed. IT can correct the receipt and ask again.", [
        { text: "Back", style: "cancel" },
        { text: "Decline receipt", style: "destructive", onPress: () => void run() },
      ]);
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: "Sign receipt", headerLeft: () => <HeaderTextButton label="Cancel" onPress={() => router.back()} />, gestureEnabled: false }} />
      <FormScreen>
        <Section>
          <Text textStyle={{ fontSize: 22, fontWeight: "bold", color: theme.text }}>{`${r.recipientName}, please check and sign`}</Text>
          {inPerson ? <Note>{`Signing in person on ${witness}'s device. ${witness} is the witness.`}</Note> : null}
        </Section>
        <ReceiptItems lines={r.lines as never} changes={r.changes} note={r.note} />
        <Section title="Signature">
          <Field placeholder="Your full name" defaultValue={r.recipientName} autoComplete="name" onChangeText={setName} />
          <RNHostView matchContents={{ vertical: true }}>
            <SignaturePad key={padKey} strokes={strokes} onChange={setStrokes} />
          </RNHostView>
          {strokes.length ? (
            <ActionRow
              label="Clear drawing"
              destructive
              onPress={() => {
                setStrokes([]);
                setPadKey((key) => key + 1);
              }}
            />
          ) : null}
          <Switch label="I received every item listed above, and I am signing for myself." value={confirmed} onValueChange={setConfirmed} />
          <SectionFooter>
            <Note>{inPerson ? IN_PERSON_TEXT : OWN_TEXT}</Note>
          </SectionFooter>
        </Section>
        <ErrorNote message={error} />
        <Section>
          <PrimaryButton label={busy ? "Signing…" : "Sign receipt"} disabled={!confirmed || (name ?? "").trim().length < 2 || busy} onPress={() => void sign()} />
          <ActionRow label="Something is wrong" disabled={busy} onPress={decline} />
          <SectionFooter>
            <Note>This is an internal record of receipt kept by your company. It is not a certified electronic signature service.</Note>
          </SectionFooter>
        </Section>
      </FormScreen>
    </>
  );
}
