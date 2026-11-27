import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { Switch } from "@expo/ui";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { SheetHeader } from "~/components/sheet";
import { ActionRow, ErrorNote, Field, FormScreen, Loading, NavRow, Note, PrimaryButton, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useLive, useMutation } from "~/lib/data";
import { whole } from "~/lib/format";
import { routes } from "~/lib/routes";
import { useTheme } from "~/lib/theme";

/** Pick what someone holds and either sign it here, now, or email them a link. */
export default function RequestReceiptSheet() {
  const params = useLocalSearchParams<{ userId?: string; personId?: string }>();
  const router = useRouter();
  const theme = useTheme();
  const target = { userId: (params.userId || undefined) as Id<"users"> | undefined, personId: (params.personId || undefined) as Id<"directoryPeople"> | undefined };
  const candidates = useLive(api.receipts.candidates, target);
  const request = useMutation(api.receipts.request);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const c = candidates.data;

  useEffect(() => {
    if (!c || picked) return;
    setPicked(
      new Set([
        ...c.assets.filter((row) => !row.onReceipt).map((row) => `a:${row.assignmentId}`),
        ...c.stock.filter((row) => !row.onReceipt).map((row) => `s:${row.movementId}`),
      ]),
    );
  }, [c, picked]);

  if (!c || !picked) return candidates.status === "error" ? <SheetError message={candidates.error} /> : <Loading />;
  const toggle = (key: string, on: boolean) =>
    setPicked((current) => {
      const next = new Set(current);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  async function submit(inPerson: boolean) {
    setBusy(true);
    setError(null);
    try {
      const keys = [...picked!];
      const created = await request({
        ...target,
        assignmentIds: keys.filter((k) => k.startsWith("a:")).map((k) => k.slice(2) as Id<"custodyAssignments">),
        stockMovementIds: keys.filter((k) => k.startsWith("s:")).map((k) => k.slice(2) as Id<"stockMovements">),
        note: note.trim() || undefined,
        signInPerson: inPerson,
      });
      const receiptId = (created as { receiptId: string }).receiptId;
      if (inPerson) router.replace({ pathname: "/sign-receipt/[id]", params: { id: receiptId, mode: "inPerson" } });
      else {
        router.back();
        router.push(routes.receipt(receiptId));
      }
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  const onReceiptText = (onReceipt: { reference: string; status: string } | null | undefined) =>
    onReceipt ? `${onReceipt.status === "pending" ? "Waiting on" : "Already signed on"} ${onReceipt.reference}` : null;

  return (
    <>
      <SheetHeader title={`Receipt for ${c.recipientName ?? "them"}`} />
      <FormScreen>
        {!c.reachable ? (
          <Section>
            <NavRow icon="warning" iconColor={theme.danger} title={c.reason ?? "This person can't get a receipt."} />
          </Section>
        ) : null}
        {c.assets.length ? (
          <Section title="Assets they hold">
            {c.assets.map((row) => (
              <Switch
                key={row.assignmentId}
                label={[`${row.name} · ${row.assetTag}`, onReceiptText(row.onReceipt)].filter(Boolean).join("\n")}
                value={picked.has(`a:${row.assignmentId}`)}
                onValueChange={(on) => toggle(`a:${row.assignmentId}`, on)}
              />
            ))}
          </Section>
        ) : null}
        {c.stock.length ? (
          <Section title="Stock issued to them">
            {c.stock.map((row) => (
              <Switch
                key={row.movementId}
                label={[`${whole(row.quantity)} ${row.unit} · ${row.name} · ${row.sku}`, onReceiptText(row.onReceipt)].filter(Boolean).join("\n")}
                value={picked.has(`s:${row.movementId}`)}
                onValueChange={(on) => toggle(`s:${row.movementId}`, on)}
              />
            ))}
          </Section>
        ) : null}
        {!c.assets.length && !c.stock.length ? (
          <Section>
            <NavRow title="They hold no assets and have no stock issued that you can list." />
          </Section>
        ) : null}
        <Section>
          <Field placeholder="Note for them (optional)" multiline onChangeText={setNote} />
          <SectionFooter>
            <Note>{c.emailTo ? `After they sign, a signed copy (PDF) is emailed to ${c.emailTo}.` : "They have no email address, so no signed copy is emailed."}</Note>
          </SectionFooter>
        </Section>
        <ErrorNote message={error} />
        <Section>
          <PrimaryButton
            label={busy ? "Creating…" : `Hand over and sign here (${picked.size})`}
            disabled={busy || picked.size === 0 || !c.reachable}
            onPress={() => void submit(true)}
          />
          {c.emailTo ? (
            <ActionRow label="Email them a link instead" disabled={busy || picked.size === 0 || !c.reachable} onPress={() => void submit(false)} />
          ) : null}
        </Section>
      </FormScreen>
    </>
  );
}

function SheetError({ message }: { message: string }) {
  return (
    <FormScreen>
      <ErrorNote message={message} />
    </FormScreen>
  );
}
