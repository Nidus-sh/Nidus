import { Row } from "@expo/ui";
import { ActionRow, Field, Note, Section, SectionFooter } from "./ui";

export type ExtraRow = { label: string; value: string };

/** Free-form name/value fields on a record (up to 20). `onRemove` remounts the rows. */
export function ExtraFieldsEditor({ rows, onChange, onRemove }: { rows: ExtraRow[]; onChange: (rows: ExtraRow[]) => void; onRemove?: () => void }) {
  return (
    <Section title="Custom fields">
      {rows.map((row, index) => (
        <Row key={index} spacing={8} alignment="center">
          <Field placeholder="Name" defaultValue={row.label} onChangeText={(label) => onChange(rows.map((r, i) => (i === index ? { ...r, label } : r)))} />
          <Field placeholder="Value" defaultValue={row.value} onChangeText={(value) => onChange(rows.map((r, i) => (i === index ? { ...r, value } : r)))} />
          <ActionRow
            icon="remove"
            label=""
            destructive
            onPress={() => {
              onChange(rows.filter((_, i) => i !== index));
              onRemove?.();
            }}
          />
        </Row>
      ))}
      {rows.length < 20 ? <ActionRow icon="add" label="Add custom field" onPress={() => onChange([...rows, { label: "", value: "" }])} /> : null}
      <SectionFooter>
        <Note>Anything else worth noting on this record. Searchable.</Note>
      </SectionFooter>
    </Section>
  );
}

export function cleanExtras(rows: ExtraRow[]) {
  return rows.filter((row) => row.label.trim()).map((row) => ({ label: row.label.trim(), value: row.value.trim() }));
}
