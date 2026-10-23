import { api } from "@itam/convex/api";
import {
  RELIABILITY_QUALIFYING_THRESHOLD,
  RELIABILITY_STATUS_LABELS,
  RELIABILITY_WINDOW_DAYS,
  TICKET_CLASSIFICATION_LABELS,
  TICKET_CLASSIFICATIONS,
  readConvexError,
  type TicketClassification,
} from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";

export const Route = createFileRoute("/_app/support")({
  component: SupportPage,
});

function SupportPage() {
  const access = useQuery(api.authz.getMyAccess, {});
  const allowed = access?.permissions.includes("support.read") ?? false;
  const overview = useQuery(api.support.overview, allowed ? {} : "skip");
  const canWrite = access?.permissions.includes("support.write") ?? false;

  if (access === undefined || (allowed && overview === undefined)) {
    return <p className="text-sm text-muted-foreground">Loading support…</p>;
  }
  if (!allowed || !overview) {
    return (
      <Alert>
        <AlertTitle>Support is closed</AlertTitle>
        <AlertDescription>Linked Freshdesk tickets require the support read permission.</AlertDescription>
      </Alert>
    );
  }

  const openReviews = overview.reviews.filter((review) => review.status === "open");
  const decided = overview.reviews.filter((review) => review.status !== "open");

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Support</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          New Freshdesk tickets link by asset tag. {RELIABILITY_QUALIFYING_THRESHOLD} qualifying tickets in{" "}
          {RELIABILITY_WINDOW_DAYS} days open a replacement review. Archive and retire stay manual.
        </p>
      </div>
      {overview.sampleAllowed ? (
        <SampleCard tags={overview.fixtureTags} canWrite={canWrite} />
      ) : null}
      <ManualLink canWrite={canWrite} />
      <Card>
        <CardHeader>
          <CardTitle>Linked tickets</CardTitle>
          <CardDescription>
            Subject, status, and requester come from Freshdesk. Classification and the asset link are ITAM records.
            {overview.connector.enabled
              ? " Automatic import is on for tickets created after the connector was enabled."
              : " Automatic import is off until an admin enables Freshdesk."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {overview.tickets.length === 0 ? (
            <p className="text-sm text-muted-foreground">No Freshdesk tickets are stored for this company yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ticket</TableHead>
                  <TableHead>Assets</TableHead>
                  <TableHead>Classification</TableHead>
                  <TableHead>Opened</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {overview.tickets.map((ticket) => (
                  <TableRow key={ticket.id}>
                    <TableCell className="whitespace-normal">
                      <div className="flex flex-col gap-1">
                        <span className="font-medium">{ticket.external.subject}</span>
                        <span className="font-mono text-xs text-muted-foreground">
                          {ticket.external.freshdeskTicketId} · {ticket.external.status}
                        </span>
                        <div className="flex flex-wrap gap-1">
                          <Badge variant="outline">Freshdesk</Badge>
                          <Badge variant="secondary">{ticket.itam.origin === "manual" ? "ITAM link" : "New ticket"}</Badge>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {ticket.itam.links.length === 0 ? (
                        <span className="text-muted-foreground">
                          {ticket.itam.assetTagsSeen.length === 0
                            ? "No tag"
                            : `Unmatched ${ticket.itam.assetTagsSeen.join(", ")}`}
                        </span>
                      ) : (
                        <div className="flex flex-col gap-1">
                          {ticket.itam.links.map((link) => (
                            <Link
                              key={link.id}
                              to="/assets/$assetId"
                              params={{ assetId: link.assetId }}
                              className="font-mono text-sm underline"
                            >
                              {link.assetTag}
                            </Link>
                          ))}
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <ClassifyControl
                        ticketId={ticket.id}
                        classification={ticket.itam.classification}
                        canWrite={canWrite}
                      />
                    </TableCell>
                    <TableCell>{new Date(ticket.external.openedAt).toLocaleDateString()}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {overview.capped ? (
            <p className="mt-3 text-xs text-muted-foreground">Showing the latest {overview.tickets.length} tickets.</p>
          ) : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Replacement reviews</CardTitle>
          <CardDescription>
            A review opens at {RELIABILITY_QUALIFYING_THRESHOLD} qualifying tickets in a rolling{" "}
            {RELIABILITY_WINDOW_DAYS}-day window. Dismiss and recommend leave the asset in its current status.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {openReviews.length === 0 ? (
            <p className="text-sm text-muted-foreground">No open replacement reviews.</p>
          ) : (
            openReviews.map((review) => (
              <ReviewRow key={review.id} review={review} canWrite={canWrite} />
            ))
          )}
          {decided.length > 0 ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">Decisions</p>
              {decided.map((review) => (
                <ReviewRow key={review.id} review={review} canWrite={false} />
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Recurring-issue signal</CardTitle>
          <CardDescription>
            Provisional: three tickets in {RELIABILITY_WINDOW_DAYS} days that share a hardware, software, or access
            classification. This signal does not open a replacement review. The confirmed rule remains five qualifying
            tickets.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {overview.recurringSignals.length === 0 ? (
            <p className="text-sm text-muted-foreground">No provisional recurring signal under the five-ticket line.</p>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {overview.recurringSignals.map((signal) => (
                <li key={signal.assetId}>
                  <Link to="/assets/$assetId" params={{ assetId: signal.assetId }} className="font-mono underline">
                    {signal.assetTag}
                  </Link>{" "}
                  · {signal.recurringIncidentCount} {signal.recurringClassification} tickets ·{" "}
                  {signal.qualifyingTicketCount} qualifying
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function SampleCard({
  tags,
  canWrite,
}: {
  tags: { link: string; review: string; unknown: string };
  canWrite: boolean;
}) {
  const loadSample = useMutation(api.support.loadSample);
  const [pending, setPending] = useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Local Freshdesk sample</CardTitle>
        <CardDescription>
          Sample tickets use tags {tags.link}, {tags.review} (five recent tickets plus one older than 90 days), and{" "}
          {tags.unknown}. Create the first two assets to see a link and a replacement review. {tags.unknown} stays a
          ticket with no asset.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button
          type="button"
          disabled={!canWrite || pending}
          onClick={() => {
            setPending(true);
            void loadSample({})
              .then((stats) => {
                toast.success(
                  `Sample stored ${stats.inserted} tickets, linked ${stats.linked}, opened ${stats.reviewsOpened} reviews.`,
                );
              })
              .catch((error: unknown) => toast.error(readConvexError(error, "Sample tickets were rejected.")))
              .finally(() => setPending(false));
          }}
        >
          {pending ? "Loading…" : "Load sample tickets"}
        </Button>
      </CardContent>
    </Card>
  );
}

function ManualLink({ canWrite }: { canWrite: boolean }) {
  const linkManual = useMutation(api.support.linkManual);
  const [ticketId, setTicketId] = useState("");
  const [subject, setSubject] = useState("");
  const [assetTag, setAssetTag] = useState("");
  const [pending, setPending] = useState(false);
  if (!canWrite) {
    return null;
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Link a ticket</CardTitle>
        <CardDescription>
          A person can attach a Freshdesk ticket to an asset that already exists. The tag must match this company.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-3 md:grid-cols-4"
          onSubmit={(event) => {
            event.preventDefault();
            setPending(true);
            void linkManual({ freshdeskTicketId: ticketId, subject, assetTag })
              .then((result) => {
                setTicketId("");
                setSubject("");
                setAssetTag("");
                toast.success(result.linked ? "Ticket linked" : "Ticket was already linked");
              })
              .catch((error: unknown) => toast.error(readConvexError(error, "Ticket was not linked.")))
              .finally(() => setPending(false));
          }}
        >
          <Field>
            <FieldLabel htmlFor="manual-ticket">Freshdesk ticket id</FieldLabel>
            <Input id="manual-ticket" value={ticketId} onChange={(event) => setTicketId(event.target.value)} className="font-mono" />
          </Field>
          <Field>
            <FieldLabel htmlFor="manual-subject">Subject</FieldLabel>
            <Input id="manual-subject" value={subject} onChange={(event) => setSubject(event.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="manual-tag">Asset tag</FieldLabel>
            <Input id="manual-tag" value={assetTag} onChange={(event) => setAssetTag(event.target.value)} className="font-mono" />
          </Field>
          <div className="flex items-end">
            <Button type="submit" disabled={pending}>
              {pending ? "Linking…" : "Link ticket"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function ClassifyControl({
  ticketId,
  classification,
  canWrite,
}: {
  ticketId: string;
  classification: TicketClassification;
  canWrite: boolean;
}) {
  const classify = useMutation(api.support.classify);
  if (!canWrite) {
    return <span className="text-sm">{TICKET_CLASSIFICATION_LABELS[classification]}</span>;
  }
  return (
    <select
      aria-label="Issue classification"
      className="h-9 rounded-md border bg-transparent px-2 text-sm"
      value={classification}
      onChange={(event) => {
        const next = event.target.value as TicketClassification;
        void classify({ ticketId: ticketId as never, classification: next })
          .then(() => toast.success("Classification saved"))
          .catch((error: unknown) => toast.error(readConvexError(error, "Classification was rejected.")));
      }}
    >
      {TICKET_CLASSIFICATIONS.map((value) => (
        <option key={value} value={value}>
          {TICKET_CLASSIFICATION_LABELS[value]}
        </option>
      ))}
    </select>
  );
}

function ReviewRow({
  review,
  canWrite,
}: {
  review: {
    id: string;
    assetId: string;
    assetTag: string;
    assetName: string;
    status: "open" | "dismissed" | "replacement_recommended";
    qualifyingTicketCount: number;
    recurringIncidentCount: number;
    assetStatus: string;
    assetArchived: boolean;
  };
  canWrite: boolean;
}) {
  const dismiss = useMutation(api.support.dismissReview);
  const recommend = useMutation(api.support.recommendReplacement);
  return (
    <div className="flex flex-col gap-2 rounded-md border p-3 text-sm md:flex-row md:items-center md:justify-between">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/assets/$assetId" params={{ assetId: review.assetId }} className="font-mono underline">
            {review.assetTag}
          </Link>
          <span>{review.assetName}</span>
          <Badge variant={review.status === "open" ? "default" : "outline"}>
            {RELIABILITY_STATUS_LABELS[review.status]}
          </Badge>
        </div>
        <p className="text-muted-foreground">
          {review.qualifyingTicketCount} qualifying tickets
          {review.recurringIncidentCount > 0 ? ` · provisional recurring count ${review.recurringIncidentCount}` : ""}.
          Asset is {review.assetArchived ? "archived" : review.assetStatus}.
        </p>
      </div>
      {canWrite && review.status === "open" ? (
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void dismiss({ reviewId: review.id as never })
                .then(() => toast.success("Review dismissed"))
                .catch((error: unknown) => toast.error(readConvexError(error, "Review was not dismissed.")));
            }}
          >
            Dismiss
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              void recommend({ reviewId: review.id as never })
                .then(() => toast.success("Replacement recommended"))
                .catch((error: unknown) => toast.error(readConvexError(error, "Review was not updated.")));
            }}
          >
            Recommend replacement
          </Button>
        </div>
      ) : null}
    </div>
  );
}
