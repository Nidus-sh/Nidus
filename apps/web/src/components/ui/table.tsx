"use client"

import * as React from "react"
import { cn } from "~/lib/utils"

/**
 * Copy each column header into `data-label` on its body cells so the phone
 * layout (see `table[data-stack]` in app.css) can show "Label  value" rows.
 */
function labelCells(table: HTMLTableElement) {
  const labels: string[] = []
  const headRow = table.tHead?.rows[table.tHead.rows.length - 1]
  if (!headRow) return
  for (const th of Array.from(headRow.cells)) {
    const text = (th.getAttribute("data-label") ?? th.textContent ?? "").trim()
    for (let span = 0; span < Math.max(1, th.colSpan); span += 1) labels.push(span === 0 ? text : "")
  }
  for (const body of Array.from(table.tBodies)) {
    for (const row of Array.from(body.rows)) {
      let column = 0
      for (const cell of Array.from(row.cells)) {
        const label = cell.colSpan > 1 ? "" : (labels[column] ?? "")
        if (cell.hasAttribute("data-label-fixed")) {
          // Set by the caller; leave it.
        } else if (label) {
          if (cell.getAttribute("data-label") !== label) cell.setAttribute("data-label", label)
        } else if (cell.hasAttribute("data-label")) {
          cell.removeAttribute("data-label")
        }
        column += Math.max(1, cell.colSpan)
      }
    }
  }
}

function Table({
  className,
  stack = true,
  ...props
}: React.ComponentProps<"table"> & {
  /** Below `md`, show each row as a card of label/value lines instead of a scrolling table. */
  stack?: boolean
}) {
  const ref = React.useRef<HTMLTableElement>(null)
  React.useEffect(() => {
    const table = ref.current
    if (!stack || !table) return
    labelCells(table)
    const observer = new MutationObserver(() => labelCells(table))
    observer.observe(table, { childList: true, subtree: true, characterData: true })
    return () => observer.disconnect()
  }, [stack])
  return (
    <div
      data-slot="table-container"
      className={cn("relative w-full overflow-x-auto", stack && "max-md:overflow-x-visible")}
    >
      <table
        ref={ref}
        data-slot="table"
        data-stack={stack ? "" : undefined}
        className={cn("w-full caption-bottom text-sm", className)}
        {...props}
      />
    </div>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("[&_tr]:border-b", className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "border-t bg-muted/50 font-medium [&>tr]:last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b transition-colors hover:bg-muted/50 has-aria-expanded:bg-muted/50 data-[state=selected]:bg-muted",
        className
      )}
      {...props}
    />
  )
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-10 px-2 text-left align-middle font-medium whitespace-nowrap text-foreground [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        className
      )}
      {...props}
    />
  )
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0 [&>[role=checkbox]]:translate-y-[2px]",
        className
      )}
      {...props}
    />
  )
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
