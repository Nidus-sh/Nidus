import { checkDisplayName, DISPLAY_NAME_MAX, readConvexError } from "@itam/shared";
import { useEffect, useState } from "react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

/**
 * Shared rename dialog for the profile menu, company admin Users, and the
 * operator People tab. `directoryName` offers a way back to the Entra name
 * when the current name was edited in Nidus.
 */
export function EditNameDialog({
  open,
  onOpenChange,
  title,
  description,
  currentName,
  directoryName,
  customName,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  currentName: string;
  /** Latest Entra name, when the person signs in with Microsoft. */
  directoryName?: string | null;
  /** True when the current name was set in Nidus rather than by the directory. */
  customName?: boolean;
  /** `null` means go back to the directory name. */
  onSave: (name: string | null) => Promise<void>;
}) {
  const [draft, setDraft] = useState(currentName);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(currentName);
      setError(null);
    }
  }, [open, currentName]);

  const checked = checkDisplayName(draft);
  const unchanged = checked.ok && checked.name === currentName;

  async function save(next: string | null) {
    setPending(true);
    setError(null);
    try {
      await onSave(next);
      onOpenChange(false);
    } catch (caught) {
      setError(readConvexError(caught, "The name could not be saved."));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (pending ? undefined : onOpenChange(next))}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!checked.ok) {
              setError(checked.message);
              return;
            }
            void save(checked.name);
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor="edit-display-name">Display name</FieldLabel>
            <Input
              id="edit-display-name"
              value={draft}
              maxLength={DISPLAY_NAME_MAX + 20}
              autoComplete="name"
              aria-invalid={error ? true : undefined}
              onChange={(event) => {
                setDraft(event.target.value);
                setError(null);
              }}
            />
            {directoryName ? (
              <FieldDescription>
                {customName ? `Microsoft name: ${directoryName}. Directory sync keeps the name set here.` : "Matches the Microsoft name. Saving a different name keeps it here."}
              </FieldDescription>
            ) : null}
            {error ? <FieldError>{error}</FieldError> : null}
          </Field>
          <DialogFooter className="gap-2 sm:justify-between">
            {directoryName && customName ? (
              <Button type="button" variant="ghost" disabled={pending} onClick={() => void save(null)}>
                Use Microsoft name
              </Button>
            ) : (
              <span className="hidden sm:block" />
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button type="button" variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending || unchanged || draft.trim().length === 0}>
                {pending ? "Saving…" : "Save name"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
