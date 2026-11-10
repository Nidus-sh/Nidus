import { validateMoney } from "@itam/shared";
import { majorText, minorUnits } from "~/components/category-fields";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

export type MoneyDraft = { amount: string; currency: string };

export function moneyDraft(minor: number | null | undefined, currency: string | null | undefined, fallbackCurrency = "USD"): MoneyDraft {
  return { amount: majorText(minor ?? null), currency: currency ?? (minor == null ? fallbackCurrency : "") };
}

/**
 * Reads an amount and currency pair. A blank amount is "no amount" (null).
 * `error` is set when the text is not a valid amount or the currency is wrong.
 */
export function readMoney(draft: MoneyDraft, label = "Amount"):
  | { ok: true; value: { minor: number; currency: string } | null }
  | { ok: false; error: string } {
  if (!draft.amount.trim()) {
    return { ok: true, value: null };
  }
  const minor = minorUnits(draft.amount);
  if (minor === undefined) {
    return { ok: false, error: `${label} must be a positive amount with up to two decimal places.` };
  }
  const error = validateMoney(minor, draft.currency);
  if (error) {
    return { ok: false, error: error.replace("Purchase cost", label) };
  }
  return { ok: true, value: { minor, currency: draft.currency.trim().toUpperCase() } };
}

/** Amount and 3-letter currency inputs side by side. */
export function MoneyFields({
  id,
  label,
  value,
  onChange,
  placeholder = "0.00",
}: {
  id: string;
  label: string;
  value: MoneyDraft;
  onChange: (next: MoneyDraft) => void;
  placeholder?: string;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
      <Field>
        <FieldLabel htmlFor={`${id}-amount`}>{label}</FieldLabel>
        <Input
          id={`${id}-amount`}
          inputMode="decimal"
          value={value.amount}
          placeholder={placeholder}
          autoComplete="off"
          onChange={(event) => onChange({ ...value, amount: event.target.value })}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-currency`}>Currency</FieldLabel>
        <Input
          id={`${id}-currency`}
          value={value.currency}
          placeholder="USD"
          maxLength={3}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          onChange={(event) => onChange({ ...value, currency: event.target.value.toUpperCase() })}
        />
      </Field>
    </div>
  );
}
