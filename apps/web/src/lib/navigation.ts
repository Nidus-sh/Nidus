import type { Permission } from "@itam/shared";
import {
  Boxes,
  ChartColumn,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  MapPin,
  Palette,
  Plug,
  Radar,
  Settings,
  Tags,
  Users,
  Warehouse,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  to:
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
    | "/admin/entra"
    | "/admin/integrations"
    | "/admin/branding";
  label: string;
  description: string;
  icon: LucideIcon;
  permission?: Permission;
  anyPermission?: Permission[];
};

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
    description: "Freshdesk links and reliability",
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
    description: "Entra group to role mappings",
    icon: Settings,
    permission: "admin.access",
  },
  {
    to: "/admin/entra",
    label: "Entra",
    description: "Microsoft tenant and app credentials",
    icon: KeyRound,
    permission: "admin.access",
  },
  {
    to: "/admin/integrations",
    label: "Integrations",
    description: "Intune and Datto sync health",
    icon: Plug,
    permission: "admin.access",
  },
  {
    to: "/admin/branding",
    label: "Branding",
    description: "Name, logo, and colors for this company",
    icon: Palette,
    permission: "admin.access",
  },
];
