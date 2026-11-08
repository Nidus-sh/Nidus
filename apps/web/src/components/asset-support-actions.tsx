import { api } from "@itam/convex/api";
import { freshdeskAssetContext, readConvexError, type FreshdeskAssetContextInput } from "@itam/shared";
import { useMutation } from "convex/react";
import { ExternalLink, Link2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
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
 * Technician actions on an asset's Support tab. Rendered only when Freshdesk
 * is connected and the user has support.write.
 *
 * Freshdesk has no documented URL prefill for its ticket form, so "New ticket"
 * copies a subject and description that start with the asset tag, then opens
 * the agent portal. Sync and the webhook link the ticket by that tag. "Link
 * existing" goes through support.linkManual, the same path as the Support page.
 */
export function AssetSupportActions({
  newTicketUrl,
  asset,
}: {
  newTicketUrl: string;
  asset: FreshdeskAssetContextInput;
}) {
  const [linking, setLinking] = useState(false);
  const context = freshdeskAssetContext(asset);

  function startTicket() {
    // Open synchronously so popup blockers treat it as the click's own window.
    window.open(newTicketUrl, "_blank", "noopener,noreferrer");
    void navigator.clipboard
      ?.writeText(context.clipboard)
      .then(() => toast.success(`Ticket details for ${asset.assetTag} copied. Paste them into the new Freshdesk ticket.`))
      .catch(() => toast.message(`Start the subject with [${asset.assetTag}] so the ticket links to this asset.`));
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" size="sm" onClick={startTicket} title={context.subject}>
        <ExternalLink />
        New ticket in Freshdesk
      </Button>
      <Button type="button" size="sm" variant="outline" onClick={() => setLinking(true)}>
        <Link2 />
        Link existing ticket
      </Button>
      <LinkTicketDialog
        open={linking}
        onOpenChange={setLinking}
        assetTag={asset.assetTag}
        defaultSubject={context.subject}
      />
    </div>
  );
}

function LinkTicketDialog({
  open,
  onOpenChange,
  assetTag,
  defaultSubject,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  assetTag: string;
  defaultSubject: string;
}) {
  const linkManual = useMutation(api.support.linkManual);
  const [ticketId, setTicketId] = useState("");
  const [subject, setSubject] = useState(defaultSubject);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (open) {
      setTicketId("");
      setSubject(defaultSubject);
    }
  }, [open, defaultSubject]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            setPending(true);
            void linkManual({ freshdeskTicketId: ticketId.trim().replace(/^#/, ""), subject, assetTag })
              .then((result) => {
                toast.success(result.linked ? `Ticket linked to ${assetTag}` : "Ticket was already linked");
                onOpenChange(false);
              })
              .catch((error: unknown) => toast.error(readConvexError(error, "Ticket was not linked.")))
              .finally(() => setPending(false));
          }}
        >
          <DialogHeader>
            <DialogTitle>Link a Freshdesk ticket</DialogTitle>
            <DialogDescription>
              Attach an existing ticket to <span className="font-mono">{assetTag}</span>.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="asset-link-ticket">Freshdesk ticket id</FieldLabel>
            <Input
              id="asset-link-ticket"
              value={ticketId}
              onChange={(event) => setTicketId(event.target.value)}
              className="font-mono"
              inputMode="numeric"
              placeholder="1234"
              autoFocus
            />
            <FieldDescription>The number in the ticket's Freshdesk URL.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="asset-link-subject">Subject</FieldLabel>
            <Input id="asset-link-subject" value={subject} onChange={(event) => setSubject(event.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !ticketId.trim() || !subject.trim()}>
              {pending ? "Linking…" : "Link ticket"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
