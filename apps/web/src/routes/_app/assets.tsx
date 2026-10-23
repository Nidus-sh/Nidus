import { api } from "@itam/convex/api";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { Boxes } from "lucide-react";
import { SectionPlaceholder } from "~/components/section-placeholder";
import { Badge } from "~/components/ui/badge";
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
  const result = useQuery(api.assets.list, {});

  if (result === undefined) {
    return <p className="text-sm text-muted-foreground">Loading assets…</p>;
  }

  if (result.assets.length === 0) {
    return (
      <SectionPlaceholder
        icon={Boxes}
        title="No assets yet"
        body="Asset records are created by IT in the catalog milestone. A discovery source cannot create one, and a serial number is optional."
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Assets</h1>
        <p className="text-sm text-muted-foreground">
          Active tagged assets. Archived records stay out of this list.
        </p>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Tag</TableHead>
            <TableHead>Name</TableHead>
            <TableHead>Category</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Location</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {result.assets.map((asset) => (
            <TableRow key={asset.id}>
              <TableCell className="font-mono text-xs">{asset.assetTag}</TableCell>
              <TableCell>{asset.name}</TableCell>
              <TableCell>{asset.categoryName}</TableCell>
              <TableCell>
                <Badge variant="outline">{asset.statusLabel}</Badge>
              </TableCell>
              <TableCell>{asset.locationName ?? "—"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {result.capped ? (
        <p className="text-xs text-muted-foreground">Showing the first 50 assets.</p>
      ) : null}
    </div>
  );
}
