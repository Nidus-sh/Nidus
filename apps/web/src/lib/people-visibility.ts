/** People list visibility helpers (unlicensed hiding, CSV safety). */

/** Text for the "N hidden — show" control, or null when nothing is hidden. */
export function hiddenNotice(args: { unlicensedHidden: number; showHidden: boolean; searching: boolean }) {
  if (args.unlicensedHidden <= 0) return null;
  if (args.searching) return `Search includes ${args.unlicensedHidden} unlicensed ${args.unlicensedHidden === 1 ? "person" : "people"}`;
  if (args.showHidden) return `Showing ${args.unlicensedHidden} unlicensed`;
  return `${args.unlicensedHidden} unlicensed hidden`;
}

/** One CSV cell: spreadsheet formulas neutralized, then quoted. */
export function csvCell(value: unknown) {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}
