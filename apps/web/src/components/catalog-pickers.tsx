import { api } from "@itam/convex/api";
import { readConvexError, type CategoryKind } from "@itam/shared";
import { useMutation, useQuery } from "convex/react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { LocationForm } from "~/components/location-form";
import { OptionSelect } from "~/components/option-select";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "~/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Spinner } from "~/components/ui/spinner";
import { treeOrder } from "~/lib/location-tree";

/** The select value that opens the "new" dialog instead of being chosen. */
const NEW = "__itam_new__";

type Choice = { id: string; name: string };

/**
 * A category select with a "New category…" choice at the end. Creating one
 * selects it right away, so a person never has to leave the form they are in.
 */
export function CategoryPicker({
  id,
  kind,
  value,
  onValueChange,
  categories,
  noneLabel,
  placeholder = "Choose a category",
  suggestedName,
  canCreate = true,
  ariaLabel,
  className,
}: {
  id?: string;
  /** What a new category is for. */
  kind: CategoryKind;
  value: string;
  onValueChange: (value: string) => void;
  /** Categories already filtered to the ones this form may use. */
  categories: readonly Choice[];
  /** When set, the select offers an empty choice with this label. */
  noneLabel?: string;
  placeholder?: string;
  /** Prefills the new category's name, e.g. what an invoice read suggested. */
  suggestedName?: string | null;
  canCreate?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const [creating, setCreating] = useState(false);
  const suggestion = suggestedName?.trim() ?? "";
  // Offer the suggested name in one click when nothing is chosen and no category has that name yet.
  const offerSuggestion =
    canCreate &&
    !value &&
    suggestion.length >= 2 &&
    !categories.some((row) => row.name.trim().toLowerCase() === suggestion.toLowerCase());
  return (
    <>
      <OptionSelect
        id={id}
        ariaLabel={ariaLabel}
        className={className}
        value={value}
        placeholder={placeholder}
        onValueChange={(next) => (next === NEW ? setCreating(true) : onValueChange(next))}
        options={[
          ...(noneLabel !== undefined ? [{ value: "", label: noneLabel }] : []),
          ...categories.map((row) => ({ value: row.id, label: row.name })),
          ...(canCreate ? [{ value: NEW, label: "New category…" }] : []),
        ]}
      />
      {offerSuggestion ? (
        <button
          type="button"
          className="self-start text-xs text-primary underline-offset-4 hover:underline"
          onClick={() => setCreating(true)}
        >
          Add “{suggestion}” as a category
        </button>
      ) : null}
      {canCreate ? (
        <NewCategoryDialog
          open={creating}
          onOpenChange={setCreating}
          kind={kind}
          existing={categories}
          suggestedName={suggestedName ?? ""}
          onCreated={(categoryId) => {
            setCreating(false);
            onValueChange(categoryId);
          }}
        />
      ) : null}
    </>
  );
}

function NewCategoryDialog({
  open,
  onOpenChange,
  kind,
  existing,
  suggestedName,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: CategoryKind;
  existing: readonly Choice[];
  suggestedName: string;
  onCreated: (categoryId: string) => void;
}) {
  const create = useMutation(api.categories.create);
  const [name, setName] = useState(suggestedName);
  const [busy, setBusy] = useState(false);

  function submit(event: FormEvent) {
    // The dialog can sit inside another form (asset edit); keep its submit to itself.
    event.preventDefault();
    event.stopPropagation();
    const trimmed = name.trim();
    const same = existing.find((row) => row.name.trim().toLowerCase() === trimmed.toLowerCase());
    if (same) {
      onCreated(same.id);
      return;
    }
    setBusy(true);
    void create({ name: trimmed, kind })
      .then((result) => {
        toast.success(`Category ${trimmed} created`);
        setName("");
        onCreated(result.categoryId);
      })
      .catch((error: unknown) => toast.error(readConvexError(error, "Could not create the category.")))
      .finally(() => setBusy(false));
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setName((current) => current || suggestedName);
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New category</DialogTitle>
          <DialogDescription>
            {kind === "asset" ? "For tagged assets." : kind === "both" ? "For assets and stock." : "For stock items."} Add
            custom fields to it later under Categories.
          </DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={submit}>
          <Field>
            <FieldLabel htmlFor="new-category-name">Name</FieldLabel>
            <Input
              id="new-category-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={kind === "stock" ? "Cables" : "Laptops"}
              minLength={2}
              maxLength={80}
              required
              autoFocus
              autoComplete="off"
            />
            <FieldDescription>If a category with this name exists, it is chosen instead.</FieldDescription>
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || name.trim().length < 2}>
              {busy ? <Spinner /> : null}
              Create category
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * A location select with a "New location…" choice at the end. The dialog is the
 * full location form (kind, parent, code), and the new location is selected.
 */
export function LocationPicker({
  id,
  value,
  onValueChange,
  locations,
  noneLabel,
  placeholder = "Choose a location",
  label = (row) => row.name,
  canCreate = true,
  ariaLabel,
  className,
}: {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  locations: readonly (Choice & { path?: string })[];
  /** When set, the select offers an empty choice with this label. */
  noneLabel?: string;
  placeholder?: string;
  label?: (row: Choice & { path?: string }) => string;
  canCreate?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const [creating, setCreating] = useState(false);
  return (
    <>
      <OptionSelect
        id={id}
        ariaLabel={ariaLabel}
        className={className}
        value={value}
        placeholder={placeholder}
        onValueChange={(next) => (next === NEW ? setCreating(true) : onValueChange(next))}
        options={[
          ...(noneLabel !== undefined ? [{ value: "", label: noneLabel }] : []),
          ...locations.map((row) => ({ value: row.id, label: label(row) })),
          ...(canCreate ? [{ value: NEW, label: "New location…" }] : []),
        ]}
      />
      {canCreate ? (
        <Dialog open={creating} onOpenChange={setCreating}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>New location</DialogTitle>
              <DialogDescription>It is added to Locations and chosen here.</DialogDescription>
            </DialogHeader>
            {creating ? (
              <NewLocationForm
                onCancel={() => setCreating(false)}
                onCreated={(locationId) => {
                  setCreating(false);
                  onValueChange(locationId);
                }}
              />
            ) : null}
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}

function NewLocationForm({ onCreated, onCancel }: { onCreated: (locationId: string) => void; onCancel: () => void }) {
  const locations = useQuery(api.locations.list, {});
  const tree = useMemo(() => treeOrder(locations?.locations ?? []), [locations]);
  if (locations === undefined) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner /> Loading locations…
      </p>
    );
  }
  return (
    // The dialog can sit inside another form; keep the location form's submit to itself.
    <div onSubmit={(event) => event.stopPropagation()}>
      <LocationForm locations={tree} onSaved={onCreated} onCancel={onCancel} />
    </div>
  );
}
