import { NavRow, Note, Section } from "./ui";

type Line = { kind: string; name: string; assetTag?: string; sku?: string; serial?: string | null; quantity: number; unit?: string };

const lineCode = (line: Line) => line.assetTag ?? line.sku ?? "";
const quantityText = (line: Line) => (line.kind === "stock" ? `${Math.round(line.quantity).toLocaleString()} ${line.unit ?? ""}`.trim() : Math.round(line.quantity).toLocaleString());

/** What a receipt lists, with lines that changed since it was issued. */
export function ReceiptItems({ lines, changes, note }: { lines: Line[]; changes: { index: number; reason: string }[]; note?: string | null }) {
  return (
    <Section title={`Items (${lines.length})`}>
      {note ? <Note>{note}</Note> : null}
      {lines.map((line, index) => {
        const change = changes.find((row) => Math.round(row.index) === index);
        return (
          <NavRow
            key={index}
            title={line.name}
            subtitle={[line.serial ? `${lineCode(line)} · SN ${line.serial}` : lineCode(line), change ? `Changed: ${change.reason}` : null].filter(Boolean).join("\n")}
            value={quantityText(line)}
          />
        );
      })}
    </Section>
  );
}
