import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ConvexError } from "convex/values";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Input } from "~/components/ui/input";

export const Route = createFileRoute("/_app/people/directory/$personId")({
  component: DirectoryPersonPage,
});

type Field = "displayName" | "jobTitle" | "department" | "officeLocation" | "costCenter" | "managerEntraId";

const LABELS: Record<Field, string> = {
  displayName: "Name",
  jobTitle: "Job title",
  department: "Department",
  officeLocation: "Office",
  costCenter: "Cost center",
  managerEntraId: "Manager",
};

function errorText(error: unknown) {
  if (error instanceof ConvexError) {
    const data = error.data as { message?: string } | string;
    return typeof data === "string" ? data : (data.message ?? "Request failed.");
  }
  return "Request failed.";
}

function DirectoryPersonPage() {
  const { personId } = Route.useParams();
  const data = useQuery(api.directory.getPerson, { personId: personId as Id<"directoryPeople"> });
  if (data === undefined) return <p className="text-sm text-muted-foreground">Loading person…</p>;
  const { person, overrides, canEdit, editingEnabled, syncCostCenter, directReports } = data;
  const fields: Field[] = ["displayName", "jobTitle", "department", "officeLocation", ...(syncCostCenter ? (["costCenter"] as const) : []), "managerEntraId"];
  const current = (field: Field) => (field === "managerEntraId" ? (person.manager?.displayName ?? null) : (person[field] ?? null));

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Link to="/people" className="text-sm underline">
        ← People
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{person.displayName}</h1>
        <Badge variant={person.status === "active" ? "outline" : "secondary"}>{person.status}</Badge>
        {person.userType === "Guest" ? <Badge variant="outline">Guest</Badge> : null}
        {person.unlicensed ? <Badge variant="outline">Unlicensed</Badge> : null}
      </div>
      <p className="break-all text-sm text-muted-foreground">{person.mail ?? person.userPrincipalName}</p>
      {person.departedWithAssets > 0 ? (
        <Alert variant="destructive">
          <AlertTitle>Left the directory with assets</AlertTitle>
          <AlertDescription>
            {person.departedWithAssets} asset{person.departedWithAssets === 1 ? " is" : "s are"} still assigned. Recover them from
            the person's account page.
          </AlertDescription>
        </Alert>
      ) : null}
      {!editingEnabled ? (
        <p className="text-sm text-muted-foreground">Editing is turned off for this company. These fields follow the directory.</p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col divide-y">
          {fields.map((field) => (
            <FieldRow
              key={field}
              personId={person.id}
              field={field}
              value={current(field)}
              override={overrides[field]}
              canEdit={canEdit}
            />
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>From the directory</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
            {[
              ["Employee ID", person.employeeId],
              ["Company", person.companyName],
              ...(syncCostCenter ? [["Division", person.division]] : []),
              ["City", [person.city, person.country].filter(Boolean).join(", ") || null],
              ["Account", person.accountEnabled ? "Enabled" : "Disabled"],
              ["Last synced", new Date(person.lastSyncedAt).toLocaleString()],
              ["Direct reports", directReports.map((r) => r.displayName).join(", ") || null],
            ].map(([label, value]) => (
              <div key={label as string}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd>{value ?? "—"}</dd>
              </div>
            ))}
          </dl>
          {person.userId ? (
            <Link to="/people/$userId" params={{ userId: person.userId }} className="mt-3 inline-block text-sm underline">
              Assets and account →
            </Link>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

function FieldRow(props: {
  personId: Id<"directoryPeople">;
  field: Field;
  value: string | null;
  override?: { displayValue: string | null; directoryValue: string | null; editedBy: string | null; editedAt: number };
  canEdit: boolean;
}) {
  const edit = useMutation(api.directory.editPerson);
  const reset = useMutation(api.directory.resetField);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(props.value ?? "");
  const [managerSearch, setManagerSearch] = useState("");
  const isManager = props.field === "managerEntraId";
  const matches = useQuery(api.directory.searchPeople, isManager && editing && managerSearch.trim() ? { search: managerSearch } : "skip");

  const save = async (value: string) => {
    try {
      await edit({ personId: props.personId, field: props.field, value });
      setEditing(false);
      toast.success(`${LABELS[props.field]} saved.`);
    } catch (error) {
      toast.error(errorText(error));
    }
  };
  const onReset = async () => {
    try {
      await reset({ personId: props.personId, field: props.field });
      toast.success("Reset to the directory value.");
    } catch (error) {
      toast.error(errorText(error));
    }
  };

  return (
    <div className="flex flex-col gap-1 py-3 first:pt-0" data-testid={`field-${props.field}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs text-muted-foreground">{LABELS[props.field]}</div>
          {!editing ? <div className="text-sm">{props.value ?? "—"}</div> : null}
        </div>
        {props.canEdit && !editing ? (
          <Button size="sm" variant="ghost" onClick={() => { setDraft(props.value ?? ""); setEditing(true); }}>
            Edit
          </Button>
        ) : null}
      </div>
      {editing && !isManager ? (
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void save(draft); }}>
          <Input aria-label={LABELS[props.field]} value={draft} onChange={(event) => setDraft(event.target.value)} autoFocus />
          <Button type="submit" size="sm">Save</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
        </form>
      ) : null}
      {editing && isManager ? (
        <div className="flex flex-col gap-2">
          <div className="flex gap-2">
            <Input aria-label="Search for a manager" placeholder="Search by name" value={managerSearch} onChange={(event) => setManagerSearch(event.target.value)} autoFocus />
            <Button type="button" size="sm" variant="ghost" onClick={() => void save("")}>No manager</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
          {(matches ?? []).filter((m) => m.id !== props.personId).map((match) => (
            <Button key={match.id} type="button" size="sm" variant="outline" className="justify-start" onClick={() => void save(match.id)}>
              {match.displayName}
              {match.jobTitle ? <span className="text-muted-foreground"> · {match.jobTitle}</span> : null}
            </Button>
          ))}
        </div>
      ) : null}
      {props.override ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="secondary">Edited</Badge>
          <span>
            by {props.override.editedBy ?? "someone"} · {new Date(props.override.editedAt).toLocaleDateString()} · directory value:{" "}
            {props.override.directoryValue ?? "empty"}
          </span>
          {props.canEdit ? (
            <Button size="sm" variant="link" className="h-auto p-0 text-xs" onClick={() => void onReset()}>
              Reset to directory value
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
