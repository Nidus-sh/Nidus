import { Avatar, AvatarFallback, AvatarImage } from "~/components/ui/avatar";
import { logoBackground } from "~/lib/brand-theme";
import { cn } from "~/lib/utils";

/**
 * A company logo in a rounded tile. With a logo background color the tile is
 * filled with it and the image gets padding so it does not touch the edge;
 * without one the tile stays transparent (the original look).
 */
export function CompanyLogo({
  logoUrl,
  backgroundColor,
  fallback,
  className,
  fallbackClassName,
}: {
  logoUrl: string | null | undefined;
  backgroundColor?: string | null;
  fallback: string;
  className?: string;
  fallbackClassName?: string;
}) {
  const fill = logoUrl ? logoBackground(backgroundColor) : null;
  return (
    <Avatar
      className={cn("rounded-md", fill && "p-1", className)}
      style={fill ? { backgroundColor: fill } : undefined}
      data-logo-background={fill ?? undefined}
    >
      {logoUrl ? <AvatarImage src={logoUrl} alt="" className="object-contain" /> : null}
      <AvatarFallback className={cn("rounded-md", fallbackClassName)}>{fallback}</AvatarFallback>
    </Avatar>
  );
}
