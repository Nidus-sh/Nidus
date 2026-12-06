import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { Column, Row, Text } from "@expo/ui";
import { useAction } from "convex/react";
import { File, Paths } from "expo-file-system";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import { Alert } from "react-native";
import { ReceiptItems } from "~/components/receipt-items";
import { statusColorFor } from "~/components/receipt-status";
import { ActionRow, FormScreen, InfoRow, Loading, Message, NavRow, Note, Pill, PrimaryButton, Section, SectionFooter } from "~/components/ui";
import { useLive, useMutation, useRun } from "~/lib/data";
import { formatDateTime } from "~/lib/format";
import { useTheme } from "~/lib/theme";

export { RouteError as ErrorBoundary } from "~/components/ui";

const deliveryLabel = (delivery: string | null | undefined) =>
  ({ queued: "Sending", sent: "Sent", failed: "Failed to send", not_configured: "Email is not set up" })[delivery ?? ""] ?? "Not sent";

function howSigned(r: { signedVia?: string | null; witnessedByName?: string | null; signedEmail?: string | null }) {
  switch (r.signedVia) {
    case "in_person":
      return `In person on ${r.witnessedByName ?? "IT"}'s device`;
    case "email_link":
      return `From the link emailed to ${r.signedEmail ?? "them"}`;
    case "session":
      return "Signed in to Nidus";
    default:
      return null;
  }
}

export default function ReceiptDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const receiptId = id as Id<"staffReceipts">;
  const router = useRouter();
  const theme = useTheme();
  const { run } = useRun();
  const receipt = useLive(api.receipts.get, { receiptId });
  const download = useAction(api.receipts.downloadSignedPdf);
  const resend = useMutation(api.receipts.resendSignedCopy);
  if (receipt.status === "loading") return <Loading />;
  if (receipt.status === "error") return <Message icon="warning" title="Couldn't load" message={receipt.error} />;
  const r = receipt.data;
  if (!r) return <Message icon="signature" title="Receipt not found" message="This receipt was not found, or it belongs to someone else." />;
  const status = statusColorFor(r.status);
  const tone = r.changes.length ? theme.danger : status.tone === "warning" ? theme.warning : status.tone === "success" ? theme.success : status.tone === "danger" ? theme.danger : theme.secondaryText;

  return (
    <>
      <Stack.Screen options={{ title: "Receipt", headerLargeTitle: false }} />
      <FormScreen>
        <Section>
          <Column spacing={6}>
            <Text textStyle={{ fontSize: 22, fontWeight: "bold", color: theme.text }}>{`Receipt ${r.reference}`}</Text>
            <Row spacing={8} alignment="center">
              <Pill label={r.changes.length ? "Items changed" : status.label} color={tone} />
              <Text textStyle={{ color: theme.secondaryText }}>{`For ${r.recipientName}`}</Text>
            </Row>
          </Column>
        </Section>
        {!r.verification.intact ? (
          <Section>
            <NavRow icon="shield" iconColor={theme.danger} title="This receipt no longer matches its fingerprint. Reissue it on the web." />
          </Section>
        ) : null}
        {r.canSignInPerson ? (
          <Section>
            <PrimaryButton label="Sign on this device" onPress={() => router.push({ pathname: "/sign-receipt/[id]", params: { id: receiptId, mode: "inPerson" } })} />
            <SectionFooter>
              <Note>{`Hand this device to ${r.recipientName}. You are recorded as the witness${r.email.to ? `, and a signed copy goes to ${r.email.to}` : ""}.`}</Note>
            </SectionFooter>
          </Section>
        ) : r.canSign ? (
          <Section>
            <PrimaryButton label="Sign this receipt" onPress={() => router.push({ pathname: "/sign-receipt/[id]", params: { id: receiptId, mode: "own" } })} />
          </Section>
        ) : null}
        {r.canDownload || r.canSendCopy ? (
          <Section>
            {r.canDownload ? (
              <ActionRow
                icon="download"
                label="Download PDF"
                onPress={() =>
                  void run(async () => {
                    const file = await download({ receiptId });
                    const out = new File(Paths.cache, file.filename);
                    if (out.exists) out.delete();
                    out.create();
                    out.write(file.base64, { encoding: "base64" });
                    await Sharing.shareAsync(out.uri, { mimeType: "application/pdf", dialogTitle: file.filename, UTI: "com.adobe.pdf" });
                  }, "Couldn't open the PDF")
                }
              />
            ) : null}
            {r.canSendCopy ? <ActionRow icon="mail" label="Send a copy" onPress={() => router.push({ pathname: "/send-receipt-copy", params: { receiptId, reference: r.reference } })} /> : null}
            <SectionFooter>
              <Note>The signed PDF opens in the share sheet, where you can print it or save it to Files.</Note>
            </SectionFooter>
          </Section>
        ) : null}
        <ReceiptItems lines={r.lines as never} changes={r.changes} note={r.note} />
        {r.extraCopies.length ? (
          <Section title="Copies sent">
            {r.extraCopies.map((copy) => (
              <NavRow
                key={copy.requestedAt}
                title={copy.name ? `${copy.name} · ${copy.to}` : copy.to}
                subtitle={`${formatDateTime(copy.requestedAt)}${copy.byName ? ` by ${copy.byName}` : ""}`}
                value={deliveryLabel(copy.delivery)}
              />
            ))}
          </Section>
        ) : null}
        {r.signedAt ? (
          <Section title="Signature">
            <InfoRow label="Signed as" value={r.signerName ?? r.recipientName} />
            <InfoRow label="When" value={formatDateTime(r.signedAt)} />
            {howSigned(r) ? <InfoRow label="How" value={howSigned(r)} /> : null}
            {r.signedCopy.to ? <InfoRow label="Signed copy" value={`${r.signedCopy.to} · ${deliveryLabel(r.signedCopy.delivery)}`} /> : null}
            {r.canResendSignedCopy ? (
              <ActionRow
                icon="mail"
                label="Resend their copy"
                onPress={() =>
                  void run(async () => {
                    await resend({ receiptId });
                    Alert.alert("The signed copy is on its way.");
                  })
                }
              />
            ) : null}
          </Section>
        ) : null}
        {r.declineReason ? (
          <Section title="Declined">
            <Note>{r.declineReason}</Note>
          </Section>
        ) : null}
        <Section>
          <InfoRow label="Requested" value={`${formatDateTime(r.requestedAt)}${r.requestedByName ? ` by ${r.requestedByName}` : ""}`} />
        </Section>
      </FormScreen>
    </>
  );
}
