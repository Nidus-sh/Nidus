import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { BlockSkeleton } from "~/components/loading";
import { Button } from "~/components/ui/button";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { createOperatorPasskey, passkeyErrorMessage } from "~/lib/passkey-browser";

function formatWhen(value: number | null) {
  if (!value) {
    return "Not used yet";
  }
  return new Date(value).toLocaleString();
}

export function OperatorPasskeys() {
  const listed = useQuery(api.platform.listPasskeys, {});
  const begin = useMutation(api.platform.beginPasskeyRegistration);
  const finish = useMutation(api.platform.finishPasskeyRegistration);
  const rename = useMutation(api.platform.renamePasskey);
  const revoke = useMutation(api.platform.revokePasskey);
  const [nickname, setNickname] = useState("This device");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [supported, setSupported] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setSupported(typeof PublicKeyCredential !== "undefined");
  }, []);

  async function addPasskey() {
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const started = await begin({ origin: window.location.origin, search: window.location.search });
      const created = await createOperatorPasskey(started, nickname.trim() || "This device");
      await finish(created);
      setNotice(
        created.discoverable === false
          ? "Passkey saved, but this device did not store a discoverable credential. Password and the verification app still sign you in."
          : "Passkey saved. You can sign in with it next time.",
      );
    } catch (caught) {
      setError(
        caught instanceof DOMException
          ? passkeyErrorMessage(caught)
          : readConvexError(caught, "Passkey could not be saved."),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold">Passkeys</h2>
      <p className="text-sm leading-6 text-muted-foreground">
        A passkey signs you in without a separate verification code. Password and the verification app stay
        available if a device is lost.
        {listed && listed.passkeys.length === 1
          ? " Add another passkey when you can, so one lost device is not the only one."
          : ""}
      </p>
      {listed === undefined ? <BlockSkeleton lines={2} label="Loading passkeys…" /> : null}
      {listed && listed.passkeys.length === 0 ? (
        <p className="text-sm">No passkeys yet.</p>
      ) : null}
      {listed?.passkeys.map((passkey) => (
        <div key={passkey.id} className="flex flex-col gap-2 rounded-xl border px-3 py-3 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="font-medium">{passkey.nickname}</span>
            <span className="text-xs text-muted-foreground">
              Added {formatWhen(passkey.createdAt)} · Last used {formatWhen(passkey.lastUsedAt)}
              {passkey.backedUp ? " · Backed up" : ""}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Input
              aria-label={`Nickname for ${passkey.nickname}`}
              value={drafts[passkey.id] ?? passkey.nickname}
              onChange={(event) => setDrafts((current) => ({ ...current, [passkey.id]: event.target.value }))}
              className="max-w-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => {
                setError(null);
                void rename({ passkeyId: passkey.id, nickname: drafts[passkey.id] ?? passkey.nickname })
                  .then(() => setNotice("Passkey renamed."))
                  .catch((caught: unknown) => setError(readConvexError(caught, "Rename failed.")));
              }}
            >
              Rename
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => {
                setError(null);
                void revoke({ passkeyId: passkey.id })
                  .then(() => setNotice("Passkey revoked. Password and the verification app still work."))
                  .catch((caught: unknown) => setError(readConvexError(caught, "Revoke failed.")));
              }}
            >
              Revoke
            </Button>
          </div>
        </div>
      ))}
      {supported ? (
        <div className="flex flex-wrap items-end gap-2">
          <Field className="min-w-48">
            <FieldLabel htmlFor="passkey-name">New passkey nickname</FieldLabel>
            <Input id="passkey-name" value={nickname} onChange={(event) => setNickname(event.target.value)} />
          </Field>
          <Button type="button" disabled={pending} onClick={() => void addPasskey()}>
            Add passkey
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">This browser does not expose passkeys. Password and the verification app still work.</p>
      )}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {notice ? <p className="text-sm">{notice}</p> : null}
    </section>
  );
}
