import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { AdminSectionNav } from "~/components/admin-section-nav";

export const Route = createFileRoute("/_app/admin")({
  beforeLoad: ({ location }) => {
    const path = location.pathname.replace(/\/+$/, "") || "/";
    if (path === "/admin") {
      throw redirect({ to: "/admin/groups" });
    }
  },
  component: AdminLayout,
});

function AdminLayout() {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <p className="text-xs font-medium tracking-[0.14em] text-muted-foreground uppercase">
          Administration
        </p>
        <AdminSectionNav />
      </div>
      <Outlet />
    </div>
  );
}
