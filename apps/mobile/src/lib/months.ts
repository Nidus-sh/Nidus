/** The first and last day (`YYYY-MM-DD`) of the month `back` months ago, and its label. */
export function monthRange(back: number) {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() - back, 1);
  const end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
  const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { from: day(start), to: day(end), label: start.toLocaleDateString(undefined, { month: "long", year: "numeric" }) };
}
