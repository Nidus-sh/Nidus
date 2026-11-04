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
import { Boxes, Plus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { CheckField } from "~/components/check-field";
import { track } from "~/lib/analytics";
import { OptionSelect } from "~/components/option-select";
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
            type="search"
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder="LAPTOP-1"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
          />
        </Field>
        <CheckField
          id="assets-archived"
          label="Include archived"
          checked={includeArchived}
          onCheckedChange={setIncludeArchived}
        />
      </div>
      {canWrite ? <CollapsibleCreateForm /> : null}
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

/**
 * On phones the create form starts folded behind a "New asset" button so the
 * list is visible first; from `md` up it is always open.
 */
function CollapsibleCreateForm() {
  const [open, setOpen] = useState(false);
  return (
    <div className="grid gap-3">
      <Button
        type="button"
        variant={open ? "outline" : "default"}
        className="md:hidden"
        aria-expanded={open}
        aria-controls="create-asset-form"
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <X /> : <Plus />}
        {open ? "Close" : "New asset"}
      </Button>
      <div id="create-asset-form" className={open ? undefined : "max-md:hidden"}>
        <CreateAssetForm />
      </div>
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
            track("asset_created");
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
          <Input
            id="tag"
            value={assetTag}
            onChange={(event) => setAssetTag(event.target.value)}
            required
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="characters"
            spellCheck={false}
            enterKeyHint="next"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="name">Name</FieldLabel>
          <Input id="name" value={name} onChange={(event) => setName(event.target.value)} required autoComplete="off" enterKeyHint="next" />
        </Field>
        <Field>
          <FieldLabel htmlFor="category">Category</FieldLabel>
          <OptionSelect
            id="category"
            value={categoryId}
            onValueChange={setCategoryId}
            options={assetCategories.map((category) => ({ value: category.id, label: category.name }))}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="location">Location</FieldLabel>
          <OptionSelect
            id="location"
            value={locationId}
            onValueChange={setLocationId}
            placeholder="None"
            options={[
              { value: "", label: "None" },
              ...(locations?.locations ?? []).map((location) => ({ value: location.id, label: location.name })),
            ]}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="serial">Serial (optional)</FieldLabel>
          <Input
            id="serial"
            value={serial}
            onChange={(event) => setSerial(event.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="characters"
            spellCheck={false}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="condition">Condition</FieldLabel>
          <OptionSelect
            id="condition"
            value={condition}
            onValueChange={(value) => setCondition(value as typeof condition)}
            options={ASSET_CONDITIONS.map((value) => ({ value, label: ASSET_CONDITION_LABELS[value] }))}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="status">Status</FieldLabel>
          <OptionSelect
            id="status"
            value={status}
            onValueChange={(value) => setStatus(value as typeof status)}
            options={editableStatuses.map((value) => ({ value, label: ASSET_STATUS_LABELS[value] }))}
          />
        </Field>
        <div className="flex items-end">
          <Button type="submit" disabled={pending} className="max-md:w-full">
            {pending ? "Saving…" : "Create asset"}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
