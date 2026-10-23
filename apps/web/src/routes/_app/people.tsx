import { api } from "@itam/convex/api";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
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

function PeoplePage() {
  const people = useQuery(api.people.list, {});
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">People</h1>
        <p className="text-sm text-muted-foreground">
          Directory profiles in this company. Email is stored and never authorizes a request.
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
            </TableRow>
          </TableHeader>
          <TableBody>
            {people.people.map((person) => (
              <TableRow key={person.id}>
                <TableCell>{person.displayName}</TableCell>
                <TableCell>{person.email ?? "—"}</TableCell>
                <TableCell>{person.department ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
