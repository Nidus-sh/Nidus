import { api } from "@itam/convex/api";
import {
  ASSET_CONDITIONS,
  ASSET_CONDITION_LABELS,
  ASSET_STATUSES,
  ASSET_STATUS_LABELS,
  readConvexError,
} from "@itam/shared";
import { createFileRoute, Link, Outlet, useMatch } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { Boxes } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { SectionPlaceholder } from "~/components/section-placeholder";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";

export const Route = createFileRoute("/_app/assets")({
  component: AssetsPage,
});

const editableStatuses = ASSET_STATUSES.filter((status) => status !== "assigned");

function AssetsPage() {
  const detail = useMatch({ from: "/_app/assets/$assetId", shouldThrow: false });
  if (detail) {
    return <Outlet />;
  }
  return <AssetsList />;
}

function AssetsList() {
  const access = useQuery(api.authz.getMyAccess, {});
  const [term, setTerm] = useState("");
  const [includeArchived, setIncludeArchived] = useState(false);
  const result = useQuery(api.assets.search, {
    query: term,
    includeArchived,
  });
  const canWrite = access?.permissions.includes("assets.write") ?? false;
  const canArchive = access?.permissions.includes("assets.archive") ?? false;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Assets</h1>
        <p className="text-sm text-muted-foreground">
          Official assets are created by a person in this company. Discovery can add one only after someone approves it.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field className="min-w-64 flex-1">
          <FieldLabel htmlFor="asset-search">Search tag, serial, or name</FieldLabel>
          <Input
            id="asset-search"
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder="LAPTOP-1"
          />
        </Field>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(event) => setIncludeArchived(event.target.checked)}
          />
          Include archived
        </label>
      </div>
      {canWrite ? <CreateAssetForm /> : null}
      {result === undefined ? (
        <p className="text-sm text-muted-foreground">Loading assets…</p>
      ) : result.assets.length === 0 ? (
        <SectionPlaceholder
          icon={Boxes}
          title="No matching assets"
          body="Create a tagged asset here. Serial numbers stay optional and are not the identity of the record."
        />
      ) : (
        <AssetTable assets={result.assets} canArchive={canArchive} capped={result.capped} />
      )}
    </div>
  );
}

function AssetTable({
  assets,
  canArchive,
  capped,
}: {
  assets: Array<{
    id: string;
    assetTag: string;
    name: string;
    categoryName: string;
    statusLabel: string;
    locationName: string | null;
    isArchived: boolean;
  }>;
  canArchive: boolean;
  capped: boolean;
}) {
  const archive = useMutation(api.assets.archive);
  return (
    <div className="flex flex-col gap-2">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Tag</TableHead>
            <TableHead>Name</TableHead>
            <TableHead>Category</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Location</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {assets.map((asset) => (
            <TableRow key={asset.id}>
              <TableCell className="font-mono text-xs">
                <Link to="/assets/$assetId" params={{ assetId: asset.id }} className="underline">
                  {asset.assetTag}
                </Link>
              </TableCell>
              <TableCell>{asset.name}</TableCell>
              <TableCell>{asset.categoryName}</TableCell>
              <TableCell>
                <Badge variant="outline">{asset.isArchived ? "Archived" : asset.statusLabel}</Badge>
              </TableCell>
              <TableCell>{asset.locationName ?? "—"}</TableCell>
              <TableCell>
                {canArchive && !asset.isArchived ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void archive({ assetId: asset.id as never })
                        .then(() => toast.success(`${asset.assetTag} archived`))
                        .catch((error: unknown) => toast.error(readConvexError(error, "Archive failed.")));
                    }}
                  >
                    Archive
                  </Button>
                ) : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {capped ? <p className="text-xs text-muted-foreground">Showing the first 50 assets.</p> : null}
    </div>
  );
}

function CreateAssetForm() {
  const categories = useQuery(api.categories.list, {});
  const locations = useQuery(api.locations.list, {});
  const create = useMutation(api.assets.create);
  const [assetTag, setAssetTag] = useState("");
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [serial, setSerial] = useState("");
  const [condition, setCondition] = useState<(typeof ASSET_CONDITIONS)[number]>("good");
  const [status, setStatus] = useState<(typeof editableStatuses)[number]>("in_stock");
  const [pending, setPending] = useState(false);
  const assetCategories = (categories?.categories ?? []).filter(
    (category) => !category.isArchived && category.kind !== "stock",
  );

  return (
    <form
      className="rounded-lg border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!categoryId) {
          toast.error("Choose a category first.");
          return;
        }
        setPending(true);
        void create({
          assetTag,
          name,
          categoryId: categoryId as never,
          condition,
          status,
          serials: serial.trim() ? [{ serialRaw: serial.trim(), isPrimary: true }] : [],
          customFields: [],
          ...(locationId ? { locationId: locationId as never } : {}),
        })
          .then(() => {
            setAssetTag("");
            setName("");
            setSerial("");
            toast.success("Asset created");
          })
          .catch((error: unknown) => toast.error(readConvexError(error, "Could not create the asset.")))
          .finally(() => setPending(false));
      }}
    >
      <FieldGroup className="grid gap-3 md:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="tag">Asset tag</FieldLabel>
          <Input id="tag" value={assetTag} onChange={(event) => setAssetTag(event.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="name">Name</FieldLabel>
          <Input id="name" value={name} onChange={(event) => setName(event.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="category">Category</FieldLabel>
          <select
            id="category"
            className="h-9 rounded-md border bg-transparent px-3 text-sm"
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
          >
            <option value="">Select</option>
            {assetCategories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </Field>
        <Field>
          <FieldLabel htmlFor="location">Location</FieldLabel>
          <select
            id="location"
            className="h-9 rounded-md border bg-transparent px-3 text-sm"
            value={locationId}
            onChange={(event) => setLocationId(event.target.value)}
          >
            <option value="">None</option>
            {(locations?.locations ?? []).map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </select>
        </Field>
        <Field>
          <FieldLabel htmlFor="serial">Serial (optional)</FieldLabel>
          <Input id="serial" value={serial} onChange={(event) => setSerial(event.target.value)} />
        </Field>
        <Field>
          <FieldLabel htmlFor="condition">Condition</FieldLabel>
          <select
            id="condition"
            className="h-9 rounded-md border bg-transparent px-3 text-sm"
            value={condition}
            onChange={(event) => setCondition(event.target.value as typeof condition)}
          >
            {ASSET_CONDITIONS.map((value) => (
              <option key={value} value={value}>
                {ASSET_CONDITION_LABELS[value]}
              </option>
            ))}
          </select>
        </Field>
        <Field>
          <FieldLabel htmlFor="status">Status</FieldLabel>
          <select
            id="status"
            className="h-9 rounded-md border bg-transparent px-3 text-sm"
            value={status}
            onChange={(event) => setStatus(event.target.value as typeof status)}
          >
            {editableStatuses.map((value) => (
              <option key={value} value={value}>
                {ASSET_STATUS_LABELS[value]}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex items-end">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Create asset"}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
