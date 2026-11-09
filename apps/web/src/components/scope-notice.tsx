import { api } from "@itam/convex/api";
import { useQuery } from "convex/react";
import { MapPin } from "lucide-react";

/** Shown to a person an admin limited to some locations (#66). Null for everyone else. */
export function ScopeNotice() {
  const access = useQuery(api.authz.getMyAccess, {});
  const scope = access && "locationScope" in access ? access.locationScope : null;
  if (!scope) return null;
  const names = scope.locations.map((row) => row.name);
  return (
    <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
      <MapPin className="size-4 shrink-0" />
      <span>
        You work in {names.length <= 3 ? names.join(", ") : `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`}{" "}
        and the locations under {names.length === 1 ? "it" : "them"}. Other locations are hidden.
      </span>
    </p>
  );
}

/** True when the signed-in person is limited to some locations. */
export function useScoped() {
  const access = useQuery(api.authz.getMyAccess, {});
  return Boolean(access && "locationScope" in access && access.locationScope);
}
