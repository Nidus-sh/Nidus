import type { FieldType } from "./model";

/** Longest asset tag (and so the longest asset QR payload). */
export const ASSET_TAG_MAX = 40;
const ASSET_TAG = /^[A-Z0-9][A-Z0-9._/-]{0,39}$/;
const SKU = /^[A-Z0-9][A-Z0-9._/-]{0,39}$/;
const FIELD_KEY = /^[a-z][a-z0-9_]{0,40}$/;
const CURRENCY = /^[A-Z]{3}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function canonicalAssetTag(raw: string) {
  const tag = raw.trim().toUpperCase().replace(/\s+/g, "-");
  return ASSET_TAG.test(tag) ? tag : null;
}

export function canonicalSku(raw: string) {
  const sku = raw.trim().toUpperCase().replace(/\s+/g, "-");
  return SKU.test(sku) ? sku : null;
}

export function slugifyName(name: string) {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "item";
}

export function buildSearchText(parts: Array<string | null | undefined>) {
  return parts
    .map((part) => part?.trim() ?? "")
    .filter((part) => part.length > 0)
    .join(" ")
    .slice(0, 800);
}

export function validateMoney(cost: number | undefined, currency: string | undefined) {
  const hasCost = cost !== undefined;
  const code = currency?.trim().toUpperCase() ?? "";
  if (!hasCost && !code) {
    return null;
  }
  if (!hasCost || !code) {
    return "Purchase cost and currency are saved together.";
  }
  if (!Number.isSafeInteger(cost) || cost < 0 || cost > 1_000_000_000_000) {
    return "Purchase cost must be a whole number of minor units.";
  }
  if (!CURRENCY.test(code)) {
    return "Currency must be a 3-letter ISO code.";
  }
  return null;
}

export type FieldSpec = {
  key: string;
  label: string;
  fieldType: FieldType;
  required: boolean;
  allowedValues?: string[];
  defaultJson?: string;
  validationJson?: string;
  isArchived: boolean;
};

export type CustomFieldDraft = {
  key: string;
  valueJson: string;
};

export function validateFieldKey(key: string) {
  return FIELD_KEY.test(key);
}

export function validateCustomFields(specs: FieldSpec[], drafts: CustomFieldDraft[]) {
  const active = specs.filter((spec) => !spec.isArchived);
  const byKey = new Map(active.map((spec) => [spec.key, spec]));
  const provided = new Map<string, string>();
  for (const draft of drafts) {
    const key = draft.key.trim();
    if (!byKey.has(key)) {
      return { ok: false as const, error: `Unknown custom field ${key}.` };
    }
    if (provided.has(key)) {
      return { ok: false as const, error: `Custom field ${key} was sent twice.` };
    }
    provided.set(key, draft.valueJson);
  }

  const values: CustomFieldDraft[] = [];
  for (const spec of active) {
    const raw = provided.get(spec.key) ?? spec.defaultJson;
    if (raw === undefined || raw.trim() === "") {
      if (spec.required) {
        return { ok: false as const, error: `${spec.label} is required.` };
      }
      continue;
    }
    const checked = checkFieldValue(spec, raw);
    if (!checked.ok) {
      return checked;
    }
    values.push({ key: spec.key, valueJson: checked.valueJson });
  }
  return { ok: true as const, values };
}

function checkFieldValue(spec: FieldSpec, raw: string): { ok: true; valueJson: string } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: `${spec.label} is not valid JSON.` };
  }
  const rules = readRules(spec);
  if (!rules.ok) {
    return rules;
  }
  if (spec.fieldType === "text" || spec.fieldType === "select") {
    if (typeof parsed !== "string") {
      return { ok: false, error: `${spec.label} must be text.` };
    }
    const value = parsed.trim();
    if (!value) {
      return spec.required
        ? { ok: false, error: `${spec.label} is required.` }
        : { ok: true, valueJson: JSON.stringify("") };
    }
    if (spec.fieldType === "select") {
      const allowed = spec.allowedValues ?? [];
      if (!allowed.includes(value)) {
        return { ok: false, error: `${spec.label} must be one of the allowed values.` };
      }
    } else {
      const textRules = rules.rules as { minLength?: number; maxLength?: number; pattern?: string };
      if (textRules.minLength !== undefined && value.length < textRules.minLength) {
        return { ok: false, error: `${spec.label} is too short.` };
      }
      if (textRules.maxLength !== undefined && value.length > textRules.maxLength) {
        return { ok: false, error: `${spec.label} is too long.` };
      }
      if (value.length > 500) {
        return { ok: false, error: `${spec.label} is too long.` };
      }
      if (textRules.pattern) {
        const expression = safePattern(textRules.pattern);
        if (!expression) {
          return { ok: false, error: `${spec.label} has an invalid pattern.` };
        }
        if (!expression.test(value)) {
          return { ok: false, error: `${spec.label} does not match the required pattern.` };
        }
      }
    }
    return { ok: true, valueJson: JSON.stringify(value) };
  }
  if (spec.fieldType === "number") {
    if (typeof parsed !== "number" || !Number.isFinite(parsed)) {
      return { ok: false, error: `${spec.label} must be a number.` };
    }
    const numberRules = rules.rules as { min?: number; max?: number; integer?: boolean };
    if (numberRules.integer && !Number.isInteger(parsed)) {
      return { ok: false, error: `${spec.label} must be a whole number.` };
    }
    if (numberRules.min !== undefined && parsed < numberRules.min) {
      return { ok: false, error: `${spec.label} is below the minimum.` };
    }
    if (numberRules.max !== undefined && parsed > numberRules.max) {
      return { ok: false, error: `${spec.label} is above the maximum.` };
    }
    return { ok: true, valueJson: JSON.stringify(parsed) };
  }
  if (spec.fieldType === "date") {
    if (typeof parsed !== "string" || !ISO_DATE.test(parsed)) {
      return { ok: false, error: `${spec.label} must be a YYYY-MM-DD date.` };
    }
    const dateRules = rules.rules as { min?: string; max?: string };
    if (dateRules.min && parsed < dateRules.min) {
      return { ok: false, error: `${spec.label} is before the earliest date.` };
    }
    if (dateRules.max && parsed > dateRules.max) {
      return { ok: false, error: `${spec.label} is after the latest date.` };
    }
    return { ok: true, valueJson: JSON.stringify(parsed) };
  }
  if (typeof parsed !== "boolean") {
    return { ok: false, error: `${spec.label} must be yes or no.` };
  }
  return { ok: true, valueJson: JSON.stringify(parsed) };
}

function readRules(spec: FieldSpec): { ok: true; rules: Record<string, unknown> } | { ok: false; error: string } {
  if (!spec.validationJson) {
    return { ok: true, rules: {} };
  }
  try {
    const parsed = JSON.parse(spec.validationJson) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: `${spec.label} validation is invalid.` };
    }
    return { ok: true, rules: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, error: `${spec.label} validation is invalid.` };
  }
}

function safePattern(pattern: string) {
  if (pattern.length > 80) {
    return null;
  }
  try {
    return new RegExp(pattern);
  } catch {
    return null;
  }
}

export function readConvexError(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "data" in error) {
    const data = error.data;
    if (data && typeof data === "object" && "message" in data && typeof data.message === "string") {
      return data.message;
    }
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}
