import { validateCustomFields, type FieldSpec, type FieldType } from "@itam/shared";
import { CheckField } from "~/components/check-field";
import { OptionSelect } from "~/components/option-select";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

/** A category field as `api.categories.get` returns it. */
export type CategoryField = {
  key: string;
  label: string;
  fieldType: FieldType;
  required: boolean;
  allowedValues: string[];
  defaultJson: string | null;
  isArchived: boolean;
};

/** One input for a category field. `value` is the raw text the input shows. */
export function CustomFieldControl({
  field,
  value,
  onChange,
  idPrefix = "custom",
}: {
  field: CategoryField;
  value: string;
  onChange: (value: string) => void;
  idPrefix?: string;
}) {
  const id = `${idPrefix}-${field.key}`;
  const label = field.label;
  if (field.fieldType === "boolean") {
    return (
      <div className="md:col-span-2">
        <CheckField id={id} label={label} checked={value === "true"} onCheckedChange={(checked) => onChange(checked ? "true" : "false")} />
      </div>
    );
  }
  if (field.fieldType === "select") {
    return (
      <Field>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <OptionSelect
          id={id}
          value={value}
          onValueChange={onChange}
          placeholder="Select"
          options={[
            ...(field.required ? [] : [{ value: "", label: "None" }]),
            ...field.allowedValues.map((item) => ({ value: item, label: item })),
          ]}
        />
      </Field>
    );
  }
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type={field.fieldType === "number" ? "number" : field.fieldType === "date" ? "date" : "text"}
        value={value}
        required={field.required && field.fieldType !== "number"}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
      />
    </Field>
  );
}

/** The raw text for a field: what the person typed, else the field's default. */
export function shownValue(field: CategoryField, custom: Record<string, string>) {
  if (Object.prototype.hasOwnProperty.call(custom, field.key)) {
    return custom[field.key] ?? "";
  }
  return rawFromJson(field.fieldType, field.defaultJson);
}

/** Raw input text for a stored value (or a default), e.g. `"\"Dell\""` → `Dell`. */
export function rawFromJson(fieldType: FieldType, valueJson: string | null | undefined) {
  if (!valueJson) {
    return fieldType === "boolean" ? "false" : "";
  }
  try {
    const parsed = JSON.parse(valueJson) as unknown;
    if (typeof parsed === "string" || typeof parsed === "number") {
      return String(parsed);
    }
    if (typeof parsed === "boolean") {
      return parsed ? "true" : "false";
    }
  } catch {
    return "";
  }
  return "";
}

/** Raw values keyed by field, from an asset's stored custom fields. */
export function rawValuesFrom(fields: CategoryField[], stored: Array<{ key: string; valueJson: string }>) {
  const byKey = new Map(stored.map((row) => [row.key, row.valueJson]));
  const out: Record<string, string> = {};
  for (const field of fields) {
    if (byKey.has(field.key)) {
      out[field.key] = rawFromJson(field.fieldType, byKey.get(field.key));
    }
  }
  return out;
}

/** Turns raw input text into stored values, with the same checks as the server. */
export function buildCustomFields(fields: CategoryField[], custom: Record<string, string>) {
  const specs: FieldSpec[] = fields.map((field) => ({
    key: field.key,
    label: field.label,
    fieldType: field.fieldType,
    required: field.required,
    allowedValues: field.allowedValues,
    ...(field.defaultJson ? { defaultJson: field.defaultJson } : {}),
    isArchived: false,
  }));
  const drafts = [];
  for (const field of fields) {
    const touched = Object.prototype.hasOwnProperty.call(custom, field.key);
    const raw = touched ? (custom[field.key] ?? "") : rawFromJson(field.fieldType, field.defaultJson);
    if (field.fieldType === "boolean") {
      if (!touched && raw !== "true" && !field.required) {
        continue;
      }
      drafts.push({ key: field.key, valueJson: JSON.stringify(raw === "true") });
      continue;
    }
    if (raw.trim() === "") {
      continue;
    }
    if (field.fieldType === "number") {
      const parsed = Number(raw);
      if (!Number.isFinite(parsed)) {
        return { ok: false as const, error: `${field.label} must be a number.` };
      }
      drafts.push({ key: field.key, valueJson: JSON.stringify(parsed) });
      continue;
    }
    drafts.push({ key: field.key, valueJson: JSON.stringify(raw.trim()) });
  }
  return validateCustomFields(specs, drafts);
}

/** Whole minor units for a 2-decimal currency. Undefined when the text is not a valid amount. */
export function minorUnits(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) {
    return undefined;
  }
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return undefined;
  }
  const [major, fraction = ""] = trimmed.split(".");
  return Number(major) * 100 + Number(fraction.padEnd(2, "0"));
}

/** Text for a cost input from minor units, e.g. 129900 → "1299.00". */
export function majorText(minor: number | null) {
  if (minor === null) {
    return "";
  }
  return `${Math.floor(minor / 100)}.${String(minor % 100).padStart(2, "0")}`;
}

/** UTC midnight for a `yyyy-mm-dd` input. Undefined when blank or not a date. */
export function utcDateMs(iso: string) {
  if (!iso) {
    return undefined;
  }
  const ms = Date.parse(`${iso}T00:00:00.000Z`);
  return Number.isNaN(ms) ? undefined : ms;
}

/** `yyyy-mm-dd` for a date input from a stored UTC date. */
export function isoDate(ms: number | null) {
  return ms === null ? "" : new Date(ms).toISOString().slice(0, 10);
}
