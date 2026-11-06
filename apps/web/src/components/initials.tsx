import { cn } from "~/lib/utils";

/** Round two-letter avatar from a display name. */
export function Initials({ name, className }: { name: string; className?: string }) {
  const letters = name
    .replace(/\(.*?\)/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground",
        className,
      )}
    >
      {letters || "?"}
    </span>
  );
}
