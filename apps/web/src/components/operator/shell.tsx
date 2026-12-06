import { Link, useRouterState } from "@tanstack/react-router";
import { api } from "@itam/convex/api";
import { useMutation } from "convex/react";
import { Bug, Building2, ChevronsUpDown, Inbox, KeyRound, LayoutDashboard, Lightbulb, LogOut, Menu, MessageSquareHeart, Package, ScrollText, SlidersHorizontal, TriangleAlert, type LucideIcon, UserPen } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { ReactNode } from "react";
import { BrandMark } from "~/components/brand-mark";
import { EditNameDialog } from "~/components/edit-name-dialog";
import { ThemeMenuGroup, useThemeChoice } from "~/components/theme-toggle";
import { Avatar, AvatarFallback } from "~/components/ui/avatar";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "~/components/ui/sidebar";
import { authClient } from "~/lib/auth-client";

type OperatorNavItem = { to: string; label: string; icon: LucideIcon; exact?: boolean };

const sections: Array<{ label: string; items: OperatorNavItem[] }> = [
  {
    label: "Console",
    items: [
      { to: "/platform", label: "Overview", icon: LayoutDashboard, exact: true },
      { to: "/platform/tenants", label: "Tenants", icon: Building2 },
    ],
  },
  {
    label: "Feedback",
    items: [
      { to: "/platform/messages", label: "Messages", icon: Inbox },
      { to: "/platform/feature-requests", label: "Feature requests", icon: Lightbulb },
      { to: "/platform/bug-reports", label: "Bug reports", icon: Bug },
      { to: "/platform/demo-feedback", label: "Demo feedback", icon: MessageSquareHeart },
    ],
  },
  {
    label: "Platform",
    items: [
      { to: "/platform/settings", label: "Settings", icon: SlidersHorizontal },
      { to: "/platform/apps", label: "Apps", icon: Package },
      { to: "/platform/operators", label: "Operators", icon: KeyRound },
      { to: "/platform/audit", label: "Audit log", icon: ScrollText },
      { to: "/platform/errors", label: "Errors", icon: TriangleAlert },
    ],
  },
];

function isActive(pathname: string, item: OperatorNavItem) {
  return item.exact ? pathname === item.to || pathname === `${item.to}/` : pathname === item.to || pathname.startsWith(`${item.to}/`);
}

/** Operator console frame. Same shape as the company app shell: floating sidebar, sections, user menu at the bottom. */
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
  const activeLabel = sections.flatMap((section) => section.items).find((item) => isActive(pathname, item))?.label ?? "Platform";

  return (
    <SidebarProvider>
      <Sidebar collapsible="icon" variant="floating">
        <SidebarHeader>
          <div className="flex items-center gap-1 group-data-[collapsible=icon]:flex-col">
            <SidebarMenu className="min-w-0 flex-1 group-data-[collapsible=icon]:flex-none">
              <SidebarMenuItem>
                <SidebarMenuButton asChild size="lg" tooltip="Nidus platform">
                  <Link to="/platform">
                    <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-sidebar-primary/15 text-sidebar-primary">
                      <BrandMark className="size-6" />
                    </span>
                    <span className="grid flex-1 text-left leading-tight">
                      <span className="truncate font-mono text-[11px] tracking-[0.18em] text-sidebar-primary uppercase">Nidus</span>
                      <span className="truncate text-sm font-medium">Platform console</span>
                    </span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
            <SidebarTrigger className="shrink-0 max-md:size-10" aria-label="Toggle navigation" />
          </div>
        </SidebarHeader>
        <SidebarContent>
          {sections.map((section) => (
            <SidebarGroup key={section.label} className="py-1">
              <SidebarGroupLabel>{section.label}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {section.items.map((item) => {
                    const active = isActive(pathname, item);
                    const Icon = item.icon;
                    return (
                      <SidebarMenuItem key={item.to}>
                        <SidebarMenuButton asChild isActive={active} tooltip={item.label} className="max-md:h-11">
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
          ))}
        </SidebarContent>
        <SidebarFooter>
          <OperatorMenu displayName={displayName} email={email} />
        </SidebarFooter>
      </Sidebar>
      <CloseMobileNavOnNavigate pathname={pathname} />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-20 flex min-h-14 items-center gap-2 border-b bg-background/95 pt-[env(safe-area-inset-top)] pr-2 pl-2 backdrop-blur supports-[backdrop-filter]:bg-background/80 md:hidden">
          <OpenNavButton />
          <div className="grid min-w-0 leading-tight">
            <span className="truncate text-sm font-semibold">{activeLabel}</span>
            <span className="truncate text-xs text-muted-foreground">Nidus platform</span>
          </div>
        </header>
        <div className="hidden px-4 pt-4 md:block md:px-6">
          <p className="truncate text-xs text-muted-foreground">Nidus platform</p>
        </div>
        <div className="flex-1 px-4 pt-3 pb-8 md:px-6">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}

function OpenNavButton() {
  const { openMobile, setOpenMobile } = useSidebar();
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="size-11 shrink-0 [&_svg]:size-5!"
      aria-label="Open navigation"
      aria-expanded={openMobile}
      onClick={() => setOpenMobile(true)}
    >
      <Menu />
    </Button>
  );
}

function CloseMobileNavOnNavigate({ pathname }: { pathname: string }) {
  const { isMobile, setOpenMobile } = useSidebar();
  useEffect(() => {
    if (isMobile) {
      setOpenMobile(false);
    }
  }, [pathname, isMobile, setOpenMobile]);
  return null;
}

function OperatorMenu({ displayName, email }: { displayName: string; email: string }) {
  const [editing, setEditing] = useState(false);
  const updateName = useMutation(api.platformConsole.updateMyOperatorName);
  const { choice, setChoice } = useThemeChoice();
  return (
    <SidebarMenu>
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
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" tooltip={displayName}>
              <Avatar className="size-8 rounded-md">
                <AvatarFallback className="rounded-md bg-sidebar-primary text-sidebar-primary-foreground">
                  {displayName.slice(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <span className="grid flex-1 text-left leading-tight">
                <span className="truncate text-sm font-medium">{displayName}</span>
                <span className="truncate text-xs text-sidebar-foreground/70">{email}</span>
              </span>
              <ChevronsUpDown className="ml-auto group-data-[collapsible=icon]:hidden" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-60">
            <DropdownMenuLabel className="grid gap-0.5">
              <span className="truncate text-sm font-medium text-foreground">{displayName}</span>
              <span className="truncate text-xs font-normal text-muted-foreground">{email}</span>
              <span className="truncate text-xs font-normal text-muted-foreground">Platform operator</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setEditing(true)}>
              <UserPen />
              Edit name
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link to="/platform/operators">
                <KeyRound />
                Passkeys and two-factor
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <ThemeMenuGroup choice={choice} setChoice={setChoice} />
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                void authClient.signOut().then(() => window.location.assign("/platform/sign-in"));
              }}
            >
              <LogOut />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
