import { api } from "@itam/convex/api";
import {
  CATEGORY_KINDS,
  CATEGORY_KIND_LABELS,
  FIELD_TYPES,
  FIELD_TYPE_LABELS,
  readConvexError,
  type CategoryKind,
} from "@itam/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { ChevronRight, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { CheckField } from "~/components/check-field";
import { OptionSelect } from "~/components/option-select";
import {
  Page,
  PageHeader,
  SearchInput,
  StatGrid,
  StatTile,
  TableFrame,
  TableMessage,
  Toolbar,
  clickableRow,
} from "~/components/page-kit";
import { ToneBadge } from "~/components/status-badges";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "~/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";

export const Route = createFileRoute("/_app/categories")({
  component: CategoriesPage,
});

const KIND_TONES = { asset: "info", stock: "good", both: "neutral" } as const;

function CategoriesPage() {
  const categories = useQuery(api.categories.list, { includeArchived: false });
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<CategoryKind | "">("");
  const rows = categories?.categories ?? [];
  const term = search.trim().toLowerCase();
  const visible = rows
    .filter((row) => !kind || row.kind === kind)
    .filter((row) => !term || row.name.toLowerCase().includes(term))
    .sort((a, b) => a.name.localeCompare(b.name));
  const count = (value: CategoryKind) => rows.filter((row) => row.kind === value).length;
  const pick = (value: CategoryKind) => setKind((now) => (now === value ? "" : value));

  return (
    <Page>
      <PageHeader
        title="Categories"
        description="How assets and stock are grouped, and the custom fields each asset category asks for."
        actions={
          <Button type="button" onClick={() => setCreating(true)}>
            <Plus />
            New category
          </Button>
        }
      />

      <StatGrid>
        <StatTile label="Categories" value={categories ? rows.length : null} onClick={() => setKind("")} active={kind === ""} />
        <StatTile label="Asset" value={categories ? count("asset") : null} onClick={() => pick("asset")} active={kind === "asset"} />
        <StatTile label="Stock" value={categories ? count("stock") : null} onClick={() => pick("stock")} active={kind === "stock"} />
        <StatTile label="Both" value={categories ? count("both") : null} onClick={() => pick("both")} active={kind === "both"} />
      </StatGrid>

      <div className="flex flex-col gap-3">
        <Toolbar>
          <SearchInput value={search} onChange={setSearch} placeholder="Search categories" />
        </Toolbar>
        <TableFrame>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Used for</TableHead>
                <TableHead className="w-8" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {categories === undefined ? (
                <TableMessage colSpan={3}>Loading categories…</TableMessage>
              ) : visible.length === 0 ? (
                <TableMessage colSpan={3}>
                  {rows.length === 0 ? "No categories yet." : "No category matches these filters."}
                </TableMessage>
              ) : (
                visible.map((category) => (
                  <TableRow key={category.id} {...clickableRow(() => setSelected(category.id))}>
                    <TableCell>
                      <div className="font-medium">{category.name}</div>
                      {category.description ? (
                        <div className="truncate text-xs text-muted-foreground">{category.description}</div>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <ToneBadge tone={KIND_TONES[category.kind]}>{CATEGORY_KIND_LABELS[category.kind]}</ToneBadge>
                    </TableCell>
                    <TableCell>
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableFrame>
      </div>

      <Sheet open={selected !== null} onOpenChange={(open) => (open ? null : setSelected(null))}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
          {selected ? <CategoryDetail categoryId={selected} /> : null}
        </SheetContent>
      </Sheet>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New category</DialogTitle>
            <DialogDescription>Asset categories can have custom fields. Stock categories group consumables.</DialogDescription>
          </DialogHeader>
          <CreateCategoryForm onCreated={() => setCreating(false)} />
        </DialogContent>
      </Dialog>
    </Page>
  );
}

function CreateCategoryForm({ onCreated }: { onCreated: () => void }) {
  const create = useMutation(api.categories.create);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<CategoryKind>("asset");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        void create({ name, kind })
          .then(() => {
            toast.success("Category created");
            onCreated();
          })
          .catch((error: unknown) => toast.error(readConvexError(error, "Could not create the category.")))
          .finally(() => setBusy(false));
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
        <Field>
          <FieldLabel htmlFor="category-name">Name</FieldLabel>
          <Input id="category-name" value={name} onChange={(event) => setName(event.target.value)} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="category-kind">Used for</FieldLabel>
          <OptionSelect
            id="category-kind"
            value={kind}
            onValueChange={(value) => setKind(value as CategoryKind)}
            options={CATEGORY_KINDS.map((value) => ({ value, label: CATEGORY_KIND_LABELS[value] }))}
          />
        </Field>
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={busy}>
          Create category
        </Button>
      </div>
    </form>
  );
}

function CategoryDetail({ categoryId }: { categoryId: string }) {
  const category = useQuery(api.categories.get, { categoryId: categoryId as never });
  const createField = useMutation(api.categories.createField);
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const [fieldType, setFieldType] = useState<(typeof FIELD_TYPES)[number]>("text");
  const [required, setRequired] = useState(false);
  if (!category) {
    return (
      <SheetHeader>
        <SheetTitle>Loading…</SheetTitle>
        <SheetDescription className="sr-only">Loading the category.</SheetDescription>
      </SheetHeader>
    );
  }
  const fields = category.fields.filter((field) => !field.isArchived);
  return (
    <>
      <SheetHeader className="border-b">
        <SheetTitle className="text-lg">{category.name}</SheetTitle>
        <SheetDescription>{CATEGORY_KIND_LABELS[category.kind]} category</SheetDescription>
      </SheetHeader>
      <div className="flex flex-col gap-6 p-4">
        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-medium">Custom fields</h3>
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
            <h3 className="text-sm font-medium">Add a field</h3>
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
    </>
  );
}
