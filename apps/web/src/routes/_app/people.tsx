import { api } from "@itam/convex/api";
import { createFileRoute, Link, Outlet, useMatch } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { DirectoryPeopleList } from "~/components/directory-people-list";
import { Badge } from "~/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";

export const Route = createFileRoute("/_app/people")({
  component: PeoplePage,
});

const LIFECYCLE_LABELS = {
  active: "Active",
  offboarding: "Offboarding",
  offboarded: "Offboarded",
} as const;

function PeoplePage() {
  const detail = useMatch({ from: "/_app/people/$userId", shouldThrow: false });
  const directoryDetail = useMatch({ from: "/_app/people/directory/$personId", shouldThrow: false });
  const facets = useQuery(api.directory.facets, {});
  if (detail || directoryDetail) {
    return <Outlet />;
  }
  if (facets === undefined) {
    return <p className="text-sm text-muted-foreground">Loading people…</p>;
  }
  // Companies with a synced Entra directory get the full directory; others keep the account list.
  if (facets.hasDirectory) {
    return <DirectoryPeopleList facets={facets} />;
  }
  return <PeopleList />;
}

function PeopleList() {
  const people = useQuery(api.people.list, {});
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">People</h1>
        <p className="text-sm text-muted-foreground">
          People in this company. Email is stored and never authorizes a request on its own; a role does.
          Manage sign-in passwords and direct roles under Administration → Users.
        </p>
      </div>
      {people === undefined ? (
        <p className="text-sm text-muted-foreground">Loading people…</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Department</TableHead>
              <TableHead>Lifecycle</TableHead>
              <TableHead>Current assets</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {people.people.map((person) => (
              <TableRow key={person.id}>
                <TableCell>
                  <Link to="/people/$userId" params={{ userId: person.id }} className="underline">
                    {person.displayName}
                  </Link>
                </TableCell>
                <TableCell>{person.email ?? person.userPrincipalName ?? "—"}</TableCell>
                <TableCell>{person.department ?? "—"}</TableCell>
                <TableCell>
                  <Badge variant="outline">{LIFECYCLE_LABELS[person.lifecycle]}</Badge>
                </TableCell>
                <TableCell>
                  {person.activeAssignmentCount}
                  {person.returnRequestedCount > 0 ? ` · ${person.returnRequestedCount} flagged` : ""}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
