import { api } from "@itam/convex/api";
import { useQuery } from "convex/react";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "~/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "~/components/ui/popover";
import { useDebounced } from "~/lib/use-debounced";
import { cn } from "~/lib/utils";

/** An asset or stock item found by search. `code` is the asset tag or the SKU. */
export type ItemHit = { id: string; code: string; name: string };

/**
 * Searchable picker for an existing asset or stock item. Matches come from the
 * server (tag, serial, SKU, or name), so the whole catalog is reachable. When
 * `onCreate` is set, the list ends with a "Create new" choice that receives
 * whatever was typed, so a missing item is one click away.
 */
export function ItemSearchPicker({
  id,
  kind,
  selected,
  onPick,
  onCreate,
  placeholder,
  initialSearch = "",
  excludeIds = [],
  ariaLabel,
  className,
}: {
  id?: string;
  kind: "asset" | "stock";
  /** The chosen item, shown on the button. Leave null for an "add" picker. */
  selected: ItemHit | null;
  onPick: (hit: ItemHit) => void;
  onCreate?: (typed: string) => void;
  placeholder?: string;
  /** What the search box starts with when opened, e.g. the invoice line's part number. */
  initialSearch?: string;
  /** Items to leave out, e.g. assets already picked. */
  excludeIds?: readonly string[];
  ariaLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const term = useDebounced(text.trim(), 200);
  const assets = useQuery(api.assets.search, open && kind === "asset" && term ? { query: term, includeArchived: false } : "skip");
  const stock = useQuery(api.stock.search, open && kind === "stock" && term ? { query: term, includeArchived: false } : "skip");
  const hits: ItemHit[] | undefined = !term
    ? []
    : kind === "asset"
      ? assets?.assets.map((row) => ({ id: row.id, code: row.assetTag, name: row.name }))
      : stock?.items.map((row) => ({ id: row.id, code: row.sku, name: row.name }));
  const shown = (hits ?? []).filter((hit) => !excludeIds.includes(hit.id)).slice(0, 20);
  const loading = Boolean(term) && (hits === undefined || term !== text.trim());
  const noun = kind === "asset" ? "asset" : "stock item";

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setText(next ? initialSearch : "");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          className={cn("w-full justify-between font-normal", className)}
        >
          <span className={cn("truncate", !selected && "text-muted-foreground")}>
            {selected ? `${selected.code} · ${selected.name}` : (placeholder ?? `Search for a ${noun}`)}
          </span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-72 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput
            value={text}
            onValueChange={setText}
            placeholder={kind === "asset" ? "Asset tag, serial, or name" : "SKU or name"}
          />
          <CommandList>
            {shown.length === 0 ? (
              <p className="px-3 py-3 text-center text-sm text-muted-foreground">
                {!term ? `Type to search ${noun}s.` : loading ? "Searching…" : `No ${noun} matches.`}
              </p>
            ) : null}
            {shown.length > 0 ? (
              <CommandGroup>
                {shown.map((hit) => (
                  <CommandItem
                    key={hit.id}
                    value={hit.id}
                    onSelect={() => {
                      onPick(hit);
                      setOpen(false);
                    }}
                  >
                    <Check className={cn("size-4", selected?.id === hit.id ? "opacity-100" : "opacity-0")} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{hit.name}</div>
                      <div className="truncate font-mono text-xs text-muted-foreground">{hit.code}</div>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
            {onCreate ? (
              <CommandGroup>
                <CommandItem
                  value="__create__"
                  onSelect={() => {
                    onCreate(text.trim());
                    setOpen(false);
                  }}
                >
                  <Plus className="size-4" />
                  {text.trim() ? `Create new ${noun} “${text.trim()}”` : `Create a new ${noun}`}
                </CommandItem>
              </CommandGroup>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
