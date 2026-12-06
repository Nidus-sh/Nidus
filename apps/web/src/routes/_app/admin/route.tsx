import { api } from "@itam/convex/api";
import { createFileRoute, Navigate, Outlet, useRouterState } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { PageSkeleton } from "~/components/loading";
import { AdminSectionNav } from "~/components/admin-section-nav";
import { adminLandingPath } from "~/lib/navigation";

export const Route = createFileRoute("/_app/admin")({
  component: AdminLayout,
});

function AdminLayout() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const access = useQuery(api.authz.getMyAccess, {});
  const isIndex = pathname === "/admin" || pathname === "/admin/";

  if (isIndex) {
    if (access === undefined) {
      return <PageSkeleton variant="settings" label="Loading administration…" />;
    }
    return <Navigate to={adminLandingPath(access.company?.ssoAddonEnabled)} />;
  }

  return (
    <div className="flex flex-col gap-6">
      <AdminSectionNav />
      <Outlet />
    </div>
  );
}
