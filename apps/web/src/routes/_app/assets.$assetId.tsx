import { api } from "@itam/convex/api";
import {
  ASSET_CONDITIONS,
  ASSET_CONDITION_LABELS,
  assetLabelPayload,
  type EmailDeliveryStatus,
  RELIABILITY_QUALIFYING_THRESHOLD,
  RELIABILITY_STATUS_LABELS,
  RELIABILITY_WINDOW_DAYS,
  TICKET_CLASSIFICATION_LABELS,
  formatMinor,
  readConvexError,
} from "@itam/shared";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import { AcknowledgmentSigner } from "~/components/acknowledgment-signer";
import { AssetInvoices } from "~/components/asset-invoices";
import { AssetPhotos } from "~/components/asset-photos";
import { EditAssetTagDialog } from "~/components/edit-asset-tag-dialog";
import { OptionSelect } from "~/components/option-select";
import { AssetTransferForm } from "~/components/asset-transfer-form";
import { PrintLabelButton } from "~/components/print-label";
import { ScanLabel } from "~/components/scan-label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/components/ui/alert-dialog";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Field, FieldLabel } from "~/components/ui/field";

export const Route = createFileRoute("/_app/assets/$assetId")({
  component: AssetDetailPage,
});

const EMAIL_LABELS: Record<EmailDeliveryStatus, string> = {
  queued: "Email is queued",
  sent: "Acknowledgment email was sent",
  failed: "Acknowledgment email failed",
  not_configured: "Email was not sent. Set ITAM_EMAIL_API_KEY and ITAM_EMAIL_FROM on Convex.",
  no_address: "This person has no email address. They can sign in the app.",
  skipped: "Email was not sent.",
};

function AssetDetailPage() {
  const { assetId } = Route.useParams();
  const access = useQuery(api.authz.getMyAccess, {});
  // While a delete is in flight, stop reading the asset so its removal does
  // not surface as a "not found" error before we navigate away.
  const [deleting, setDeleting] = useState(false);
  const [editingTag, setEditingTag] = useState(false);
  const assetArgs = deleting ? "skip" : { assetId: assetId as never };
  const asset = useQuery(api.assets.get, assetArgs);
  const history = useQuery(api.custody.assignmentsForAsset, assetArgs);
  const suggestion = useQuery(api.custody.intuneSuggestion, assetArgs);
  const pending = useQuery(
    api.custody.pendingAcknowledgments,
    access?.permissions.includes("acknowledgments.respond") ? {} : "skip",
  );
  const people = useQuery(api.people.list, access?.permissions.includes("people.read") ? {} : "skip");
  const assign = useMutation(api.custody.assign);
  const returnToStock = useMutation(api.custody.returnToStock);
  const [assigneeId, setAssigneeId] = useState("");
  const [touchedAssignee, setTouchedAssignee] = useState(false);
  const [returnCondition, setReturnCondition] = useState<(typeof ASSET_CONDITIONS)[number]>("good");
  const canAssign = access?.permissions.includes("assets.assign") ?? false;
  const canTransfer = access?.permissions.includes("assets.write") ?? false;
  const canRecordPhotos = (access?.permissions ?? []).some((permission) =>
    ["assets.write", "inventory.write", "assets.assign"].includes(permission),
  );
  const canReadSupport = access?.permissions.includes("support.read") ?? false;
  const support = useQuery(
    api.support.forAsset,
    asset && canReadSupport && !deleting ? { assetId: asset.id } : "skip",
  );
  const canDelete = access?.permissions.includes("assets.archive") ?? false;
  const purge = useMutation(api.assets.purge);
  const navigate = useNavigate();

  useEffect(() => {
    if (!touchedAssignee && suggestion?.suggestion?.userId) {
      setAssigneeId(suggestion.suggestion.userId);
    }
  }, [suggestion?.suggestion?.userId, touchedAssignee]);

  if (deleting) {
    return <p className="text-sm text-muted-foreground">Deleting asset…</p>;
  }
  if (asset === undefined) {
    return <p className="text-sm text-muted-foreground">Loading asset…</p>;
  }
  if (asset === null) {
    return <p className="text-sm text-muted-foreground">This asset was not found in your company.</p>;
  }

  const active = history?.assignments.find((row) => row.status === "active") ?? null;
  const mine = (pending?.acknowledgments ?? []).filter((row) => row.assetId === asset.id);
  const suggestedUserId = suggestion?.suggestion?.userId ?? null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link to="/assets" className="text-sm text-muted-foreground underline">
          Assets
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">
          <span className="font-mono text-lg">{asset.assetTag}</span> {asset.name}
        </h1>
        <div className="flex flex-wrap gap-2">
          <Badge variant="outline">{asset.isArchived ? "Archived" : asset.statusLabel}</Badge>
          <Badge variant="secondary">{asset.conditionLabel}</Badge>
          {active ? (
            <Badge variant="outline">{active.handoffComplete ? "Handoff signed" : "Acknowledgment pending"}</Badge>
          ) : null}
          {asset.sourceAbsentSince ? <Badge variant="outline">Missing from source</Badge> : null}
        </div>
      </div>
      <AcknowledgmentSigner acknowledgments={mine} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex flex-col gap-4">
          <AssetPhotos assetId={asset.id} canWrite={canRecordPhotos} />
          <AssetInvoices assetId={asset.id} canWrite={canTransfer} />
          <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Record</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <p>Category: {asset.categoryName}</p>
            <p>Location: {asset.locationName ?? "—"}</p>
            <div className="flex flex-wrap items-center gap-2">
              <span>
                Tag: <span className="font-mono">{asset.assetTag}</span>
              </span>
              {canTransfer && !asset.isArchived ? (
                <Button type="button" variant="outline" size="sm" onClick={() => setEditingTag(true)}>
                  Edit tag
                </Button>
              ) : null}
            </div>
            {asset.previousTags.length > 0 ? (
              <p className="text-muted-foreground">
                Old labels that still scan here:{" "}
                <span className="font-mono">{asset.previousTags.map((row) => row.tag).join(", ")}</span>
              </p>
            ) : null}
            <ScanLabel title="Asset label" payload={assetLabelPayload(asset.assetTag)} />
            <div>
              <PrintLabelButton labels={[{ payload: assetLabelPayload(asset.assetTag), name: asset.name }]} />
            </div>
            <p>Serials: {asset.serials.length === 0 ? "None" : asset.serials.map((serial) => serial.serialRaw).join(", ")}</p>
            {asset.make || asset.model ? <p>Make / model: {[asset.make, asset.model].filter(Boolean).join(" ")}</p> : null}
            {asset.vendor ? <p>Vendor: {asset.vendor}</p> : null}
            {asset.purchaseDate ? <p>Purchased: {formatUtcDate(asset.purchaseDate)}</p> : null}
            {asset.purchaseCostMinor !== null && asset.purchaseCurrency ? (
              <p>Cost: {formatMinor(asset.purchaseCostMinor, asset.purchaseCurrency)}</p>
            ) : null}
            {asset.warrantyExpiresAt ? <p>Warranty ends: {formatUtcDate(asset.warrantyExpiresAt)}</p> : null}
            {asset.notes ? <p>Notes: {asset.notes}</p> : null}
            {asset.customFields.length > 0 ? (
              <ul>
                {asset.customFields.map((field) => (
                  <li key={field.key}>
                    {field.key}: {readCustomValue(field.valueJson)}
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="text-muted-foreground">
              The QR code is the tag. The permanent id is the database id. The tag can change. A serial is optional.
            </p>
            {canTransfer ? (
              <EditAssetTagDialog
                open={editingTag}
                onOpenChange={setEditingTag}
                assetId={asset.id}
                currentTag={asset.assetTag}
              />
            ) : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Custody</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            {history === undefined ? (
              <p className="text-muted-foreground">Loading custody…</p>
            ) : asset.status === "assigned" && active ? (
              <form
                className="flex flex-col gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void returnToStock({ assetId: asset.id, returnCondition })
                    .then(() => toast.success("Returned to stock"))
                    .catch((error: unknown) => toast.error(readConvexError(error, "Return failed.")));
                }}
              >
                <p>
                  {active.assigneeName} holds this asset.
                  {active.handoffComplete ? " The acknowledgment is signed." : " The handoff is not complete until they sign."}
                  {active.returnRequestedAt ? " Offboarding asked for this return." : ""}
                </p>
                {active.emailDelivery ? <p className="text-muted-foreground">{EMAIL_LABELS[active.emailDelivery]}</p> : null}
                <Field>
                  <FieldLabel htmlFor="return-condition">Condition on return</FieldLabel>
                  <OptionSelect
                    id="return-condition"
                    value={returnCondition}
                    onValueChange={(value) => setReturnCondition(value as (typeof ASSET_CONDITIONS)[number])}
                    options={ASSET_CONDITIONS.map((condition) => ({
                      value: condition,
                      label: ASSET_CONDITION_LABELS[condition],
                    }))}
                  />
                </Field>
                <Button type="submit" variant="outline" disabled={!canAssign}>
                  Confirm return to stock
                </Button>
              </form>
            ) : (
              <form
                className="flex flex-col gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const acceptIntuneSuggestion = Boolean(suggestedUserId && assigneeId === suggestedUserId);
                  void assign({
                    assetId: asset.id,
                    assigneeId: assigneeId as never,
                    ...(acceptIntuneSuggestion ? { acceptIntuneSuggestion: true } : {}),
                  })
                    .then(() => toast.success("Assignment requested. The handoff stays open until they sign."))
                    .catch((error: unknown) => toast.error(readConvexError(error, "Assign failed.")));
                }}
              >
                {suggestion?.suggestion ? (
                  <p>
                    Intune primary user: {suggestion.suggestion.displayName ?? suggestion.suggestion.userPrincipalName}
                    {suggestion.suggestion.matched
                      ? ". Submitting that person confirms the suggestion. It is not assigned until you submit."
                      : ". No directory person matches that account, so Intune will not create one."}
                    {suggestion.suggestion.sourceAbsent ? " The source device is currently absent." : ""}
                  </p>
                ) : (
                  <p className="text-muted-foreground">No Intune primary user is linked to this asset.</p>
                )}
                <Field>
                  <FieldLabel htmlFor="assignee">Assignee</FieldLabel>
                  <OptionSelect
                    id="assignee"
                    value={assigneeId}
                    placeholder="Select a person"
                    onValueChange={(value) => {
                      setTouchedAssignee(true);
                      setAssigneeId(value);
                    }}
                    options={(people?.people ?? [])
                      .filter((person) => person.lifecycle === "active")
                      .map((person) => ({ value: person.id, label: person.displayName }))}
                  />
                </Field>
                <Button type="submit" disabled={!canAssign || !assigneeId || asset.isArchived}>
                  {suggestedUserId && assigneeId === suggestedUserId
                    ? "Confirm Intune user and request acknowledgment"
                    : "Assign and request acknowledgment"}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
        {canTransfer ? (
          <AssetTransferForm
            key={asset.locationId ?? "unassigned"}
            assetId={asset.id}
            locationId={asset.locationId}
            locationName={asset.locationName}
            assigned={asset.status === "assigned"}
            archived={asset.isArchived}
          />
        ) : null}
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Assignment history</CardTitle>
            </CardHeader>
            <CardContent>
              {(history?.assignments ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">No assignments yet. A return stays in this list.</p>
              ) : (
                <ul className="flex flex-col gap-2 text-sm">
                  {(history?.assignments ?? []).map((row) => (
                    <li key={row.id} className="flex flex-col gap-1 border-b pb-2">
                      <span>
                        {row.assigneeName} · {row.status}
                        {row.suggestedFromIntune ? " · Intune suggestion confirmed" : ""}
                        {row.handoffComplete ? " · signed" : " · unsigned"}
                      </span>
                      <span className="text-muted-foreground">
                        Assigned {new Date(row.assignedAt).toLocaleString()}
                        {row.returnedAt ? ` · Returned ${new Date(row.returnedAt).toLocaleString()}` : ""}
                        {row.returnCondition ? ` · ${ASSET_CONDITION_LABELS[row.returnCondition]}` : ""}
                        {row.signerName ? ` · ${row.signerName}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          {canDelete ? (
            <DeleteAssetCard
              assetTag={asset.assetTag}
              name={asset.name}
              assigned={asset.status === "assigned" || active !== null}
              enabled={asset.hardDeleteEnabled}
              discoverySources={asset.discoverySources}
              onDelete={async () => {
                flushSync(() => setDeleting(true));
                try {
                  const result = await purge({ assetId: asset.id });
                  toast.success(
                    result.discoveryReturned > 0
                      ? `${result.assetTag} deleted. Its device is back in Discovery for review.`
                      : `${result.assetTag} deleted.`,
                  );
                  void navigate({ to: "/assets" });
                } catch (error) {
                  setDeleting(false);
                  toast.error(readConvexError(error, "Delete failed."));
                }
              }}
            />
          ) : null}
        </div>
        {canReadSupport ? (
          <aside className="flex flex-col gap-3">
            <Card>
              <CardHeader>
                <CardTitle>Freshdesk</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm">
                <p className="text-muted-foreground">
                  Ticket subject and status are Freshdesk data. Classification and replacement reviews are Nidus records.
                  {RELIABILITY_QUALIFYING_THRESHOLD} qualifying tickets in {RELIABILITY_WINDOW_DAYS} days open a review.
                  Archive and retire stay manual.
                </p>
                {support === undefined ? (
                  <p className="text-muted-foreground">Loading support history…</p>
                ) : (
                  <>
                    <p>
                      {support.live.qualifyingTicketCount} qualifying in the last {RELIABILITY_WINDOW_DAYS} days
                      {support.live.recurringIncidentCount > 0
                        ? ` · provisional recurring ${support.live.recurringClassification} × ${support.live.recurringIncidentCount}`
                        : ""}
                    </p>
                    {support.reviews.map((review) => (
                      <Badge key={review.id} variant={review.status === "open" ? "destructive" : "outline"}>
                        {RELIABILITY_STATUS_LABELS[review.status]}
                      </Badge>
                    ))}
                    {support.tickets.length === 0 ? (
                      <p className="text-muted-foreground">No linked Freshdesk tickets.</p>
                    ) : (
                      <ul className="flex flex-col gap-2">
                        {support.tickets.map((ticket) => (
                          <li key={ticket.id} className="rounded-md border p-2">
                            <p className="font-medium">{ticket.external.subject}</p>
                            <p className="font-mono text-xs text-muted-foreground">
                              {ticket.external.freshdeskTicketId} · {ticket.external.status}
                            </p>
                            <div className="mt-1 flex flex-wrap gap-1">
                              <Badge variant="outline">Freshdesk</Badge>
                              <Badge variant="secondary">{TICKET_CLASSIFICATION_LABELS[ticket.itam.classification]}</Badge>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                    <Link to="/support" className="text-sm underline">
                      Open support
                    </Link>
                  </>
                )}
              </CardContent>
            </Card>
          </aside>
        ) : null}
      </div>
    </div>
  );
}

function DeleteAssetCard({
  assetTag,
  name,
  assigned,
  enabled,
  discoverySources,
  onDelete,
}: {
  assetTag: string;
  name: string;
  assigned: boolean;
  enabled: boolean;
  discoverySources: string[];
  onDelete: () => Promise<void>;
}) {
  const sourceLabel = discoverySources.map((source) => (source === "intune" ? "Intune" : "Datto")).join(" and ");
  const blocked = !enabled
    ? "Permanent delete is off for this company (platform setting: Soft archive only). Archive the asset instead."
    : assigned
      ? "Return the asset to stock before deleting it."
      : null;
  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle>Delete asset</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p className="text-muted-foreground">
          Deleting removes the asset, its serials, photos, assignment history, transfers, and ticket links. The audit
          log keeps a record. Archive instead if you may need it again.
          {sourceLabel
            ? ` This asset is linked to ${sourceLabel}. If the device is still there, it returns to Discovery for review.`
            : ""}
        </p>
        {blocked ? <p className="text-muted-foreground">{blocked}</p> : null}
        <div>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="destructive" disabled={blocked !== null}>
                Delete permanently
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  Delete {assetTag} {name}?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  This cannot be undone. The asset, its serials, photos, assignment and transfer history, and ticket
                  links are removed. The audit log keeps who deleted it.
                  {sourceLabel
                    ? ` The ${sourceLabel} device is unlinked and goes back to Discovery as pending review. It is not recreated automatically.`
                    : ""}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={() => void onDelete()}>
                  Delete permanently
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </CardContent>
    </Card>
  );
}

function formatUtcDate(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

function readCustomValue(valueJson: string) {
  try {
    const parsed = JSON.parse(valueJson) as unknown;
    if (typeof parsed === "boolean") {
      return parsed ? "Yes" : "No";
    }
    if (parsed === null || parsed === undefined) {
      return "";
    }
    return String(parsed);
  } catch {
    return valueJson;
  }
}
