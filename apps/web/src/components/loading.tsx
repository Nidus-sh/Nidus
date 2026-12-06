/**
 * Loading states shared by every page. Skeletons keep the page's shape while
 * Convex queries arrive, so content appears in place instead of a line of
 * "Loading…" text that jumps when the real layout lands. Each one is
 * `aria-busy` with a screen-reader label naming what is loading.
 */
import type { ReactNode } from "react";
import { Skeleton } from "~/components/ui/skeleton";
import { Spinner } from "~/components/ui/spinner";
import { TableCell, TableRow } from "~/components/ui/table";
import { cn } from "~/lib/utils";

/** Varied bar widths so skeleton rows read as text, not a solid block. */
const WIDTHS = ["w-3/4", "w-1/2", "w-2/3", "w-5/12", "w-7/12", "w-1/3"];

function Busy({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className={className}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

/** Title, description, and an action button: the PageHeader shape. */
export function HeaderSkeleton({ eyebrow, actions = 1 }: { eyebrow?: boolean; actions?: number }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-2">
        {eyebrow ? <Skeleton className="h-4 w-24" /> : null}
        <Skeleton className="h-8 w-56 max-w-full" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      {actions > 0 ? (
        <div className="flex gap-2">
          {Array.from({ length: actions }, (_, index) => (
            <Skeleton key={index} className="h-9 w-28" />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** The StatGrid shape: a row of tiles. */
export function StatsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex flex-col gap-2 rounded-lg border bg-card p-4">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-7 w-12" />
        </div>
      ))}
    </div>
  );
}

/** Skeleton rows for a table body. Use in place of a "Loading…" TableMessage. */
export function TableSkeleton({ colSpan, rows = 6, label = "Loading" }: { colSpan: number; rows?: number; label?: string }) {
  return (
    <>
      {Array.from({ length: rows }, (_, row) => (
        <TableRow key={row} className="hover:bg-transparent" aria-busy="true">
          {Array.from({ length: colSpan }, (_, col) => (
            <TableCell key={col} className={cn(col > 1 && "hidden sm:table-cell")}>
              {row === 0 && col === 0 ? <span className="sr-only">{label}</span> : null}
              {col === 0 ? (
                <div className="flex flex-col gap-1.5 py-0.5">
                  <Skeleton className={cn("h-4", WIDTHS[row % WIDTHS.length])} />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              ) : (
                <Skeleton className={cn("h-4", WIDTHS[(row + col) % WIDTHS.length])} />
              )}
            </TableCell>
          ))}
        </TableRow>
      ))}
    </>
  );
}

/** A bordered table placeholder with its own header row. */
export function TableBlockSkeleton({ rows = 6, columns = 4 }: { rows?: number; columns?: number }) {
  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="flex gap-6 border-b px-4 py-3">
        {Array.from({ length: columns }, (_, index) => (
          <Skeleton key={index} className={cn("h-3", index === 0 ? "w-24" : "hidden w-16 sm:block")} />
        ))}
      </div>
      <div className="divide-y">
        {Array.from({ length: rows }, (_, row) => (
          <div key={row} className="flex items-center gap-6 px-4 py-3">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Skeleton className={cn("h-4", WIDTHS[row % WIDTHS.length])} />
              <Skeleton className="h-3 w-1/4" />
            </div>
            {Array.from({ length: Math.max(0, columns - 1) }, (_, col) => (
              <Skeleton key={col} className="hidden h-4 w-16 sm:block" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** A titled bordered block with a few lines, the Section shape. */
export function SectionSkeleton({ lines = 3, title = true, className }: { lines?: number; title?: boolean; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {title ? <Skeleton className="h-4 w-28" /> : null}
      <div className="flex flex-col gap-3 rounded-lg border p-4">
        {Array.from({ length: lines }, (_, index) => (
          <Skeleton key={index} className={cn("h-4", WIDTHS[index % WIDTHS.length])} />
        ))}
      </div>
    </div>
  );
}

/** A section's lines without the title, for content loading inside an existing Section. */
export function BlockSkeleton({
  lines = 3,
  label = "Loading",
  bordered = true,
  className,
}: {
  lines?: number;
  label?: string;
  /** False inside a box that already has a border. */
  bordered?: boolean;
  className?: string;
}) {
  return (
    <Busy label={label} className={cn("flex flex-col gap-3", bordered && "rounded-lg border p-4", className)}>
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton key={index} className={cn("h-4", WIDTHS[index % WIDTHS.length])} />
      ))}
    </Busy>
  );
}

/**
 * Whole-page placeholder while a page's main query loads.
 * - `list`: header, stat tiles, toolbar, table.
 * - `detail`: breadcrumb header, stat tiles, a main column and a side column.
 * - `settings`: header and stacked sections (admin pages, forms).
 */
export function PageSkeleton({
  variant = "list",
  label = "Loading",
  stats = 4,
}: {
  variant?: "list" | "detail" | "settings";
  label?: string;
  stats?: number;
}) {
  if (variant === "detail") {
    return (
      <Busy label={label} className="flex flex-col gap-6">
        <HeaderSkeleton eyebrow actions={2} />
        {stats > 0 ? <StatsSkeleton count={stats} /> : null}
        <div className="flex gap-2">
          {[20, 16, 24].map((width, index) => (
            <Skeleton key={index} className="h-8" style={{ width: `${width * 4}px` }} />
          ))}
        </div>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="flex flex-col gap-6">
            <SectionSkeleton lines={5} />
            <SectionSkeleton lines={3} />
          </div>
          <SectionSkeleton lines={4} />
        </div>
      </Busy>
    );
  }
  if (variant === "settings") {
    return (
      <Busy label={label} className="flex flex-col gap-6">
        <HeaderSkeleton actions={0} />
        <div className="grid gap-6 lg:grid-cols-2">
          <SectionSkeleton lines={3} />
          <SectionSkeleton lines={3} />
        </div>
        <SectionSkeleton lines={5} />
      </Busy>
    );
  }
  return (
    <Busy label={label} className="flex flex-col gap-6">
      <HeaderSkeleton actions={2} />
      {stats > 0 ? <StatsSkeleton count={stats} /> : null}
      <div className="flex flex-wrap gap-2">
        <Skeleton className="h-9 w-full sm:w-72" />
        <Skeleton className="hidden h-9 w-44 sm:block" />
      </div>
      <TableBlockSkeleton />
    </Busy>
  );
}

/** A spinner and a short label, for "loading more" footers and small inline waits. */
export function InlineLoading({ children = "Loading…", className }: { children?: ReactNode; className?: string }) {
  return (
    <p role="status" className={cn("flex items-center justify-center gap-2 py-2 text-sm text-muted-foreground", className)}>
      <Spinner />
      {children}
    </p>
  );
}
