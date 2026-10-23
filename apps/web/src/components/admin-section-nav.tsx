import { Link, useRouterState } from "@tanstack/react-router";
import { ADMIN_SECTIONS } from "~/lib/navigation";
import { Button } from "~/components/ui/button";

export function AdminSectionNav() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });

  return (
    <nav aria-label="Administration" className="flex flex-wrap gap-2">
      {ADMIN_SECTIONS.map((section) => {
        const active = pathname === section.to || pathname.startsWith(`${section.to}/`);
        return (
          <Button key={section.to} asChild variant={active ? "secondary" : "outline"} size="sm">
            <Link to={section.to} aria-current={active ? "page" : undefined}>
              {section.sectionLabel}
            </Link>
          </Button>
        );
      })}
    </nav>
  );
}
