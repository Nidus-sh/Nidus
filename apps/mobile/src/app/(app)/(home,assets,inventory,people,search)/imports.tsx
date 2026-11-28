import { api } from "@itam/convex/api";
import { Picker } from "@expo/ui";
import { useConvex } from "convex/react";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { Stack } from "expo-router";
import { useState } from "react";
import { ActionRow, ErrorNote, FormScreen, InfoRow, NavRow, Note, PrimaryButton, Section, SectionFooter } from "~/components/ui";
import { errorMessage, useLive } from "~/lib/data";
import { formatDate, whole } from "~/lib/format";
import { useSession } from "~/lib/session";
import { useTheme } from "~/lib/theme";

export { RouteError as ErrorBoundary } from "~/components/ui";

type Preview = {
  ok: boolean;
  rowCount: number;
  created: number;
  updated: number;
  unchanged: number;
  issues: { message: string; row?: number | null; column?: string | null }[];
  issuesCapped: boolean;
  rows: { key: string; action: string; changes: string[] }[];
};

/** Asset or stock CSV import: dry run first, then all rows go in together or none do. */
export default function ImportScreen() {
  const theme = useTheme();
  const convex = useConvex();
  const { can } = useSession();
  const [kind, setKind] = useState<"assets" | "stock">(can("assets.write") ? "assets" : "stock");
  const [csv, setCsv] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recent = useLive(api.imports.recent, { kind });

  async function choose() {
    const result = await DocumentPicker.getDocumentAsync({ type: ["text/csv", "text/comma-separated-values", "text/plain"], copyToCacheDirectory: true });
    if (result.canceled) return;
    const picked = result.assets[0];
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const text = await new File(picked.uri).text();
      setCsv(text);
      setFileName(picked.name);
      const query = kind === "assets" ? api.imports.previewAssets : api.imports.previewStock;
      setPreview((await convex.query(query, { csv: text, fileName: picked.name })) as Preview);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!csv) return;
    setBusy(true);
    setError(null);
    try {
      const mutation = kind === "assets" ? api.imports.commitAssets : api.imports.commitStock;
      const result = (await convex.mutation(mutation, { csv, fileName })) as Preview;
      if (result.ok) {
        setDone(`Imported: ${whole(result.created)} new, ${whole(result.updated)} updated.`);
        setPreview(null);
        setCsv(null);
      } else {
        setPreview(result);
      }
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Stack.Screen options={{ title: "Import CSV" }} />
      <FormScreen>
        <Section>
          <Picker
            selectedValue={kind}
            onValueChange={(value) => {
              setKind(value as "assets" | "stock");
              setPreview(null);
              setCsv(null);
            }}
          >
            {can("assets.write") ? <Picker.Item label="Assets" value="assets" /> : null}
            {can("inventory.write") ? <Picker.Item label="Stock" value="stock" /> : null}
          </Picker>
          <ActionRow icon="upload" label={busy ? "Reading…" : csv ? "Choose another file" : "Choose CSV file"} disabled={busy} onPress={() => void choose()} />
          {csv ? <InfoRow label="File" value={fileName} /> : null}
          <SectionFooter>
            <Note>
              {kind === "stock"
                ? "Columns: sku, name, unit, description, category, reorder_point, location, quantity. Rows match on SKU; quantity sets on-hand at that location."
                : "Columns: asset_tag, name, category, status, condition, location, make, model, serial, additional_serials, purchase_date, purchase_cost, currency, vendor, warranty_expires, notes, plus category field keys. Rows match on asset tag."}
            </Note>
          </SectionFooter>
        </Section>
        <ErrorNote message={error} />
        {done ? (
          <Section>
            <NavRow icon="checkCircle" iconColor={theme.success} title={done} />
          </Section>
        ) : null}
        {preview ? (
          <>
            <Section title="Dry run">
              <InfoRow label="Rows" value={whole(preview.rowCount)} />
              <InfoRow label="New" value={whole(preview.created)} />
              <InfoRow label="Updated" value={whole(preview.updated)} />
              <InfoRow label="Unchanged" value={whole(preview.unchanged)} />
            </Section>
            {preview.issues.length ? (
              <Section title="Fix these first">
                {preview.issues.map((issue: Preview["issues"][number], index: number) => (
                  <NavRow
                    key={index}
                    icon="warning"
                    iconColor={theme.danger}
                    title={issue.message}
                    subtitle={[issue.row != null ? `Row ${whole(issue.row)}` : null, issue.column].filter(Boolean).join(" · ") || undefined}
                  />
                ))}
                {preview.issuesCapped ? <Note>More issues not shown.</Note> : null}
              </Section>
            ) : null}
            <Section title="Changes">
              {preview.rows
                .filter((row: Preview["rows"][number]) => row.action !== "unchanged")
                .slice(0, 100)
                .map((row: Preview["rows"][number]) => (
                  <NavRow key={row.key} title={row.key} subtitle={row.changes.join(", ") || undefined} value={row.action.charAt(0).toUpperCase() + row.action.slice(1)} />
                ))}
            </Section>
            <Section>
              <PrimaryButton label={`Import ${whole(preview.rowCount)} rows`} disabled={!preview.ok || busy} onPress={() => void commit()} />
              <SectionFooter>
                <Note>All rows go in together, or none do.</Note>
              </SectionFooter>
            </Section>
          </>
        ) : null}
        {recent.data && recent.data.runs.length ? (
          <Section title="Recent imports">
            {recent.data.runs.map((row) => (
              <NavRow
                key={row.id}
                title={row.fileName ?? "Import"}
                subtitle={`${whole(row.created)} new · ${whole(row.updated)} updated · by ${row.actorName}`}
                value={formatDate(row.createdAt)}
              />
            ))}
          </Section>
        ) : null}
      </FormScreen>
    </>
  );
}
