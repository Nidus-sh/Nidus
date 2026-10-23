import { MEMBERSHIP_REFRESH_MS, type Permission } from "@itam/shared";
import type { ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { useEffect } from "react";
import { Button } from "~/components/ui/button";
import { authClient } from "~/lib/auth-client";
import { NAV_ITEMS, type NavItem } from "~/lib/navigation";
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
        <nav aria-label="Primary" className="flex gap-1 overflow-x-auto px-2 pb-3 md:flex-col md:overflow-visible md:px-2">
          {visible.map((item) =>
            item.children && item.children.length > 0 ? (
              <AdminNavGroup key={item.to} item={item} pathname={pathname} />
            ) : (
              <SidebarLink key={item.to} item={item} pathname={pathname} />
            ),
          )}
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

function pathIsActive(pathname: string, to: string) {
  return pathname === to || pathname.startsWith(`${to}/`);
}

function SidebarLink({
  item,
  pathname,
  nested = false,
}: {
  item: NavItem;
  pathname: string;
  nested?: boolean;
}) {
  const active = pathIsActive(pathname, item.to);
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm",
        nested && "md:py-1.5",
        active
          ? "bg-sidebar-accent text-sidebar-accent-foreground"
          : "text-sidebar-foreground/80 hover:bg-sidebar-accent/70",
      )}
    >
      <Icon className={nested ? "size-3.5" : "size-4"} />
      {item.label}
    </Link>
  );
}

function AdminNavGroup({ item, pathname }: { item: NavItem; pathname: string }) {
  const children = item.children ?? [];
  const sectionActive = children.some((child) => pathIsActive(pathname, child.to));
  const Icon = item.icon;
  return (
    <div className="flex shrink-0 items-stretch gap-1 md:flex-col">
      <Link
        to={item.to}
        className={cn(
          "flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm",
          sectionActive
            ? "font-medium text-sidebar-foreground"
            : "text-sidebar-foreground/80 hover:bg-sidebar-accent/70",
        )}
      >
        <Icon className="size-4" />
        {item.label}
      </Link>
      <div className="flex gap-1 border-l border-sidebar-border pl-1 md:ml-3 md:flex-col md:pl-1.5">
        {children.map((child) => (
          <SidebarLink key={child.to} item={child} pathname={pathname} nested />
        ))}
      </div>
    </div>
  );
}
