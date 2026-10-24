import { MEMBERSHIP_REFRESH_MS, type Permission } from "@itam/shared";
import type { CSSProperties, ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { useEffect } from "react";
import { ThemeToggle } from "~/components/theme-toggle";
import { Avatar, AvatarFallback, AvatarImage } from "~/components/ui/avatar";
import { Button } from "~/components/ui/button";
import { Separator } from "~/components/ui/separator";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarTrigger,
} from "~/components/ui/sidebar";
import { authClient } from "~/lib/auth-client";
import { brandCssVars } from "~/lib/brand-theme";
import { NAV_ITEMS, type NavItem } from "~/lib/navigation";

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
  const brand = company ? brandCssVars(company.primaryColor, company.accentColor) : null;

  useEffect(() => {
    const timer = window.setInterval(onRefreshAccess, MEMBERSHIP_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [onRefreshAccess]);

  return (
    <SidebarProvider style={brand ? (brand as CSSProperties) : undefined}>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild size="lg" tooltip={company?.brandName ?? "Nidus"}>
                <Link to="/dashboard">
                  <Avatar className="size-8 rounded-md">
                    {company?.logoUrl ? <AvatarImage src={company.logoUrl} alt="" className="object-contain" /> : null}
                    <AvatarFallback className="rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
                      {(company?.brandName ?? "IT").slice(0, 2).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <span className="grid flex-1 text-left leading-tight">
                    <span className="truncate font-mono text-[11px] tracking-[0.18em] text-sidebar-primary uppercase">
                      {company?.brandName ?? "Nidus"}
                    </span>
                    <span className="truncate text-sm font-medium">{company?.name ?? "Asset operations"}</span>
                  </span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {visible.map((item) =>
                  item.children && item.children.length > 0 ? (
                    <AdminNavGroup key={item.to} item={item} pathname={pathname} />
                  ) : (
                    <NavLeaf key={item.to} item={item} pathname={pathname} />
                  ),
                )}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <div className="grid gap-1 px-2 py-1 group-data-[collapsible=icon]:hidden">
            <p className="truncate text-sm font-medium">{displayName}</p>
            {email ? <p className="truncate text-xs text-sidebar-foreground/70">{email}</p> : null}
            <p className="text-xs text-sidebar-foreground/70">
              {roles.length > 0 ? roles.join(", ") : "No role"}
            </p>
          </div>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset>
        <header className="flex h-14 items-center gap-2 border-b px-4">
          <SidebarTrigger />
          <Separator orientation="vertical" className="h-4" />
          <p className="truncate text-sm text-muted-foreground">
            {company ? `${company.name} · roles come from this company's Entra groups` : "Organization sign-in"}
          </p>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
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
          </div>
        </header>
        <div className="flex-1 px-4 py-6 md:px-6">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}

function pathIsActive(pathname: string, to: string) {
  return pathname === to || pathname.startsWith(`${to}/`);
}

function NavLeaf({ item, pathname }: { item: NavItem; pathname: string }) {
  const active = pathIsActive(pathname, item.to);
  const Icon = item.icon;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={active} tooltip={item.label}>
        <Link to={item.to} aria-current={active ? "page" : undefined}>
          <Icon />
          <span>{item.label}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function AdminNavGroup({ item, pathname }: { item: NavItem; pathname: string }) {
  const children = item.children ?? [];
  const sectionActive = children.some((child) => pathIsActive(pathname, child.to));
  const Icon = item.icon;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={sectionActive} tooltip={item.label}>
        <Link to={item.to}>
          <Icon />
          <span>{item.label}</span>
        </Link>
      </SidebarMenuButton>
      <SidebarMenuSub>
        {children.map((child) => {
          const active = pathIsActive(pathname, child.to);
          const ChildIcon = child.icon;
          return (
            <SidebarMenuSubItem key={child.to}>
              <SidebarMenuSubButton asChild isActive={active}>
                <Link to={child.to} aria-current={active ? "page" : undefined}>
                  <ChildIcon />
                  <span>{child.label}</span>
                </Link>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          );
        })}
      </SidebarMenuSub>
    </SidebarMenuItem>
  );
}
