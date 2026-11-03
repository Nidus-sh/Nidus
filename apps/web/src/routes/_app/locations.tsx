import { api } from "@itam/convex/api";
import { LOCATION_KINDS, LOCATION_KIND_LABELS, locationLabelPayload, readConvexError } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { PrintLabelButton } from "~/components/print-label";
import { ScanLabel } from "~/components/scan-label";
import { OptionSelect } from "~/components/option-select";
import { Button } from "~/components/ui/button";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";

export const Route = createFileRoute("/_app/locations")({
  component: LocationsPage,
});

function LocationsPage() {
  const locations = useQuery(api.locations.list, {});
  const create = useMutation(api.locations.create);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [parentId, setParentId] = useState("");
  const [kind, setKind] = useState<(typeof LOCATION_KINDS)[number]>("room");

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Locations</h1>
        <p className="text-sm text-muted-foreground">
          Codes are unique in this company. Nest a room, shelf, or bin under its parent. Scan a label as LOC: followed by the code.
        </p>
      </div>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void create({
            name,
            kind,
            ...(code.trim() ? { code } : {}),
            ...(parentId ? { parentId: parentId as never } : {}),
          })
            .then(() => {
              setName("");
              setCode("");
              setParentId("");
              toast.success("Location created");
            })
            .catch((error: unknown) => toast.error(readConvexError(error, "Could not create the location.")));
        }}
      >
        <Field>
          <FieldLabel htmlFor="location-name">Name</FieldLabel>
          <Input id="location-name" value={name} onChange={(event) => setName(event.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="location-code">Code</FieldLabel>
          <Input id="location-code" value={code} onChange={(event) => setCode(event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="location-kind">Kind</FieldLabel>
          <OptionSelect
            id="location-kind"
            value={kind}
            onValueChange={(value) => setKind(value as typeof kind)}
            options={LOCATION_KINDS.map((value) => ({ value, label: LOCATION_KIND_LABELS[value] }))}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="location-parent">Parent</FieldLabel>
          <OptionSelect
            id="location-parent"
            value={parentId}
            onValueChange={setParentId}
            placeholder="None"
            options={[
              { value: "", label: "None" },
              ...(locations?.locations ?? []).map((location) => ({
                value: location.id,
                label: location.path,
              })),
            ]}
          />
        </Field>
        <Button type="submit">Add location</Button>
      </form>
      {locations === undefined ? (
        <p className="text-sm text-muted-foreground">Loading locations…</p>
      ) : (
        <div className="flex flex-col gap-3">
          <div>
            <PrintLabelButton
              label="Print all location labels"
              labels={locations.locations.flatMap((location) =>
                location.code ? [{ payload: locationLabelPayload(location.code), name: location.name }] : [],
              )}
            />
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Path</TableHead>
                <TableHead>Code</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead>Label</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {locations.locations.map((location) => (
                <TableRow key={location.id}>
                  <TableCell>{location.path}</TableCell>
                  <TableCell className="font-mono text-xs">{location.code ?? "—"}</TableCell>
                  <TableCell>{LOCATION_KIND_LABELS[location.kind]}</TableCell>
                  <TableCell>
                    {location.code ? (
                      <div className="flex flex-col items-start gap-2">
                        <ScanLabel title="Location label" payload={locationLabelPayload(location.code)} />
                        <PrintLabelButton
                          labels={[{ payload: locationLabelPayload(location.code), name: location.name }]}
                        />
                      </div>
                    ) : (
                      <span className="text-muted-foreground">Add a code to print a label.</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
