import { Link } from "@tanstack/react-router";
import { Button } from "~/components/ui/button";

export function AdminSectionNav({
  current,
}: {
  current: "groups" | "entra" | "branding" | "integrations";
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button asChild variant={current === "groups" ? "secondary" : "outline"} size="sm">
        <Link to="/admin/groups">Group mappings</Link>
      </Button>
      <Button asChild variant={current === "entra" ? "secondary" : "outline"} size="sm">
        <Link to="/admin/entra">Entra sign-in</Link>
      </Button>
      <Button asChild variant={current === "integrations" ? "secondary" : "outline"} size="sm">
        <Link to="/admin/integrations">Integrations</Link>
      </Button>
      <Button asChild variant={current === "branding" ? "secondary" : "outline"} size="sm">
        <Link to="/admin/branding">Branding</Link>
      </Button>
    </div>
  );
}
