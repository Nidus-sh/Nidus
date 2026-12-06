import { useState } from "react";
import { ActionRow, ErrorNote, Field, FormScreen, Note, PrimaryButton, Section, SectionFooter } from "./ui";
import { errorMessage } from "~/lib/data";
import { useSession } from "~/lib/session";

/** Current password, new password twice. Used for the forced change and for Security → Change password. */
export function PasswordForm({ footer, currentLabel, onDone, offerSignOut }: { footer: string; currentLabel: string; onDone?: () => void; offerSignOut?: boolean }) {
  const session = useSession();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mismatch = confirm.length > 0 && next !== confirm;
  return (
    <FormScreen>
      <Section>
        <Field placeholder={currentLabel} secureTextEntry autoComplete="current-password" onChangeText={setCurrent} />
        <Field placeholder="New password" secureTextEntry autoComplete="new-password" onChangeText={setNext} />
        <Field placeholder="Confirm new password" secureTextEntry autoComplete="new-password" onChangeText={setConfirm} />
        <SectionFooter>
          <Note tone={mismatch ? "danger" : undefined}>{mismatch ? "The new passwords don't match." : footer}</Note>
        </SectionFooter>
      </Section>
      <ErrorNote message={error} />
      <Section>
        <PrimaryButton
          label={busy ? "Changing…" : "Change password"}
          disabled={busy || !current || !next || next !== confirm}
          onPress={() =>
            void (async () => {
              setBusy(true);
              setError(null);
              try {
                await session.changePassword(current, next);
                onDone?.();
              } catch (caught) {
                setError(errorMessage(caught));
              } finally {
                setBusy(false);
              }
            })()
          }
        />
        {offerSignOut ? <ActionRow label="Sign out" destructive onPress={() => void session.signOut()} /> : null}
      </Section>
    </FormScreen>
  );
}
