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
  readConvexError,
} from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AcknowledgmentSigner } from "~/components/acknowledgment-signer";
import { AssetPhotos } from "~/components/asset-photos";
import { OptionSelect } from "~/components/option-select";
import { AssetTransferForm } from "~/components/asset-transfer-form";
import { PrintLabelButton } from "~/components/print-label";
import { ScanLabel } from "~/components/scan-label";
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
  const asset = useQuery(api.assets.get, { assetId: assetId as never });
  const history = useQuery(api.custody.assignmentsForAsset, { assetId: assetId as never });
  const suggestion = useQuery(api.custody.intuneSuggestion, { assetId: assetId as never });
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
  const support = useQuery(api.support.forAsset, asset && canReadSupport ? { assetId: asset.id } : "skip");

  useEffect(() => {
    if (!touchedAssignee && suggestion?.suggestion?.userId) {
      setAssigneeId(suggestion.suggestion.userId);
    }
  }, [suggestion?.suggestion?.userId, touchedAssignee]);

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
          <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Record</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <p>Category: {asset.categoryName}</p>
            <p>Location: {asset.locationName ?? "—"}</p>
            <ScanLabel title="Asset label" payload={assetLabelPayload(asset.assetTag)} />
            <div>
              <PrintLabelButton labels={[{ payload: assetLabelPayload(asset.assetTag), name: asset.name }]} />
            </div>
            <p>Serials: {asset.serials.length === 0 ? "None" : asset.serials.map((serial) => serial.serialRaw).join(", ")}</p>
            <p className="text-muted-foreground">
              The permanent id is the database id. The tag can change. A serial is optional.
            </p>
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
