import { MEMBERSHIP_REFRESH_MS, type Permission } from "@itam/shared";
import type { ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { useEffect } from "react";
import { Button } from "~/components/ui/button";
import { authClient } from "~/lib/auth-client";
import { NAV_ITEMS } from "~/lib/navigation";
import { cn } from "~/lib/utils";

export function AppShell({
  displayName,
  email,
  roles,
  permissions,
  company,
  onRefreshAccess,
  children,
}: {
  displayName: string;
  email: string | null;
  roles: string[];
  permissions: Permission[];
  company: {
    brandName: string;
    name: string;
    primaryColor: string;
    accentColor: string;
    logoUrl: string | null;
  } | null;
  onRefreshAccess: () => void;
  children: ReactNode;
}) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const visible = NAV_ITEMS.filter((item) => {
    if (item.anyPermission) {
      return item.anyPermission.some((permission) => permissions.includes(permission));
    }
    return !item.permission || permissions.includes(item.permission);
  });

  useEffect(() => {
    const timer = window.setInterval(onRefreshAccess, MEMBERSHIP_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [onRefreshAccess]);

  return (
    <div
      className="min-h-screen bg-background md:grid md:grid-cols-[240px_1fr]"
      style={{
        ["--primary" as string]: company?.primaryColor,
        ["--sidebar" as string]: company?.primaryColor,
        ["--ring" as string]: company?.accentColor,
        ["--sidebar-primary" as string]: company?.accentColor,
      }}
    >
      <aside className="flex flex-col bg-sidebar text-sidebar-foreground md:min-h-screen">
        <div className="flex items-baseline justify-between px-4 py-4 md:block">
          <Link to="/dashboard" className="flex items-center gap-2">
            {company?.logoUrl ? (
              <img src={company.logoUrl} alt="" className="size-8 rounded-md bg-white object-contain" />
            ) : null}
            <span>
              <p className="font-mono text-[11px] tracking-[0.18em] text-sidebar-primary uppercase">
                {company?.brandName ?? "ITAM"}
              </p>
              <p className="text-sm font-medium">{company?.name ?? "Asset operations"}</p>
            </span>
          </Link>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-3 md:flex-col md:overflow-visible md:px-2">
          {visible.map((item) => {
            const active = pathname === item.to || pathname.startsWith(`${item.to}/`);
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  "flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm",
                  active
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-sidebar-foreground/80 hover:bg-sidebar-accent/70",
                )}
              >
                <Icon className="size-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto hidden border-t border-sidebar-border p-4 md:block">
          <p className="truncate text-sm font-medium">{displayName}</p>
          {email ? (
            <p className="truncate text-xs text-sidebar-foreground/70">{email}</p>
          ) : null}
          <p className="mt-2 text-xs text-sidebar-foreground/70">
            {roles.length > 0 ? roles.join(", ") : "No role"}
          </p>
        </div>
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="flex items-center justify-between gap-3 border-b px-4 py-3 md:px-6">
          <p className="text-sm text-muted-foreground md:hidden">{displayName}</p>
          <p className="hidden text-sm text-muted-foreground md:block">
            {company ? `${company.name} · roles come from this company's Entra groups` : "Organization sign-in"}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void authClient.signOut({
                fetchOptions: {
                  onSuccess: () => {
                    window.location.assign("/sign-in");
                  },
                },
              });
            }}
          >
            <LogOut data-icon="inline-start" />
            Sign out
          </Button>
        </header>
        <div className="flex-1 px-4 py-6 md:px-6">{children}</div>
      </div>
    </div>
  );
}
