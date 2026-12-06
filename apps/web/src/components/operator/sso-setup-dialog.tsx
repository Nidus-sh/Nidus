import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

/**
 * Operator-only "Set up SSO" for a company. Separate from provisioning:
 * Microsoft Entra single sign-on is the paid add-on. Saving turns the add-on
 * on (which also shows the company's Entra and Group mappings admin tabs).
 */
export function SsoSetupDialog({
  open,
  onOpenChange,
  slug,
  companyName,
  current,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slug: string;
  companyName: string;
  current: {
    ssoAddonEnabled: boolean;
    entraDirectoryId: string | null;
    clientId: string | null;
    clientSecretConfigured: boolean;
  };
}) {
  const configure = useMutation(api.platformConsole.configureSso);
  const [directory, setDirectory] = useState(current.entraDirectoryId ?? "");
  const [clientId, setClientId] = useState(current.clientId ?? "");
  const [secret, setSecret] = useState("");
  const [pending, setPending] = useState(false);

  function close() {
    if (pending) return;
    setSecret("");
    onOpenChange(false);
  }

  const needsSecret = !current.clientSecretConfigured;

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            Set up SSO for {companyName}
            <Badge variant="secondary">Paid add-on</Badge>
          </DialogTitle>
          <DialogDescription>
            Microsoft Entra single sign-on. Enter the company&apos;s Entra app registration. The client secret is
            stored and is not shown again; only its last four characters are kept for display. This writes an audit
            event.
          </DialogDescription>
        </DialogHeader>
        <Alert>
          <AlertTitle>Password sign-in stops once SSO is configured</AlertTitle>
          <AlertDescription>
            After this is saved and the app checks out, people in this company sign in with Microsoft instead of email
            and password, including the owner. Make sure the owner can sign in with Microsoft using the same email
            first. Owner recovery sign-in still works.
          </AlertDescription>
        </Alert>
        <div className="grid gap-3">
          <Field>
            <FieldLabel htmlFor="sso-directory">Entra tenant (directory) ID</FieldLabel>
            <Input id="sso-directory" value={directory} placeholder="00000000-0000-0000-0000-000000000000" onChange={(event) => setDirectory(event.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="sso-client">Application (client) ID</FieldLabel>
            <Input id="sso-client" value={clientId} onChange={(event) => setClientId(event.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="sso-secret">Client secret</FieldLabel>
            <Input id="sso-secret" type="password" autoComplete="new-password" value={secret} onChange={(event) => setSecret(event.target.value)} />
            {current.clientSecretConfigured ? (
              <FieldDescription>A secret is already stored. Leave this empty to keep it.</FieldDescription>
            ) : null}
          </Field>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={close}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={pending || !directory.trim() || !clientId.trim() || (needsSecret && !secret)}
            onClick={() => {
              setPending(true);
              void configure({
                slug,
                entraDirectoryId: directory.trim(),
                clientId: clientId.trim(),
                ...(secret ? { clientSecret: secret } : {}),
              })
                .then(() => {
                  toast.success("SSO saved. The add-on is on for this company.");
                  setSecret("");
                  onOpenChange(false);
                })
                .catch((caught: unknown) => {
                  toast.error(readConvexError(caught, "SSO setup failed."));
                })
                .finally(() => setPending(false));
            }}
          >
            {pending ? "Saving…" : current.ssoAddonEnabled ? "Save SSO settings" : "Turn on SSO"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
