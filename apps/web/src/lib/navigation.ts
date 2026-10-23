import type { Permission } from "@itam/shared";
import {
  Boxes,
  ChartColumn,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  Radar,
  Settings,
  Users,
  Warehouse,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  to:
    | "/dashboard"
    | "/assets"
    | "/inventory"
    | "/discovery"
    | "/people"
    | "/support"
    | "/reports"
    | "/admin/groups"
    | "/admin/entra";
  label: string;
  description: string;
  icon: LucideIcon;
  permission?: Permission;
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
];
