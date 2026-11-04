import * as React from "react"
import { cn } from "~/lib/utils"
import { CheckIcon } from "lucide-react"
import { Checkbox as CheckboxPrimitive } from "radix-ui"
import { useHydrated } from "@tanstack/react-router"

const checkboxClassName =
  "peer relative size-4 shrink-0 rounded-[4px] pointer-coarse:after:absolute pointer-coarse:after:-inset-3 pointer-coarse:after:content-[''] border border-input shadow-xs transition-shadow outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground dark:bg-input/30 dark:aria-invalid:ring-destructive/40 dark:data-[state=checked]:bg-primary"

function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  const hydrated = useHydrated()
  if (!hydrated) {
    // Radix's hidden form input measures the box in the browser, so its
    // style differs from the server render and React reports a hydration
    // mismatch. Server-render an identical-looking box and swap in the
    // interactive checkbox once the page has hydrated (no size change).
    const checked = props.checked ?? props.defaultChecked ?? false
    return (
      <button
        type="button"
        role="checkbox"
        aria-checked={checked === "indeterminate" ? "mixed" : checked}
        id={props.id}
        disabled={props.disabled}
        data-slot="checkbox"
        data-state={checked === true ? "checked" : checked === "indeterminate" ? "indeterminate" : "unchecked"}
        className={cn(checkboxClassName, className)}
      >
        {checked === true ? (
          <span data-slot="checkbox-indicator" className="grid place-content-center text-current transition-none">
            <CheckIcon className="size-3.5" />
          </span>
        ) : null}
      </button>
    )
  }
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(checkboxClassName, className)}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="grid place-content-center text-current transition-none"
      >
        <CheckIcon className="size-3.5" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
