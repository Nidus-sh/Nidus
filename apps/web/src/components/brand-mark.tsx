import { PRODUCT_NAME } from "@itam/shared";

/** Nest mark. Uses currentColor so it follows the default theme in light and dark. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className} fill="none">
      <path
        d="M5.5 14.2c2.1-5.6 6-8.7 10.5-8.7s8.4 3.1 10.5 8.7"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M7.2 18.2c1.8 3.8 5 6 8.8 6s7-2.2 8.8-6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M10.6 19.6c1.2 2 3.1 3.1 5.4 3.1s4.2-1.1 5.4-3.1"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.72"
      />
      <circle cx="16" cy="14" r="2.15" fill="currentColor" />
    </svg>
  );
}

export function BrandLockup({
  className,
  markClassName,
  wordClassName,
}: {
  className?: string;
  markClassName?: string;
  wordClassName?: string;
}) {
  return (
    <span className={className ?? "inline-flex items-center gap-2 text-primary"}>
      <BrandMark className={markClassName ?? "size-7 shrink-0"} />
      <span className={wordClassName ?? "text-base font-semibold tracking-tight text-foreground"}>{PRODUCT_NAME}</span>
    </span>
  );
}
