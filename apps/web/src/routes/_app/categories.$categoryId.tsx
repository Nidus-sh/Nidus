import { api } from "@itam/convex/api";
import { CATEGORY_KIND_LABELS, FIELD_TYPES, FIELD_TYPE_LABELS, readConvexError } from "@itam/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PageSkeleton } from "~/components/loading";
import { CheckField } from "~/components/check-field";
import { OptionSelect } from "~/components/option-select";
import { Page, PageHeader } from "~/components/page-kit";
import { ToneBadge } from "~/components/status-badges";
import { Button } from "~/components/ui/button";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

export const Route = createFileRoute("/_app/categories/$categoryId")({
  component: CategoryPage,
});

const KIND_TONES = { asset: "info", stock: "good", both: "neutral" } as const;

function CategoryPage() {
  const { categoryId } = Route.useParams();
  const category = useQuery(api.categories.get, { categoryId: categoryId as never });
  const createField = useMutation(api.categories.createField);
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const [fieldType, setFieldType] = useState<(typeof FIELD_TYPES)[number]>("text");
  const [required, setRequired] = useState(false);
  if (!category) {
    return <PageSkeleton variant="detail" stats={0} label="Loading category…" />;
  }
  const fields = category.fields.filter((field) => !field.isArchived);
  return (
    <Page>
      <PageHeader
        eyebrow={
          <span className="flex items-center gap-1">
            <Link to="/categories" className="hover:text-foreground hover:underline">
              Categories
            </Link>
            <ChevronRight className="size-3" />
          </span>
        }
        title={category.name}
        description={
          <span className="mt-1 flex flex-wrap items-center gap-2">
            <ToneBadge tone={KIND_TONES[category.kind]}>{CATEGORY_KIND_LABELS[category.kind]}</ToneBadge>
            {category.description ? <span>{category.description}</span> : null}
          </span>
        }
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">Custom fields</h2>
          {fields.length === 0 ? (
            <p className="text-sm text-muted-foreground">No custom fields.</p>
          ) : (
            <ul className="divide-y rounded-lg border text-sm">
              {fields.map((field) => (
                <li key={field.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <div className="font-medium">{field.label}</div>
                    <div className="font-mono text-xs text-muted-foreground">{field.key}</div>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <ToneBadge>{FIELD_TYPE_LABELS[field.fieldType]}</ToneBadge>
                    {field.required ? <ToneBadge tone="warn">Required</ToneBadge> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">Archived field values are dropped the next time an asset is edited.</p>
        </section>
        {category.kind === "stock" ? (
          <p className="text-sm text-muted-foreground">Custom fields belong on asset categories.</p>
        ) : (
          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-medium">Add a field</h2>
            <form
              className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2"
              onSubmit={(event) => {
                event.preventDefault();
                void createField({ categoryId: category.id, key, label, fieldType, required })
                  .then(() => {
                    setKey("");
                    setLabel("");
                    setRequired(false);
                    toast.success("Field added");
                  })
                  .catch((error: unknown) => toast.error(readConvexError(error, "Could not add the field.")));
              }}
            >
              <Field>
                <FieldLabel htmlFor="field-label">Label</FieldLabel>
                <Input id="field-label" value={label} onChange={(event) => setLabel(event.target.value)} required />
              </Field>
              <Field>
                <FieldLabel htmlFor="field-key">Key</FieldLabel>
                <Input id="field-key" value={key} onChange={(event) => setKey(event.target.value)} placeholder="ram_gb" required />
              </Field>
              <Field>
                <FieldLabel htmlFor="field-type">Type</FieldLabel>
                <OptionSelect
                  id="field-type"
                  value={fieldType}
                  onValueChange={(value) => setFieldType(value as typeof fieldType)}
                  options={FIELD_TYPES.map((value) => ({ value, label: FIELD_TYPE_LABELS[value] }))}
                />
              </Field>
              <div className="flex items-end">
                <CheckField id="field-required" label="Required" checked={required} onCheckedChange={setRequired} />
              </div>
              <div className="flex justify-end sm:col-span-2">
                <Button type="submit">Add field</Button>
              </div>
            </form>
          </section>
        )}
      </div>
    </Page>
  );
}
