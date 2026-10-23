import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Field, FieldLabel } from "~/components/ui/field";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";

export const Route = createFileRoute("/_app/assets/$assetId")({
  component: AssetDetailPage,
});

function AssetDetailPage() {
  const { assetId } = Route.useParams();
  const access = useQuery(api.authz.getMyAccess, {});
  const asset = useQuery(api.assets.get, { assetId: assetId as never });
  const history = useQuery(api.custody.assignmentsForAsset, { assetId: assetId as never });
  const people = useQuery(
    api.people.list,
    access?.permissions.includes("people.read") ? {} : "skip",
  );
  const assign = useMutation(api.custody.assign);
  const returnToStock = useMutation(api.custody.returnToStock);
  const [assigneeId, setAssigneeId] = useState("");
  const canAssign = access?.permissions.includes("assets.assign") ?? false;

  if (asset === undefined) {
    return <p className="text-sm text-muted-foreground">Loading asset…</p>;
  }
  if (asset === null) {
    return <p className="text-sm text-muted-foreground">This asset was not found in your company.</p>;
  }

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
          {asset.sourceAbsentSince ? <Badge variant="outline">Missing from source</Badge> : null}
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Record</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <p>Category: {asset.categoryName}</p>
            <p>Location: {asset.locationName ?? "—"}</p>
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
            {asset.status === "assigned" ? (
              <Button
                type="button"
                variant="outline"
                disabled={!canAssign}
                onClick={() => {
                  void returnToStock({ assetId: asset.id })
                    .then(() => toast.success("Returned to stock"))
                    .catch((error: unknown) => toast.error(readConvexError(error, "Return failed.")));
                }}
              >
                Confirm return to stock
              </Button>
            ) : (
              <form
                className="flex flex-col gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void assign({ assetId: asset.id, assigneeId: assigneeId as never })
                    .then(() => toast.success("Assignment requested"))
                    .catch((error: unknown) => toast.error(readConvexError(error, "Assign failed.")));
                }}
              >
                <Field>
                  <FieldLabel htmlFor="assignee">Assignee</FieldLabel>
                  <select
                    id="assignee"
                    className="h-9 rounded-md border bg-transparent px-3 text-sm"
                    value={assigneeId}
                    onChange={(event) => setAssigneeId(event.target.value)}
                  >
                    <option value="">Select a person</option>
                    {(people?.people ?? []).map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.displayName}
                      </option>
                    ))}
                  </select>
                </Field>
                <Button type="submit" disabled={!canAssign || !assigneeId}>
                  Assign and request acknowledgment
                </Button>
              </form>
            )}
            <ul className="flex flex-col gap-1 text-muted-foreground">
              {(history?.assignments ?? []).map((row) => (
                <li key={row.id}>
                  {row.assigneeName} · {row.status}
                  {row.suggestedFromIntune ? " · suggested" : ""}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
