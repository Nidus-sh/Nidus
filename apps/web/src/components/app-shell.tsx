import { MEMBERSHIP_REFRESH_MS, type Permission } from "@itam/shared";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { api } from "@itam/convex/api";
import { useMutation } from "convex/react";
import { ChevronDown, ChevronsUpDown, Ellipsis, LogOut, Menu, Palette, SlidersHorizontal, UserPen } from "lucide-react";
import { toast } from "sonner";
import { EditNameDialog } from "~/components/edit-name-dialog";
import { useEffect, useState } from "react";
import { ThemeMenuGroup, useThemeChoice } from "~/components/theme-toggle";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "~/components/ui/avatar";
import { Button } from "~/components/ui/button";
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
import { CompanyLogo } from "~/components/company-logo";
import { AppearanceDialog } from "~/components/appearance-dialog";
import { useCompanyTheme } from "~/hooks/use-company-theme";
import { useCompanyFavicon } from "~/hooks/use-company-favicon";
import { activeNavLabel, mobileTabItems, navSections, visibleNavItems, type NavItem, type NavSection } from "~/lib/navigation";
import { GlobalSearchProvider, SearchTrigger } from "~/components/global-search";
import { InstallAppMenuItem, InstallBanner, IosInstallDialog, useInstallAction } from "~/components/pwa";

export function AppShell({
  displayName,
  email,
  roles,
  permissions,
  company,
  onRefreshAccess,
  nameProfile,
  children,
  companyColors,
  appearance,
}: {
  displayName: string;
  email: string | null;
  roles: string[];
  /** Whether the name was edited in Nidus and the latest Entra name, if any. */
  nameProfile?: { customName: boolean; directoryDisplayName: string | null };
  permissions: Permission[];
  company: {
    brandName: string;
    name: string;
    primaryColor: string;
    accentColor: string;
    logoUrl: string | null;
    logoBackgroundColor?: string | null;
    slug?: string;
    faviconUrl?: string | null;
    faviconBackgroundColor?: string | null;
    faviconUseLogo?: boolean;
    ssoAddonEnabled?: boolean;
  } | null;
  /** Company admin branding, the default for "My colors". */
  companyColors?: { primaryColor: string; accentColor: string } | null;
  /** The user's own color overrides, null when they follow the company. */
  appearance?: { primaryColor: string | null; accentColor: string | null } | null;
  onRefreshAccess: () => void;
  children: ReactNode;
}) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const visible = visibleNavItems(permissions, company?.ssoAddonEnabled);
  const [preview, setPreview] = useState<{ primaryColor: string; accentColor: string } | null>(null);
  const brand = useCompanyTheme(preview ?? company);
  useCompanyFavicon(company?.slug ? { ...company, slug: company.slug } : null);
  const { install, hintOpen, setHintOpen } = useInstallAction();
  const tabs = mobileTabItems(visible);
  const sections = navSections(visible);
  const appTitle = company?.brandName ?? "Nidus";

  // iOS reads this when "Add to Home Screen" is tapped, so the icon label is the company brand.
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
    if (meta) meta.content = appTitle;
  }, [appTitle]);

  useEffect(() => {
    const timer = window.setInterval(onRefreshAccess, MEMBERSHIP_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [onRefreshAccess]);

  return (
    <SidebarProvider className={brand ? "brand-tint" : undefined} style={brand ? (brand as CSSProperties) : undefined}>
      <GlobalSearchProvider sections={sections} permissions={permissions}>
      <Sidebar collapsible="icon" variant="floating">
        <SidebarHeader>
          <div className="flex items-center gap-1 group-data-[collapsible=icon]:flex-col">
            <SidebarMenu className="min-w-0 flex-1 group-data-[collapsible=icon]:flex-none">
            <SidebarMenuItem>
              <SidebarMenuButton asChild size="lg" tooltip={company?.brandName ?? "Nidus"}>
                <Link to="/dashboard">
                  <CompanyLogo
                    className="size-8"
                    logoUrl={company?.logoUrl}
                    backgroundColor={company?.logoBackgroundColor}
                    fallback={(company?.brandName ?? "IT").slice(0, 2).toUpperCase()}
                    fallbackClassName="bg-sidebar-primary text-sidebar-primary-foreground"
                  />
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
            <SidebarTrigger className="shrink-0 max-md:size-10" aria-label="Toggle navigation" />
          </div>
          <SidebarSearch />
        </SidebarHeader>
        <SidebarContent>
          {sections.map((section) => (
            <NavSectionGroup key={section.key} section={section} pathname={pathname} />
          ))}
        </SidebarContent>
        <SidebarFooter>
          <UserMenu
            displayName={displayName}
            email={email}
            roles={roles}
            nameProfile={nameProfile}
            colors={
              company
                ? {
                    company: companyColors ?? company,
                    current: company,
                    hasOverride: Boolean(appearance),
                    brandName: company.brandName,
                    name: company.name,
                    onPreview: setPreview,
                  }
                : null
            }
            onInstall={() => void install()}
          />
        </SidebarFooter>
      </Sidebar>
      <CloseMobileNavOnNavigate pathname={pathname} />
      <IosInstallDialog open={hintOpen} onOpenChange={setHintOpen} />
      <SidebarInset className="min-w-0" data-theme-color-source="">
        <MobileTopBar
          title={activeNavLabel(pathname, visible) ?? company?.brandName ?? "Nidus"}
          companyName={company ? company.name : "Organization sign-in"}
        />
        <div className="hidden px-4 pt-4 md:block md:px-6">
          <p className="truncate text-xs text-muted-foreground">
            {company ? company.name : "Organization sign-in"}
          </p>
        </div>
        <div className="flex-1 px-4 pt-3 pb-6 max-md:pr-[max(1rem,env(safe-area-inset-right))] max-md:pb-[calc(5.5rem+env(safe-area-inset-bottom))] max-md:pl-[max(1rem,env(safe-area-inset-left))] md:px-6">
          <InstallBanner onInstall={() => void install()} />
          {children}
        </div>
        <MobileTabBar tabs={tabs} pathname={pathname} />
      </SidebarInset>
      </GlobalSearchProvider>
    </SidebarProvider>
  );
}

/**
 * Phone-width bar. Below `md` the sidebar is an off-canvas sheet, and the
 * trigger inside the sidebar header is hidden with it, so without this bar
 * there is no way to open navigation on a phone.
 */
function MobileTopBar({ title, companyName }: { title: string; companyName: string }) {
  return (
    <header className="sticky top-0 z-20 flex min-h-14 items-center gap-2 border-b bg-background/95 pt-[env(safe-area-inset-top)] pr-[max(0.5rem,env(safe-area-inset-right))] pl-[max(0.5rem,env(safe-area-inset-left))] backdrop-blur supports-[backdrop-filter]:bg-background/80 md:hidden">
      <OpenNavButton />
      <div className="grid min-w-0 leading-tight">
        <span className="truncate text-sm font-semibold">{title}</span>
        <span className="truncate text-xs text-muted-foreground">{companyName}</span>
      </div>
      <SearchTrigger compact className="ml-auto" />
    </header>
  );
}

function OpenNavButton() {
  const { openMobile, setOpenMobile } = useSidebar();
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      data-sidebar="trigger"
      className="size-11 shrink-0 [&_svg]:size-5!"
      aria-label="Open navigation"
      aria-expanded={openMobile}
      onClick={() => setOpenMobile(true)}
    >
      <Menu />
    </Button>
  );
}

/**
 * Phone bottom navigation: the main destinations one thumb-tap away, plus
 * "More" for the full sidebar. Hidden at `md` and up, and while typing (so
 * it does not ride on top of the on-screen keyboard).
 */
function MobileTabBar({ tabs, pathname }: { tabs: NavItem[]; pathname: string }) {
  const { openMobile, setOpenMobile } = useSidebar();
  const anyActive = tabs.some((tab) => pathIsActive(pathname, tab.to));
  return (
    <nav
      aria-label="Main"
      className="mobile-tabbar fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-background/85 md:hidden"
    >
      <ul className="mx-auto grid max-w-lg" style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}>
        {tabs.map((tab) => {
          const active = pathIsActive(pathname, tab.to);
          const Icon = tab.icon;
          return (
            <li key={tab.to}>
              <Link
                to={tab.to}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium outline-none focus-visible:bg-accent ${
                  active ? "text-primary" : "text-muted-foreground"
                }`}
              >
                <span
                  className={`grid h-7 w-12 place-items-center rounded-full transition-colors ${active ? "bg-primary/12" : ""}`}
                >
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="max-w-full truncate">{tab.label}</span>
              </Link>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            aria-label="More navigation"
            aria-expanded={openMobile}
            onClick={() => setOpenMobile(true)}
            className={`flex min-h-14 w-full flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium outline-none focus-visible:bg-accent ${
              anyActive ? "text-muted-foreground" : "text-primary"
            }`}
          >
            <span className={`grid h-7 w-12 place-items-center rounded-full ${anyActive ? "" : "bg-primary/12"}`}>
              <Ellipsis className="size-5" aria-hidden />
            </span>
            <span>More</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}

/** Close the mobile navigation sheet after a link in it is followed. */
function CloseMobileNavOnNavigate({ pathname }: { pathname: string }) {
  const { isMobile, setOpenMobile } = useSidebar();
  useEffect(() => {
    if (isMobile) {
      setOpenMobile(false);
    }
  }, [pathname, isMobile, setOpenMobile]);
  return null;
}

function pathIsActive(pathname: string, to: string) {
  return pathname === to || pathname.startsWith(`${to}/`);
}

function NavLeaf({ item, pathname }: { item: NavItem; pathname: string }) {
  const active = pathIsActive(pathname, item.to);
  const Icon = item.icon;
  // Scan stays on the phone tab bar and in the phone sheet. The persistent
  // sidebar (md and up) is for desk work, so the camera entry is hidden there.
  return (
    <SidebarMenuItem className={item.to === "/scan" ? "md:hidden" : undefined}>
      <SidebarMenuButton asChild isActive={active} tooltip={item.label} className="max-md:h-11">
        <Link to={item.to} aria-current={active ? "page" : undefined}>
          <Icon />
          <span>{item.label}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

const SECTION_STATE_KEY = "nidus.sidebar.sections";

function readClosedSections(): string[] {
  try {
    const raw = window.localStorage.getItem(SECTION_STATE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}

function writeClosedSections(keys: string[]) {
  try {
    window.localStorage.setItem(SECTION_STATE_KEY, JSON.stringify(keys));
  } catch {
    // Private windows and blocked storage just forget the choice.
  }
}

/**
 * One collapsible sidebar section. The section holding the current page is
 * always open. In the icon-only sidebar the headings are hidden, so every
 * section stays open and all icons show.
 */
function NavSectionGroup({ section, pathname }: { section: NavSection; pathname: string }) {
  const { state, isMobile } = useSidebar();
  const containsActive = section.items.some((item) => pathIsActive(pathname, item.to));
  const [open, setOpen] = useState(true);
  useEffect(() => {
    setOpen(!readClosedSections().includes(section.key));
  }, [section.key]);
  const iconOnly = state === "collapsed" && !isMobile;
  const shown = iconOnly || containsActive || open;
  const toggle = (next: boolean) => {
    setOpen(next);
    const closed = new Set(readClosedSections());
    if (next) closed.delete(section.key);
    else closed.add(section.key);
    writeClosedSections([...closed]);
  };
  return (
    <Collapsible open={shown} onOpenChange={toggle} className="group/section">
      <SidebarGroup className="py-1">
        <SidebarGroupLabel asChild>
          <CollapsibleTrigger
            className="w-full gap-1 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            disabled={containsActive}
            aria-label={`${section.label} section`}
          >
            {section.label}
            <ChevronDown
              className={`ml-auto transition-transform duration-200 ${shown ? "" : "-rotate-90"} ${containsActive ? "opacity-40" : ""}`}
            />
          </CollapsibleTrigger>
        </SidebarGroupLabel>
        <CollapsibleContent>
          <SidebarGroupContent>
            <SidebarMenu>
              {section.items.map((item) => (
                <NavLeaf key={item.to} item={item} pathname={pathname} />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  );
}

/** Search box under the logo; a search icon with a tooltip in the icon-only sidebar. */
function SidebarSearch() {
  const { state, isMobile } = useSidebar();
  if (state === "collapsed" && !isMobile) {
    return (
      <SidebarMenu>
        <SidebarMenuItem>
          <SearchIconButton />
        </SidebarMenuItem>
      </SidebarMenu>
    );
  }
  return <SearchTrigger />;
}

function SearchIconButton() {
  return (
    <SearchTrigger
      compact
      className="size-8 rounded-md text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-sidebar-ring [&_svg]:size-4"
    />
  );
}

function UserMenu({
  displayName,
  email,
  roles,
  nameProfile,
  colors,
  onInstall,
}: {
  displayName: string;
  email: string | null;
  roles: string[];
  nameProfile?: { customName: boolean; directoryDisplayName: string | null };
  colors: Omit<ComponentProps<typeof AppearanceDialog>, "open" | "onOpenChange"> | null;
  onInstall: () => void;
}) {
  const [colorsOpen, setColorsOpen] = useState(false);
  const { choice, setChoice } = useThemeChoice();
  const [editing, setEditing] = useState(false);
  const updateName = useMutation(api.profile.updateMyDisplayName);
  return (
    <SidebarMenu>
      <EditNameDialog
        open={editing}
        onOpenChange={setEditing}
        title="Your profile"
        description="This name shows in people lists, assignments, and the activity log for this company."
        currentName={displayName}
        directoryName={nameProfile?.directoryDisplayName ?? null}
        customName={nameProfile?.customName ?? false}
        onSave={async (name) => {
          await updateName({ displayName: name });
          toast.success("Name saved.");
        }}
      />
      {colors ? <AppearanceDialog open={colorsOpen} onOpenChange={setColorsOpen} {...colors} /> : null}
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
                {email ? (
                  <span className="truncate text-xs text-sidebar-foreground/70">{email}</span>
                ) : null}
              </span>
              <ChevronsUpDown className="ml-auto group-data-[collapsible=icon]:hidden" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-60">
            <DropdownMenuLabel className="grid gap-0.5">
              <span className="truncate text-sm font-medium text-foreground">{displayName}</span>
              {email ? (
                <span className="truncate text-xs font-normal text-muted-foreground">{email}</span>
              ) : null}
              <span className="truncate text-xs font-normal text-muted-foreground">
                {roles.length > 0 ? roles.join(", ") : "No role"}
              </span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setEditing(true)}>
              <UserPen />
              Edit name
            </DropdownMenuItem>
            {colors ? (
              <DropdownMenuItem onSelect={() => setColorsOpen(true)}>
                <Palette />
                My colors
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem asChild>
              <Link to="/dashboard/customize">
                <SlidersHorizontal />
                Customize dashboard
              </Link>
            </DropdownMenuItem>
            <InstallAppMenuItem onInstall={onInstall} />
            <DropdownMenuSeparator />
            <ThemeMenuGroup choice={choice} setChoice={setChoice} />
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                void authClient.signOut({
                  fetchOptions: {
                    onSuccess: () => {
                      window.location.assign("/sign-in");
                    },
                  },
                });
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
