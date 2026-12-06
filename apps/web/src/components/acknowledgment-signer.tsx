import { api } from "@itam/convex/api";
import { ASSIGNMENT_ACK_TEXT, readConvexError } from "@itam/shared";
import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { SignaturePad } from "~/components/signature-pad";
import { Button } from "~/components/ui/button";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

export function AcknowledgmentSigner({
  acknowledgments,
}: {
  acknowledgments: Array<{
    acknowledgmentId: string;
    assetTag: string;
    name: string;
  }>;
}) {
  const sign = useMutation(api.custody.signAcknowledgment);
  const decline = useMutation(api.custody.declineAcknowledgment);
  const [signerName, setSignerName] = useState("");
  const [strokesJson, setStrokesJson] = useState("");

  if (acknowledgments.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border p-4">
      <div>
        <h2 className="text-base font-semibold">Pending acknowledgments</h2>
        <p className="text-sm text-muted-foreground">{ASSIGNMENT_ACK_TEXT}</p>
      </div>
      <Field>
        <FieldLabel htmlFor="signer-name">Name</FieldLabel>
        <Input
          id="signer-name"
          value={signerName}
          onChange={(event) => setSignerName(event.target.value)}
          placeholder="Type your name"
        />
      </Field>
      <SignaturePad onChange={setStrokesJson} />
      <ul className="flex flex-col gap-2">
        {acknowledgments.map((row) => (
          <li key={row.acknowledgmentId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              <span className="font-mono">{row.assetTag}</span> {row.name}
            </span>
            <span className="flex gap-2">
              <Button
                type="button"
                onClick={() => {
                  void sign({
                    acknowledgmentId: row.acknowledgmentId as never,
                    signerName,
                    ...(strokesJson ? { strokesJson } : {}),
                  })
                    .then(() => toast.success("Acknowledgment signed"))
                    .catch((error: unknown) => toast.error(readConvexError(error, "Could not sign.")));
                }}
              >
                Sign
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  void decline({ acknowledgmentId: row.acknowledgmentId as never })
                    .then(() => toast.success("Acknowledgment declined"))
                    .catch((error: unknown) => toast.error(readConvexError(error, "Could not decline.")));
                }}
              >
                Decline
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
