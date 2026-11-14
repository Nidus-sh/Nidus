import type { ExtraField, LocationKind } from "@itam/shared";

export type LocationRow = {
  id: string;
  name: string;
  code: string | null;
  kind: LocationKind;
  /** Custom name for kind "other", or null. */
  kindLabel?: string | null;
  /** What the kind reads as (the custom name for "other"). */
  kindName?: string;
  extraFields?: ExtraField[];
  /** Street address (#103), or null. */
  address?: string | null;
  parentId: string | null;
  path: string;
};

/** Parents before children, each with its depth and the chain of names above it. */
export function treeOrder(rows: LocationRow[]) {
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
