import {
  EXTRA_FIELD_LABEL_MAX,
  EXTRA_FIELD_VALUE_MAX,
  EXTRA_FIELDS_MAX,
  type ExtraField,
} from "@itam/shared";
import { Plus, X } from "lucide-react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";

/**
 * Free-form "name: value" rows for one record (asset, stock item, location).
 * Blank rows are dropped on save by `cleanExtraFields`.
 */
export function ExtraFieldsEditor({
  value,
  onChange,
  idPrefix,
  namePlaceholder = "Name, e.g. Desk",
  valuePlaceholder = "Value, e.g. 4B, top drawer",
  disabled = false,
}: {
  value: ExtraField[];
  onChange: (next: ExtraField[]) => void;
  idPrefix: string;
  namePlaceholder?: string;
  valuePlaceholder?: string;
  disabled?: boolean;
}) {
  const update = (index: number, patch: Partial<ExtraField>) =>
    onChange(value.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  const remove = (index: number) => onChange(value.filter((_, at) => at !== index));
  const full = value.length >= EXTRA_FIELDS_MAX;

  return (
    <div className="flex flex-col gap-2">
      {value.length === 0 ? <p className="text-sm text-muted-foreground">No custom fields yet.</p> : null}
      {value.map((row, index) => (
        <div key={index} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[12rem_minmax(0,1fr)_auto]">
          <Input
            id={`${idPrefix}-name-${index}`}
            aria-label={`Custom field ${index + 1} name`}
            value={row.label}
            maxLength={EXTRA_FIELD_LABEL_MAX}
            placeholder={namePlaceholder}
            disabled={disabled}
            autoComplete="off"
            onChange={(event) => update(index, { label: event.target.value })}
          />
          <Input
            id={`${idPrefix}-value-${index}`}
            aria-label={`Custom field ${index + 1} value`}
            className="col-start-1 row-start-2 sm:col-start-auto sm:row-start-auto"
            value={row.value}
            maxLength={EXTRA_FIELD_VALUE_MAX}
            placeholder={valuePlaceholder}
            disabled={disabled}
            autoComplete="off"
            onChange={(event) => update(index, { value: event.target.value })}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="col-start-2 row-span-2 row-start-1 self-center sm:col-start-auto sm:row-span-1 sm:row-start-auto"
            aria-label={`Remove ${row.label.trim() || `custom field ${index + 1}`}`}
            disabled={disabled}
            onClick={() => remove(index)}
          >
            <X />
          </Button>
        </div>
      ))}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || full}
          title={full ? `Up to ${EXTRA_FIELDS_MAX} custom fields.` : undefined}
          onClick={() => onChange([...value, { label: "", value: "" }])}
        >
          <Plus />
          Add field
        </Button>
      </div>
    </div>
  );
}

/** Detail rows for a record's custom fields, for `DetailList`. */
export function extraFieldRows(fields: ExtraField[]): Array<[string, string]> {
  return fields.map((field): [string, string] => [field.label, field.value || "—"]);
}
