import type { Permission } from "@itam/shared";
import {
  Bell,
  Boxes,
  ChartColumn,
  KeyRound,
  LockKeyhole,
  LayoutDashboard,
  LifeBuoy,
  MapPin,
  Palette,
  Plug,
  Radar,
  ScrollText,
  Settings,
  Shield,
  Tags,
  Users,
  Warehouse,
  type LucideIcon,
} from "lucide-react";

export type NavPath =
  | "/dashboard"
  | "/assets"
  | "/categories"
  | "/locations"
  | "/inventory"
  | "/discovery"
  | "/people"
  | "/support"
  | "/reports"
  | "/admin/groups"
  | "/admin/users"
  | "/admin/entra"
  | "/admin/integrations"
  | "/admin/alerts"
  | "/admin/audit"
  | "/admin/branding"
  | "/admin/owner-recovery";

export type NavItem = {
  to: NavPath;
  label: string;
  description: string;
  icon: LucideIcon;
  permission?: Permission;
  anyPermission?: Permission[];
  children?: NavItem[];
};

export const ADMIN_SECTIONS = [
  {
    to: "/admin/users",
    label: "Users",
    sectionLabel: "Users",
    description: "Company people, passwords, and direct roles",
    icon: Users,
  },
  {
    to: "/admin/groups",
    label: "Groups",
    sectionLabel: "Group mappings",
    description: "Entra group to role mappings",
    icon: Shield,
  },
  {
    to: "/admin/entra",
    label: "Entra",
    sectionLabel: "Entra sign-in",
    description: "Microsoft tenant and app credentials",
    icon: KeyRound,
  },
  {
    to: "/admin/integrations",
    label: "Integrations",
    sectionLabel: "Integrations",
    description: "Intune, Datto, and Freshdesk",
    icon: Plug,
  },
  {
    to: "/admin/alerts",
    label: "Alerts",
    sectionLabel: "Alerts",
    description: "Alert rules and Teams webhook",
    icon: Bell,
  },
  {
    to: "/admin/audit",
    label: "Audit",
    sectionLabel: "Audit",
    description: "Audit log and recovery posture",
    icon: ScrollText,
  },
  {
    to: "/admin/branding",
    label: "Branding",
    sectionLabel: "Branding",
    description: "Name, logo, and colors for this company",
    icon: Palette,
  },
  {
    to: "/admin/owner-recovery",
    label: "Owner recovery",
    sectionLabel: "Owner recovery",
    description: "Email and verification-app sign-in for the company owner",
    icon: LockKeyhole,
  },
] as const satisfies ReadonlyArray<{
  to: NavPath;
  label: string;
  sectionLabel: string;
  description: string;
  icon: LucideIcon;
}>;

const adminChildren: NavItem[] = ADMIN_SECTIONS.map((section) => ({
  to: section.to,
  label: section.label,
  description: section.description,
  icon: section.icon,
}));

export const NAV_ITEMS: NavItem[] = [
  {
    to: "/dashboard",
    label: "Dashboard",
    description: "Tasks, access, and integration health",
    icon: LayoutDashboard,
  },
  {
    to: "/assets",
    label: "Assets",
    description: "Tagged devices and assignment history",
    icon: Boxes,
    permission: "assets.read",
  },
  {
    to: "/categories",
    label: "Categories",
    description: "Asset and stock categories and custom fields",
    icon: Tags,
    anyPermission: ["assets.read", "inventory.read"],
  },
  {
    to: "/locations",
    label: "Locations",
    description: "Offices, rooms, shelves, and bins",
    icon: MapPin,
    anyPermission: ["assets.read", "inventory.read"],
  },
  {
    to: "/inventory",
    label: "Inventory",
    description: "Quantity-based supplies and counts",
    icon: Warehouse,
    permission: "inventory.read",
  },
  {
    to: "/discovery",
    label: "Discovery",
    description: "Intune and Datto approval queue",
    icon: Radar,
    permission: "discovery.read",
  },
  {
    to: "/people",
    label: "People",
    description: "Entra directory and custody",
    icon: Users,
    permission: "people.read",
  },
  {
    to: "/support",
    label: "Support",
    description: "Freshdesk tickets and replacement reviews",
    icon: LifeBuoy,
    permission: "support.read",
  },
  {
    to: "/reports",
    label: "Reports",
    description: "Saved views and exports",
    icon: ChartColumn,
    permission: "reports.read",
  },
  {
    to: "/admin/groups",
    label: "Administration",
    description: "Sign-in, groups, integrations, and branding",
    icon: Settings,
    permission: "admin.access",
    children: adminChildren,
  },
];
