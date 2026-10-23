import { api } from "@itam/convex/api";
import { CATEGORY_KINDS, CATEGORY_KIND_LABELS, FIELD_TYPES, FIELD_TYPE_LABELS, readConvexError } from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "~/components/ui/table";

export const Route = createFileRoute("/_app/categories")({
  component: CategoriesPage,
});

function CategoriesPage() {
  const categories = useQuery(api.categories.list, { includeArchived: false });
  const create = useMutation(api.categories.create);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<(typeof CATEGORY_KINDS)[number]>("asset");
  const [selected, setSelected] = useState("");

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Categories</h1>
        <p className="text-sm text-muted-foreground">
          Custom fields belong to this company. Archived field values are dropped the next time an asset is edited.
        </p>
      </div>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void create({ name, kind })
            .then(() => {
              setName("");
              toast.success("Category created");
            })
            .catch((error: unknown) => toast.error(readConvexError(error, "Could not create the category.")));
        }}
      >
        <Field>
          <FieldLabel htmlFor="category-name">Name</FieldLabel>
          <Input id="category-name" value={name} onChange={(event) => setName(event.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="category-kind">Kind</FieldLabel>
          <select
            id="category-kind"
            className="h-9 rounded-md border bg-transparent px-3 text-sm"
            value={kind}
            onChange={(event) => setKind(event.target.value as typeof kind)}
          >
            {CATEGORY_KINDS.map((value) => (
              <option key={value} value={value}>
                {CATEGORY_KIND_LABELS[value]}
              </option>
            ))}
          </select>
        </Field>
        <Button type="submit">Add category</Button>
      </form>
      {categories === undefined ? (
        <p className="text-sm text-muted-foreground">Loading categories…</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Kind</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {categories.categories.map((category) => (
              <TableRow key={category.id}>
                <TableCell>{category.name}</TableCell>
                <TableCell>{CATEGORY_KIND_LABELS[category.kind]}</TableCell>
                <TableCell>
                  <Button type="button" size="sm" variant="outline" onClick={() => setSelected(category.id)}>
                    Fields
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {selected ? <FieldEditor categoryId={selected} /> : null}
    </div>
  );
}

function FieldEditor({ categoryId }: { categoryId: string }) {
  const category = useQuery(api.categories.get, { categoryId: categoryId as never });
  const createField = useMutation(api.categories.createField);
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const [fieldType, setFieldType] = useState<(typeof FIELD_TYPES)[number]>("text");
  const [required, setRequired] = useState(false);
  if (!category) {
    return <p className="text-sm text-muted-foreground">Loading fields…</p>;
  }
  return (
    <div className="flex flex-col gap-3 rounded-lg border p-4">
      <h2 className="font-medium">{category.name} fields</h2>
      <ul className="text-sm">
        {category.fields.filter((field) => !field.isArchived).map((field) => (
          <li key={field.id}>
            {field.label} ({field.key}) · {FIELD_TYPE_LABELS[field.fieldType]}
            {field.required ? " · required" : ""}
          </li>
        ))}
      </ul>
      {category.kind === "stock" ? (
        <p className="text-sm text-muted-foreground">Custom fields belong on asset categories.</p>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void createField({
              categoryId: category.id,
              key,
              label,
              fieldType,
              required,
            })
              .then(() => {
                setKey("");
                setLabel("");
                toast.success("Field added");
              })
              .catch((error: unknown) => toast.error(readConvexError(error, "Could not add the field.")));
          }}
        >
          <FieldGroup className="grid gap-3 md:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="field-key">Key</FieldLabel>
              <Input id="field-key" value={key} onChange={(event) => setKey(event.target.value)} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="field-label">Label</FieldLabel>
              <Input id="field-label" value={label} onChange={(event) => setLabel(event.target.value)} required />
            </Field>
            <Field>
              <FieldLabel htmlFor="field-type">Type</FieldLabel>
              <select
                id="field-type"
                className="h-9 rounded-md border bg-transparent px-3 text-sm"
                value={fieldType}
                onChange={(event) => setFieldType(event.target.value as typeof fieldType)}
              >
                {FIELD_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {FIELD_TYPE_LABELS[value]}
                  </option>
                ))}
              </select>
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={required} onChange={(event) => setRequired(event.target.checked)} />
              Required
            </label>
            <Button type="submit">Add field</Button>
          </FieldGroup>
        </form>
      )}
    </div>
  );
}
