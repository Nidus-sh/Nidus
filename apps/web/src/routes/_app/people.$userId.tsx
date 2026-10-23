import { api } from "@itam/convex/api";
import { ASSET_CONDITION_LABELS, type PersonLifecycle, readConvexError } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";

export const Route = createFileRoute("/_app/people/$userId")({
  component: PersonPage,
});

function PersonPage() {
  const { userId } = Route.useParams();
  const access = useQuery(api.authz.getMyAccess, {});
  const profile = useQuery(api.people.get, { userId: userId as never });
  const setLifecycle = useMutation(api.people.setLifecycle);
  const canAssign = access?.permissions.includes("assets.assign") ?? false;

  if (profile === undefined) {
    return <p className="text-sm text-muted-foreground">Loading person…</p>;
  }

  function change(lifecycle: PersonLifecycle) {
    void setLifecycle({ userId: userId as never, lifecycle })
      .then(() => toast.success("Directory lifecycle updated. Assets were not retired."))
      .catch((error: unknown) => toast.error(readConvexError(error, "Could not update this person.")));
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link to="/people" className="text-sm text-muted-foreground underline">
          People
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{profile.person.displayName}</h1>
        <p className="text-sm text-muted-foreground">
          {profile.person.email ?? profile.person.userPrincipalName ?? "No email"} ·{" "}
          {profile.person.department ?? "No department"} · {profile.person.jobTitle ?? "No title"}
        </p>
        <Badge variant="outline" className="w-fit">
          {profile.person.lifecycle}
        </Badge>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Offboarding</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <p>
            Starting offboarding flags assigned assets for return. It does not retire, archive, or unassign them.
            Return each asset from its record.
          </p>
          {profile.currentAssets.length === 0 ? (
            <p className="text-muted-foreground">No assets are currently assigned.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {profile.currentAssets.map((row) => (
                <li key={row.assignmentId}>
                  <Link to="/assets/$assetId" params={{ assetId: row.assetId }} className="underline">
                    <span className="font-mono">{row.assetTag}</span> {row.assetName}
                  </Link>
                  {row.returnRequestedAt ? " · return requested" : ""}
                  {row.handoffComplete ? " · signed" : " · acknowledgment pending"}
                </li>
              ))}
            </ul>
          )}
          {canAssign ? (
            <div className="flex flex-wrap gap-2">
              {profile.person.lifecycle !== "offboarding" ? (
                <Button type="button" variant="outline" onClick={() => change("offboarding")}>
                  Start offboarding
                </Button>
              ) : null}
              {profile.person.lifecycle !== "offboarded" ? (
                <Button type="button" variant="outline" onClick={() => change("offboarded")}>
                  Mark offboarded
                </Button>
              ) : null}
              {profile.person.lifecycle !== "active" ? (
                <Button type="button" variant="outline" onClick={() => change("active")}>
                  Mark active again
                </Button>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Custody history</CardTitle>
        </CardHeader>
        <CardContent>
          {profile.history.length === 0 ? (
            <p className="text-sm text-muted-foreground">No assignment history.</p>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {profile.history.map((row) => (
                <li key={row.assignmentId}>
                  <Link to="/assets/$assetId" params={{ assetId: row.assetId }} className="font-mono underline">
                    {row.assetTag}
                  </Link>{" "}
                  {row.assetName} · {row.status}
                  {row.handoffComplete ? " · signed" : " · unsigned"}
                  {row.returnedAt ? ` · returned ${new Date(row.returnedAt).toLocaleString()}` : ""}
                  {row.returnCondition ? ` · ${ASSET_CONDITION_LABELS[row.returnCondition]}` : ""}
                  {row.suggestedFromIntune ? " · Intune suggestion confirmed" : ""}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
