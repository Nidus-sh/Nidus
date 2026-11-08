import { api } from "@itam/convex/api";
import { useQuery } from "convex/react";
import { Check, ChevronsUpDown } from "lucide-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "~/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "~/components/ui/popover";
import { useDebounced } from "~/lib/use-debounced";
import { cn } from "~/lib/utils";

export type PickedPerson = { id: string; displayName: string };

/**
 * Searchable person picker. Matches come from the server (name or email), so
 * people beyond any first page are reachable. Only active people are offered.
 */
export function PersonPicker({
  id,
  value,
  onChange,
  placeholder = "Select a person",
  disabled,
}: {
  id?: string;
  value: PickedPerson | null;
  onChange: (person: PickedPerson) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const term = useDebounced(text.trim(), 200);
  const results = useQuery(api.people.search, open ? { search: term, lifecycle: "active", limit: 20 } : "skip");
  const loading = results === undefined || term !== text.trim();

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setText("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className="w-full justify-between font-normal"
        >
          <span className={cn("truncate", !value && "text-muted-foreground")}>{value?.displayName ?? placeholder}</span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput value={text} onValueChange={setText} placeholder="Search name or email" />
          <CommandList>
            <CommandEmpty>{loading ? "Searching…" : "No active person matches."}</CommandEmpty>
            {results && results.people.length > 0 ? (
              <CommandGroup>
                {results.people.map((person) => (
                  <CommandItem
                    key={person.id}
                    value={person.id}
                    onSelect={() => {
                      onChange({ id: person.id, displayName: person.displayName });
                      setOpen(false);
                      setText("");
                    }}
                  >
                    <Check className={cn("size-4", value?.id === person.id ? "opacity-100" : "opacity-0")} />
                    <div className="min-w-0">
                      <div className="truncate">{person.displayName}</div>
                      {person.email ? <div className="truncate text-xs text-muted-foreground">{person.email}</div> : null}
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
            {results?.more ? (
              <p className="px-3 py-2 text-xs text-muted-foreground">More people match. Keep typing to narrow the list.</p>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
