export const ROLE_KEYS = [
  "admin",
  "manager",
  "tech",
  "inventory",
  "viewer",
] as const;

export type RoleKey = (typeof ROLE_KEYS)[number];

export const PERMISSIONS = [
  "assets.read",
  "assets.write",
  "assets.assign",
  "assets.archive",
  "inventory.read",
  "inventory.write",
  "discovery.read",
  "discovery.approve",
  "people.read",
  "people.write",
  "support.read",
  "support.write",
  "reports.read",
  "admin.access",
  "notifications.read",
  "acknowledgments.respond",
  "projects.read",
  "projects.write",
  "timesheets.approve",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_DETAILS: Record<
  RoleKey,
  { name: string; description: string }
> = {
  admin: {
    name: "Admin",
    description:
      "Maps Entra security groups and holds every Nidus permission, including integrations and audit.",
  },
  manager: {
    name: "Manager",
    description:
      "Runs catalog, custody, discovery approval, and reporting. Cannot change group mappings.",
  },
  tech: {
    name: "Tech",
    description:
      "Field technician. Looks up and assigns assets, records support context, and reads stock.",
  },
  inventory: {
    name: "Inventory",
    description:
      "Receives, issues, transfers, and counts quantity-based stock. Reads assets.",
  },
  viewer: {
    name: "Viewer",
    description:
      "Read-only access to assets, stock, people, support, and reports.",
  },
};

export const PERMISSION_LABELS: Record<Permission, string> = {
  "assets.read": "View assets",
  "assets.write": "Create and edit assets",
  "assets.assign": "Assign and return assets",
  "assets.archive": "Archive assets",
  "inventory.read": "View stock",
  "inventory.write": "Move stock",
  "discovery.read": "View the discovery queue",
  "discovery.approve": "Approve discovery matches",
  "people.read": "View people and custody history",
  "people.write": "Edit directory people in Nidus",
  "support.read": "View linked tickets",
  "support.write": "Link tickets and record reviews",
  "reports.read": "View reports",
  "admin.access": "Administer roles, groups, and integrations",
  "notifications.read": "View notifications",
  "acknowledgments.respond": "Sign or decline your own assignment acknowledgment",
  "projects.read": "View projects",
  "projects.write": "Create and edit projects and tasks",
  "timesheets.approve": "Approve and manage everyone's mileage and time",
};

const ALL_PERMISSIONS = PERMISSIONS;

export const ROLE_PERMISSIONS: Record<RoleKey, readonly Permission[]> = {
  admin: ALL_PERMISSIONS,
  manager: [
    "assets.read",
    "assets.write",
    "assets.assign",
    "assets.archive",
    "inventory.read",
    "inventory.write",
    "discovery.read",
    "discovery.approve",
    "people.read",
    "people.write",
    "support.read",
    "support.write",
    "reports.read",
    "notifications.read",
    "acknowledgments.respond",
    "projects.read",
    "projects.write",
    "timesheets.approve",
  ],
  tech: [
    "assets.read",
    "assets.write",
    "assets.assign",
    "inventory.read",
    "discovery.read",
    "people.read",
    "support.read",
    "support.write",
    "notifications.read",
    "acknowledgments.respond",
    "projects.read",
    "projects.write",
  ],
  inventory: [
    "assets.read",
    "inventory.read",
    "inventory.write",
    "notifications.read",
    "acknowledgments.respond",
    "projects.read",
  ],
  viewer: [
    "assets.read",
    "inventory.read",
    "people.read",
    "support.read",
    "reports.read",
    "notifications.read",
    "acknowledgments.respond",
    "projects.read",
  ],
};

export function isRoleKey(value: string): value is RoleKey {
  return (ROLE_KEYS as readonly string[]).includes(value);
}

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}
