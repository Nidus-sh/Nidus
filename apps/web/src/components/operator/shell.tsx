import { Link, useRouterState } from "@tanstack/react-router";
import { api } from "@itam/convex/api";
import { useMutation } from "convex/react";
import { Building2, Inbox, KeyRound, LayoutDashboard, LogOut, ScrollText, SlidersHorizontal, UserPen } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EditNameDialog } from "~/components/edit-name-dialog";
import type { ReactNode } from "react";
import { BrandMark } from "~/components/brand-mark";
import { ThemeToggle } from "~/components/theme-toggle";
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
  SidebarProvider,
  SidebarTrigger,
} from "~/components/ui/sidebar";
import { authClient } from "~/lib/auth-client";

const items = [
  { to: "/platform", label: "Overview", icon: LayoutDashboard, exact: true },
  { to: "/platform/tenants", label: "Tenants", icon: Building2, exact: false },
  { to: "/platform/messages", label: "Messages", icon: Inbox, exact: false },
  { to: "/platform/settings", label: "Settings", icon: SlidersHorizontal, exact: false },
  { to: "/platform/operators", label: "Operators", icon: KeyRound, exact: false },
  { to: "/platform/audit", label: "Audit log", icon: ScrollText, exact: false },
] as const;

export function OperatorShell({
  displayName,
  email,
  children,
}: {
  displayName: string;
  email: string;
  children: ReactNode;
}) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [editing, setEditing] = useState(false);
  const updateName = useMutation(api.platformConsole.updateMyOperatorName);

  return (
    <SidebarProvider>
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton asChild size="lg" tooltip="Nidus platform">
                <Link to="/platform">
                  <BrandMark className="size-8 text-sidebar-primary" />
                  <span className="grid flex-1 text-left leading-tight">
                    <span className="truncate text-sm font-semibold tracking-tight">Nidus</span>
                    <span className="truncate text-xs text-sidebar-foreground/70">Platform operator</span>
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
                {items.map((item) => {
                  const active = item.exact ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`);
                  const Icon = item.icon;
                  return (
                    <SidebarMenuItem key={item.to}>
                      <SidebarMenuButton asChild isActive={active} tooltip={item.label}>
                        <Link to={item.to} aria-current={active ? "page" : undefined}>
                          <Icon />
                          <span>{item.label}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <div className="grid gap-1 px-2 py-1 group-data-[collapsible=icon]:hidden">
            <p className="truncate text-sm font-medium">{displayName}</p>
            <p className="truncate text-xs text-sidebar-foreground/70">{email}</p>
          </div>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset>
        <header className="flex h-14 items-center gap-2 border-b px-4">
          <SidebarTrigger />
          <Separator orientation="vertical" className="h-4" />
          <p className="truncate text-sm text-muted-foreground">
            {displayName}
            <span className="hidden sm:inline"> · {email}</span>
          </p>
          <div className="ml-auto flex items-center gap-2">
            <Button type="button" variant="ghost" size="icon" aria-label="Edit your name" title="Edit your name" onClick={() => setEditing(true)}>
              <UserPen />
            </Button>
            <ThemeToggle />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                void authClient.signOut().then(() => window.location.assign("/platform/sign-in"));
              }}
            >
              <LogOut data-icon="inline-start" />
              Sign out
            </Button>
          </div>
        </header>
        <div className="flex-1 px-4 py-6 md:px-6">{children}</div>
        <EditNameDialog
          open={editing}
          onOpenChange={setEditing}
          title="Your operator name"
          description="Shown in the operator console and the platform audit log. This writes an audit event."
          currentName={displayName}
          onSave={async (name) => {
            if (name === null) return;
            await updateName({ displayName: name });
            toast.success("Name saved.");
          }}
        />
      </SidebarInset>
    </SidebarProvider>
  );
}
