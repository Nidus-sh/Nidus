import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { createFileRoute, Link, Outlet, useMatch } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { Boxes, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { CheckField } from "~/components/check-field";
import { SectionPlaceholder } from "~/components/section-placeholder";
import { Badge } from "~/components/ui/badge";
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

export const Route = createFileRoute("/_app/assets")({
  component: AssetsPage,
});

function AssetsPage() {
  const detail = useMatch({ from: "/_app/assets/$assetId", shouldThrow: false });
  const creating = useMatch({ from: "/_app/assets/new", shouldThrow: false });
  if (detail || creating) {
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
        {canWrite ? (
          <Button asChild>
            <Link to="/assets/new">
              <Plus />
              New asset
            </Link>
          </Button>
        ) : null}
      </div>
      {result === undefined ? (
        <p className="text-sm text-muted-foreground">Loading assets…</p>
      ) : result.assets.length === 0 ? (
        <SectionPlaceholder
          icon={Boxes}
          title="No matching assets"
          body="Use New asset to add a tagged asset. Serial numbers stay optional and are not the identity of the record."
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

