import { api } from "@itam/convex/api";
import { LOCATION_KINDS, LOCATION_KIND_LABELS, locationLabelPayload, readConvexError, type LocationKind } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { ChevronRight, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { OptionSelect } from "~/components/option-select";
import {
  FilterSelect,
  Page,
  PageHeader,
  SearchInput,
  StatGrid,
  StatTile,
  TableFrame,
  TableMessage,
  Toolbar,
  clickableRow,
} from "~/components/page-kit";
import { PrintLabelButton } from "~/components/print-label";
import { ScanLabel } from "~/components/scan-label";
import { ToneBadge } from "~/components/status-badges";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "~/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";

export const Route = createFileRoute("/_app/locations")({
  component: LocationsPage,
});

type LocationRow = {
  id: string;
  name: string;
  code: string | null;
  kind: LocationKind;
  parentId: string | null;
  path: string;
};

/** Parents before children, each with its depth and the chain of names above it. */
function treeOrder(rows: LocationRow[]) {
  const byParent = new Map<string | null, LocationRow[]>();
  const ids = new Set(rows.map((row) => row.id));
  for (const row of rows) {
    const parent = row.parentId && ids.has(row.parentId) ? row.parentId : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), row]);
  }
  const out: Array<LocationRow & { depth: number; trail: string[] }> = [];
  const walk = (parent: string | null, depth: number, trail: string[]) => {
    for (const row of (byParent.get(parent) ?? []).sort((a, b) => a.name.localeCompare(b.name))) {
      out.push({ ...row, depth, trail });
      walk(row.id, depth + 1, [...trail, row.name]);
    }
  };
  walk(null, 0, []);
  return out;
}

function LocationsPage() {
  const locations = useQuery(api.locations.list, {});
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<LocationKind | "">("");
  const tree = useMemo(() => treeOrder(locations?.locations ?? []), [locations]);
  const term = search.trim().toLowerCase();
  const filtering = Boolean(term || kind);
  const visible = tree
    .filter((row) => !kind || row.kind === kind)
    .filter((row) => !term || row.name.toLowerCase().includes(term) || (row.code ?? "").toLowerCase().includes(term));
  const count = (value: LocationKind) => tree.filter((row) => row.kind === value).length;
  const withoutCode = tree.filter((row) => !row.code).length;
  const current = tree.find((row) => row.id === selected) ?? null;
  const labels = tree.flatMap((row) => (row.code ? [{ payload: locationLabelPayload(row.code), name: row.name }] : []));
  const pick = (value: LocationKind) => setKind((now) => (now === value ? "" : value));

  return (
    <Page>
      <PageHeader
        title="Locations"
        description="Offices, rooms, shelves, and bins. Scan a label as LOC: followed by its code."
        actions={
          <>
            {labels.length > 0 ? <PrintLabelButton label="Print all labels" labels={labels} /> : null}
            <Button type="button" onClick={() => setCreating(true)}>
              <Plus />
              New location
            </Button>
          </>
        }
      />

      <StatGrid>
        <StatTile label="Locations" value={locations ? tree.length : null} onClick={() => setKind("")} active={kind === ""} />
        <StatTile label="Offices" value={locations ? count("office") : null} onClick={() => pick("office")} active={kind === "office"} />
        <StatTile label="Rooms" value={locations ? count("room") : null} onClick={() => pick("room")} active={kind === "room"} />
        <StatTile
          label="Without a code"
          value={locations ? withoutCode : null}
          hint="No printable label"
          tone={withoutCode > 0 ? "warn" : undefined}
        />
      </StatGrid>

      <div className="flex flex-col gap-3">
        <Toolbar>
          <SearchInput value={search} onChange={setSearch} placeholder="Search name or code" />
          <FilterSelect
            ariaLabel="Kind"
            value={kind}
            onValueChange={(value) => setKind(value as LocationKind | "")}
            options={[{ value: "", label: "Any kind" }, ...LOCATION_KINDS.map((value) => ({ value, label: LOCATION_KIND_LABELS[value] }))]}
          />
        </Toolbar>
        <TableFrame>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Location</TableHead>
                <TableHead>Code</TableHead>
                <TableHead className="hidden sm:table-cell">Kind</TableHead>
                <TableHead className="w-8" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {locations === undefined ? (
                <TableMessage colSpan={4}>Loading locations…</TableMessage>
              ) : visible.length === 0 ? (
                <TableMessage colSpan={4}>
                  {tree.length === 0 ? "No locations yet. Add an office to start." : "No location matches these filters."}
                </TableMessage>
              ) : (
                visible.map((row) => (
                  <TableRow key={row.id} {...clickableRow(() => setSelected(row.id))}>
                    <TableCell>
                      <div
                        className="flex min-w-0 flex-col"
                        style={filtering ? undefined : { paddingLeft: `${row.depth * 1.25}rem` }}
                      >
                        <span className={row.depth === 0 ? "font-medium" : ""}>{row.name}</span>
                        {filtering && row.trail.length > 0 ? (
                          <span className="truncate text-xs text-muted-foreground">{row.trail.join(" / ")}</span>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{row.code ?? <span className="text-muted-foreground">—</span>}</TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <ToneBadge tone={row.kind === "office" ? "info" : "neutral"}>{LOCATION_KIND_LABELS[row.kind]}</ToneBadge>
                    </TableCell>
                    <TableCell>
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableFrame>
      </div>

      <Sheet open={current !== null} onOpenChange={(open) => (open ? null : setSelected(null))}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {current ? (
            <>
              <SheetHeader className="border-b">
                <p className="font-mono text-xs text-muted-foreground">{current.code ?? "No code"}</p>
                <SheetTitle className="text-lg">{current.name}</SheetTitle>
                <SheetDescription>
                  {LOCATION_KIND_LABELS[current.kind]}
                  {current.trail.length > 0 ? ` in ${current.trail.join(" / ")}` : ""}
                </SheetDescription>
              </SheetHeader>
              <div className="flex flex-col gap-4 p-4">
                {current.code ? (
                  <>
                    <ScanLabel title="Location label" payload={locationLabelPayload(current.code)} />
                    <div>
                      <PrintLabelButton labels={[{ payload: locationLabelPayload(current.code), name: current.name }]} />
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">This location has no code, so it has no label to scan or print.</p>
                )}
                {tree.some((row) => row.parentId === current.id) ? (
                  <div className="flex flex-col gap-2">
                    <h3 className="text-sm font-medium">Inside</h3>
                    <ul className="divide-y rounded-lg border text-sm">
                      {tree
                        .filter((row) => row.parentId === current.id)
                        .map((row) => (
                          <li key={row.id}>
                            <button
                              type="button"
                              className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-accent/50"
                              onClick={() => setSelected(row.id)}
                            >
                              <span>{row.name}</span>
                              <span className="text-xs text-muted-foreground">{LOCATION_KIND_LABELS[row.kind]}</span>
                            </button>
                          </li>
                        ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New location</DialogTitle>
            <DialogDescription>Codes are unique in this company. Nest a room, shelf, or bin under its parent.</DialogDescription>
          </DialogHeader>
          <CreateLocationForm locations={tree} onCreated={() => setCreating(false)} />
        </DialogContent>
      </Dialog>
    </Page>
  );
}

function CreateLocationForm({
  locations,
  onCreated,
}: {
  locations: Array<LocationRow & { depth: number; trail: string[] }>;
  onCreated: () => void;
}) {
  const create = useMutation(api.locations.create);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [parentId, setParentId] = useState("");
  const [kind, setKind] = useState<LocationKind>("room");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void create({
          name,
          kind,
          ...(code.trim() ? { code } : {}),
          ...(parentId ? { parentId: parentId as never } : {}),
        })
          .then(() => {
            toast.success("Location created");
            onCreated();
          })
          .catch((error: unknown) => toast.error(readConvexError(error, "Could not create the location.")))
          .finally(() => setBusy(false));
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
        <Field>
          <FieldLabel htmlFor="location-name">Name</FieldLabel>
          <Input id="location-name" value={name} onChange={(event) => setName(event.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="location-code">Code</FieldLabel>
          <Input
            id="location-code"
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            placeholder="CHI-4A"
          />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="location-kind">Kind</FieldLabel>
          <OptionSelect
            id="location-kind"
            value={kind}
            onValueChange={(value) => setKind(value as LocationKind)}
            options={LOCATION_KINDS.map((value) => ({ value, label: LOCATION_KIND_LABELS[value] }))}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="location-parent">Inside</FieldLabel>
          <OptionSelect
            id="location-parent"
            value={parentId}
            onValueChange={setParentId}
            placeholder="Top level"
            options={[
              { value: "", label: "Top level" },
              ...locations.map((location) => ({
                value: location.id,
                label: [...location.trail, location.name].join(" / "),
              })),
            ]}
          />
        </Field>
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={busy}>
          Create location
        </Button>
      </div>
    </form>
  );
}
