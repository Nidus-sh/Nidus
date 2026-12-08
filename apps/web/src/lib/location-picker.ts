export type LocationOption = {
  id: string;
  name: string;
  path?: string;
  parentId?: string | null;
  code?: string | null;
  kindName?: string;
  address?: string | null;
  /** Optional extra context shown in the secondary line (e.g. "5 on hand"). */
  detail?: string;
};

export type PreparedLocation = LocationOption & {
  /** Ancestor names from top to immediate parent, when parentId links are present. */
  trail: string[];
  /** Secondary line shown under the location name. */
  subtitle: string;
  /** Lowercased searchable text covering name, trail, path, code, kind, address, and detail. */
  searchText: string;
};

/**
 * Orders locations parents-before-children when `parentId` is present (otherwise
 * preserves caller order), computes each location's human-readable parent trail,
 * and builds its search text.
 */
export function prepareLocations(locations: readonly LocationOption[]): PreparedLocation[] {
  const hasHierarchy = locations.some((row) => row.parentId !== undefined);
  const byId = new Map(locations.map((row) => [row.id, row]));

  const ordered: Array<{ row: LocationOption; trail: string[] }> = [];
  if (hasHierarchy) {
    const byParent = new Map<string | null, LocationOption[]>();
    for (const row of locations) {
      const parent = row.parentId && byId.has(row.parentId) ? row.parentId : null;
      const list = byParent.get(parent);
      if (list) list.push(row);
      else byParent.set(parent, [row]);
    }
    const visited = new Set<string>();
    const walk = (parent: string | null, trail: string[]) => {
      const children = [...(byParent.get(parent) ?? [])].sort((a, b) => a.name.localeCompare(b.name));
      for (const row of children) {
        if (visited.has(row.id)) continue;
        visited.add(row.id);
        ordered.push({ row, trail });
        walk(row.id, [...trail, row.name]);
      }
    };
    walk(null, []);
    for (const row of locations) {
      if (!visited.has(row.id)) ordered.push({ row, trail: [] });
    }
  } else {
    for (const row of locations) {
      ordered.push({ row, trail: [] });
    }
  }

  return ordered.map(({ row, trail }) => {
    const trailText = trail.join(" / ");
    const locationContext = trailText || (row.path && row.path !== `/${row.name.toLowerCase()}` ? row.path : "");
    const subtitle = [locationContext, row.code, row.detail].filter(Boolean).join(" · ");
    const searchText = [row.name, trailText, row.path, row.code, row.kindName, row.address, row.detail]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return {
      ...row,
      trail,
      subtitle,
      searchText,
    };
  });
}

/** Multi-word case-insensitive match: every whitespace-separated token must appear. */
export function filterLocations(locations: readonly PreparedLocation[], query: string): PreparedLocation[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [...locations];
  return locations.filter((row) => tokens.every((token) => row.searchText.includes(token)));
}
