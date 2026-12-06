/**
 * The lived-in demo catalog: people, locations, assets with custody history,
 * stock with movements, tickets, discovery candidates, notifications, and
 * activity, plus a row or more in every optional module (lib/demoSeedModules.ts). Shared by the dev seed (`devSeed:run`, e.g. dev's `acme`) and the
 * public demo company (`demo.ts`), so both show the same data.
 */
import { ASSIGNMENT_ACK_TEXT_VERSION, buildSearchText, normalizeSerial } from "@itam/shared";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { parseDeltaPage } from "./directoryGraph";
import { fakeDepartmentCostCenter, fakeDirectory } from "./directoryFake";
import { seedModuleData } from "./demoSeedModules";
import { peopleSearchText } from "./directoryPeople";

const DAY = 24 * 60 * 60 * 1000;

/** Small deterministic PRNG so reruns on a fresh deployment look the same. */
function rng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type AssetModel = {
  make: string;
  model: string;
  vendor: string;
  costMinor: number;
  prefix: string;
  namePrefix: string;
  /** Present on "both" (Assets and stock) categories so each model also exists as a stock SKU. */
  sku?: string;
};
const ASSET_CATEGORIES: Array<{
  name: string;
  slug: string;
  description: string;
  kind: "asset" | "both";
  models: AssetModel[];
  count: number;
  warrantyYears: number;
  reorderPoint?: number;
}> = [
  {
    name: "Laptops", slug: "laptops", description: "Company issued notebooks.", kind: "both", count: 85, warrantyYears: 3, reorderPoint: 3,
    models: [
      { make: "Dell", model: "Latitude 7440", vendor: "CDW", costMinor: 164900, prefix: "LT", namePrefix: "LT", sku: "LT-DELL-7440" },
      { make: "Lenovo", model: "ThinkPad T14 Gen 4", vendor: "SHI", costMinor: 148900, prefix: "LT", namePrefix: "LT", sku: "LT-LEN-T14G4" },
      { make: "Apple", model: "MacBook Pro 14\" M3", vendor: "Apple Business", costMinor: 199900, prefix: "LT", namePrefix: "MBP", sku: "LT-APPL-MBP14" },
      { make: "Apple", model: "MacBook Air 13\" M2", vendor: "Apple Business", costMinor: 119900, prefix: "LT", namePrefix: "MBA", sku: "LT-APPL-MBA13" },
      { make: "HP", model: "EliteBook 840 G10", vendor: "CDW", costMinor: 139900, prefix: "LT", namePrefix: "LT", sku: "LT-HP-840G10" },
    ],
  },
  {
    name: "Desktops", slug: "desktops", description: "Fixed workstations and kiosks.", kind: "both", count: 18, warrantyYears: 3, reorderPoint: 2,
    models: [
      { make: "Dell", model: "OptiPlex 7010", vendor: "CDW", costMinor: 98900, prefix: "DT", namePrefix: "DT", sku: "DT-DELL-7010" },
      { make: "Apple", model: "Mac mini M2", vendor: "Apple Business", costMinor: 69900, prefix: "DT", namePrefix: "MINI", sku: "DT-APPL-MINI" },
    ],
  },
  {
    name: "Monitors", slug: "monitors", description: "External displays.", kind: "both", count: 70, warrantyYears: 3, reorderPoint: 3,
    models: [
      { make: "Dell", model: "U2723QE 27\" 4K", vendor: "CDW", costMinor: 57900, prefix: "MON", namePrefix: "MON", sku: "MON-DELL-27Q" },
      { make: "LG", model: "27UP850-W", vendor: "Amazon Business", costMinor: 44900, prefix: "MON", namePrefix: "MON", sku: "MON-LG-27UP" },
      { make: "Dell", model: "P2423D 24\"", vendor: "CDW", costMinor: 27900, prefix: "MON", namePrefix: "MON", sku: "MON-DELL-24P" },
    ],
  },
  {
    name: "Phones", slug: "phones", description: "Company mobile devices.", kind: "both", count: 28, warrantyYears: 1, reorderPoint: 2,
    models: [
      { make: "Apple", model: "iPhone 15", vendor: "Verizon", costMinor: 79900, prefix: "PH", namePrefix: "PH", sku: "PH-APPL-IP15" },
      { make: "Apple", model: "iPhone 14", vendor: "Verizon", costMinor: 69900, prefix: "PH", namePrefix: "PH", sku: "PH-APPL-IP14" },
      { make: "Samsung", model: "Galaxy S23", vendor: "T-Mobile", costMinor: 74900, prefix: "PH", namePrefix: "PH", sku: "PH-SAMS-S23" },
    ],
  },
  {
    name: "Tablets", slug: "tablets", description: "iPads and Android tablets.", kind: "both", count: 12, warrantyYears: 1, reorderPoint: 2,
    models: [
      { make: "Apple", model: "iPad 10th gen", vendor: "Apple Business", costMinor: 44900, prefix: "TAB", namePrefix: "TAB", sku: "TAB-APPL-IPAD" },
      { make: "Samsung", model: "Galaxy Tab S9", vendor: "Amazon Business", costMinor: 79900, prefix: "TAB", namePrefix: "TAB", sku: "TAB-SAMS-S9" },
    ],
  },
  {
    name: "Docking stations", slug: "docks", description: "USB-C and Thunderbolt docks.", kind: "both", count: 40, warrantyYears: 3, reorderPoint: 3,
    models: [
      { make: "Dell", model: "WD19S", vendor: "CDW", costMinor: 22900, prefix: "DCK", namePrefix: "DCK", sku: "DCK-DELL-WD19S" },
      { make: "CalDigit", model: "TS4", vendor: "Amazon Business", costMinor: 39999, prefix: "DCK", namePrefix: "DCK", sku: "DCK-CAL-TS4" },
    ],
  },
  {
    name: "Network gear", slug: "network", description: "Switches, access points, firewalls.", kind: "asset", count: 16, warrantyYears: 5,
    models: [
      { make: "Ubiquiti", model: "U6 Pro", vendor: "Ubiquiti Store", costMinor: 15900, prefix: "NET", namePrefix: "AP" },
      { make: "Cisco", model: "Catalyst 9200L-24P", vendor: "SHI", costMinor: 289900, prefix: "NET", namePrefix: "SW" },
      { make: "Fortinet", model: "FortiGate 60F", vendor: "SHI", costMinor: 89900, prefix: "NET", namePrefix: "FW" },
    ],
  },
  {
    name: "Printers", slug: "printers", description: "Shared printers and label printers.", kind: "asset", count: 8, warrantyYears: 2,
    models: [
      { make: "HP", model: "LaserJet Pro M404dn", vendor: "CDW", costMinor: 37900, prefix: "PRN", namePrefix: "PRN" },
      { make: "Brother", model: "QL-820NWB", vendor: "Amazon Business", costMinor: 21900, prefix: "PRN", namePrefix: "LBL" },
    ],
  },
  {
    name: "Conference room", slug: "av", description: "Room displays, cameras, speakerphones.", kind: "asset", count: 10, warrantyYears: 2,
    models: [
      { make: "Logitech", model: "Rally Bar", vendor: "CDW", costMinor: 349900, prefix: "AV", namePrefix: "AV" },
      { make: "Jabra", model: "Speak2 75", vendor: "Amazon Business", costMinor: 29900, prefix: "AV", namePrefix: "AV" },
      { make: "Samsung", model: "QM65C 65\" display", vendor: "CDW", costMinor: 179900, prefix: "AV", namePrefix: "AV" },
    ],
  },
];

const STOCK: Array<{ sku: string; name: string; unit: string; category: string; description?: string; reorderPoint?: number }> = [
  { sku: "CBL-USBC-1M", name: "USB-C to USB-C cable, 1 m", unit: "each", category: "cables", reorderPoint: 10 },
  { sku: "CBL-USBC-2M", name: "USB-C to USB-C cable, 2 m", unit: "each", category: "cables" },
  { sku: "CBL-HDMI-2M", name: "HDMI 2.1 cable, 2 m", unit: "each", category: "cables" },
  { sku: "CBL-DP-2M", name: "DisplayPort cable, 2 m", unit: "each", category: "cables" },
  { sku: "CBL-CAT6-3FT", name: "Cat6 patch cable, 3 ft", unit: "each", category: "cables" },
  { sku: "CBL-CAT6-7FT", name: "Cat6 patch cable, 7 ft", unit: "each", category: "cables", reorderPoint: 12 },
  { sku: "ADP-USBC-HDMI", name: "USB-C to HDMI adapter", unit: "each", category: "adapters" },
  { sku: "ADP-USBC-ETH", name: "USB-C to Ethernet adapter", unit: "each", category: "adapters" },
  { sku: "ADP-USBC-MULTI", name: "USB-C multiport hub", unit: "each", category: "adapters" },
  { sku: "PWR-65W-USBC", name: "65 W USB-C charger", unit: "each", category: "power", reorderPoint: 5 },
  { sku: "PWR-96W-USBC", name: "96 W USB-C charger (Mac)", unit: "each", category: "power" },
  { sku: "PWR-DELL-90W", name: "Dell 90 W barrel charger", unit: "each", category: "power" },
  { sku: "PWR-STRIP-6", name: "Surge protector, 6 outlet", unit: "each", category: "power" },
  { sku: "PER-KB-LOGI-MX", name: "Logitech MX Keys keyboard", unit: "each", category: "peripherals" },
  { sku: "PER-MS-LOGI-MX3", name: "Logitech MX Master 3S mouse", unit: "each", category: "peripherals" },
  { sku: "PER-KB-APPLE", name: "Apple Magic Keyboard", unit: "each", category: "peripherals" },
  { sku: "PER-HS-JABRA-EV2", name: "Jabra Evolve2 65 headset", unit: "each", category: "peripherals" },
  { sku: "PER-CAM-LOGI-C920", name: "Logitech C920 webcam", unit: "each", category: "peripherals" },
  { sku: "PER-STAND-LAPTOP", name: "Adjustable laptop stand", unit: "each", category: "peripherals" },
  { sku: "PER-ARM-MON-DUAL", name: "Dual monitor arm", unit: "each", category: "peripherals" },
  { sku: "SUP-TONER-HP-58A", name: "HP 58A toner cartridge", unit: "each", category: "consumables", reorderPoint: 1 },
  { sku: "SUP-LABEL-DK2205", name: "Brother DK-2205 label roll", unit: "roll", category: "consumables" },
  { sku: "SUP-ASSET-TAGS", name: "Asset tag labels, 500 pack", unit: "pack", category: "consumables" },
  { sku: "SUP-WIPES", name: "Screen cleaning wipes", unit: "box", category: "consumables" },
  { sku: "SUP-BATT-AA", name: "AA batteries, 24 pack", unit: "pack", category: "consumables" },
  { sku: "MEM-SSD-1TB", name: "1 TB NVMe SSD", unit: "each", category: "parts" },
  { sku: "MEM-RAM-16GB", name: "16 GB DDR5 SODIMM", unit: "each", category: "parts" },
  { sku: "SEC-YUBIKEY-5C", name: "YubiKey 5C NFC", unit: "each", category: "security" },
  { sku: "SEC-PRIVACY-14", name: "14\" privacy screen", unit: "each", category: "security" },
  { sku: "SEC-LOCK-KENS", name: "Kensington cable lock", unit: "each", category: "security" },
  { sku: "BAG-BACKPACK", name: "Company laptop backpack", unit: "each", category: "accessories" },
  { sku: "BAG-SLEEVE-14", name: "14\" laptop sleeve", unit: "each", category: "accessories" },
  { sku: "CASE-IPHONE-15", name: "iPhone 15 case", unit: "each", category: "accessories" },
];

function typedSignature(signerName: string, signedAt: number) {
  return {
    signatureFormat: "typed_name_v1",
    signaturePayload: JSON.stringify({ signerName, signedAt, textVersion: ASSIGNMENT_ACK_TEXT_VERSION }),
    acknowledgmentTextVersion: ASSIGNMENT_ACK_TEXT_VERSION,
  };
}

const STOCK_CATEGORIES: Record<string, string> = {
  cables: "Cables",
  adapters: "Adapters",
  power: "Power",
  peripherals: "Peripherals",
  consumables: "Consumables",
  parts: "Spare parts",
  security: "Security",
  accessories: "Accessories",
};

const TICKET_SUBJECTS: Array<{ subject: string; classification: "hardware" | "software" | "access" | "request" }> = [
  { subject: "Laptop will not wake from sleep", classification: "hardware" },
  { subject: "Battery drains in under two hours", classification: "hardware" },
  { subject: "External monitor flickers when docked", classification: "hardware" },
  { subject: "Keyboard keys sticking", classification: "hardware" },
  { subject: "Fan very loud during calls", classification: "hardware" },
  { subject: "Cracked screen after drop", classification: "hardware" },
  { subject: "Dock not detecting second display", classification: "hardware" },
  { subject: "Phone not charging", classification: "hardware" },
  { subject: "Teams crashes on startup", classification: "software" },
  { subject: "Outlook stuck on 'Updating'", classification: "software" },
  { subject: "VPN disconnects every few minutes", classification: "software" },
  { subject: "Need Adobe Acrobat Pro license", classification: "request" },
  { subject: "Request second monitor", classification: "request" },
  { subject: "Cannot access shared finance drive", classification: "access" },
  { subject: "MFA reset after new phone", classification: "access" },
  { subject: "Printer on 3rd floor jamming", classification: "hardware" },
];

type FakeIdentity = {
  id: string;
  displayName: string;
  mail: string;
  userPrincipalName: string;
  department: string;
  jobTitle: string;
};

/** Licensed, enabled members of the local fake directory (lib/directoryFake.ts), in a stable order. */
export function seedIdentities(count: number, domain?: string): FakeIdentity[] {
  return (fakeDirectory(undefined, domain) as Array<Record<string, unknown>>)
    .filter(
      (person) =>
        person.userType === "Member" &&
        person.accountEnabled === true &&
        Array.isArray(person.assignedLicenses) &&
        person.assignedLicenses.length > 0,
    )
    .slice(0, count)
    .map((person) => ({
      id: String(person.id),
      displayName: String(person.displayName),
      mail: String(person.mail),
      userPrincipalName: String(person.userPrincipalName),
      department: String(person.department ?? ""),
      jobTitle: String(person.jobTitle ?? ""),
    }));
}

/**
 * Inserts the fake directory (lib/directoryFake.ts) as directory people, the
 * way a first full sync would, linked to the seeded accounts by Entra id.
 * Guests are kept but excluded, as with the default settings.
 */
async function writeFakeDirectory(ctx: MutationCtx, tenantId: Id<"tenants">, now: number, domain?: string) {
  const { users } = parseDeltaPage({ value: fakeDirectory(undefined, domain) });
  const accounts = new Map<string, Id<"users">>();
  for (const account of await ctx.db.query("users").withIndex("by_tenant", (q) => q.eq("tenantId", tenantId)).take(1000)) {
    if (account.entraObjectId) accounts.set(account.entraObjectId, account._id);
  }
  const ids = new Map<string, Id<"directoryPeople">>();
  for (const user of users) {
    if (user.removed) continue;
    const userType = user.userType ?? "Member";
    const accountEnabled = user.accountEnabled ?? true;
    const userId = accounts.get(user.entraObjectId);
    const fields = {
      tenantId,
      entraObjectId: user.entraObjectId,
      displayName: user.displayName ?? user.userPrincipalName ?? "Directory user",
      mail: user.mail,
      userPrincipalName: user.userPrincipalName,
      jobTitle: user.jobTitle,
      department: user.department,
      officeLocation: user.officeLocation,
      companyName: user.companyName,
      employeeId: user.employeeId,
      costCenter: user.costCenter,
      division: user.division,
      managerEntraId: user.managerEntraId ?? undefined,
      accountEnabled,
      usageLocation: user.usageLocation,
      city: user.city,
      country: user.country,
      userType,
      status: accountEnabled ? ("active" as const) : ("disabled" as const),
      excluded: userType === "Guest",
      hasLicense: user.hasLicense,
      lastSyncedAt: now,
      userId,
      directoryValues: {
        displayName: user.displayName,
        jobTitle: user.jobTitle,
        department: user.department,
        officeLocation: user.officeLocation,
        costCenter: user.costCenter,
        managerEntraId: user.managerEntraId ?? undefined,
      },
      overrides: {},
      createdAt: now,
      updatedAt: now,
    };
    ids.set(user.entraObjectId, await ctx.db.insert("directoryPeople", { ...fields, searchText: peopleSearchText(fields) }));
  }
  for (const user of users) {
    const managerPersonId = user.managerEntraId ? ids.get(user.managerEntraId) : undefined;
    const personId = ids.get(user.entraObjectId);
    if (personId && managerPersonId) await ctx.db.patch(personId, { managerPersonId });
  }
  return ids.size;
}

/**
 * Fills a company with the demo catalog. `admin` receives the notifications
 * and is one of the actors in the history. `directory: "sync"` leaves the
 * directory rows to the fake Graph sync (dev); `"rows"` writes them here.
 */
export async function seedCompanyData(
  ctx: MutationCtx,
  tenantId: Id<"tenants">,
  admin: Doc<"users">,
  /** `emailDomain` replaces the fake directory's `contoso.example` (the demo uses DEMO_EMAIL_DOMAIN). */
  options: { directory: "sync" | "rows"; emailDomain?: string },
) {
  const rand = rng(20261105);
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(rand() * items.length)]!;
  const int = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
  const now = Date.now();
  const ago = (days: number) => now - Math.floor(days * DAY) - int(0, 8 * 60 * 60 * 1000);
  const stats: Record<string, number> = {};
  const bump = (key: string, by = 1) => {
    stats[key] = (stats[key] ?? 0) + by;
  };
  const audit = async (
    action: string,
    entityTable: string,
    entityId: string,
    createdAt: number,
    actorUserId: Id<"users"> | undefined,
    metadata?: Record<string, unknown>,
  ) => {
    await ctx.db.insert("auditEvents", {
      tenantId,
      action,
      entityTable,
      entityId,
      createdAt,
      ...(actorUserId ? { actorUserId } : {}),
      ...(metadata ? { metadataJson: JSON.stringify(metadata) } : {}),
    });
    bump("auditEvents");
  };

  // Locations: three offices, rooms, and a stockroom with shelves and bins.
  const loc = async (name: string, kind: "office" | "room" | "shelf" | "bin" | "other", code: string, parent?: { id: Id<"locations">; path: string; name: string }) => {
    const leaf = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const path = parent ? `${parent.path}/${leaf}` : `/${leaf}`;
    const id = await ctx.db.insert("locations", {
      tenantId,
      name,
      code,
      kind,
      path,
      isArchived: false,
      createdAt: ago(720),
      updatedAt: ago(200),
      ...(parent ? { parentId: parent.id } : {}),
    });
    bump("locations");
    return { id, path, name };
  };
  const hq = await loc("Chicago HQ", "office", "CHI");
  const austin = await loc("Austin", "office", "AUS");
  const remote = await loc("Remote", "other", "REM");
  const denver = await loc("Denver", "office", "DEN");
  const chiIt = await loc("IT Stockroom", "room", "CHI-IT", hq);
  const chiShelfA = await loc("Shelf A", "shelf", "CHI-IT-A", chiIt);
  const chiShelfB = await loc("Shelf B", "shelf", "CHI-IT-B", chiIt);
  const chiBin1 = await loc("Bin 1 (cables)", "bin", "CHI-IT-B1", chiShelfB);
  const chiBin2 = await loc("Bin 2 (adapters)", "bin", "CHI-IT-B2", chiShelfB);
  const chiRepair = await loc("Repair bench", "room", "CHI-RB", hq);
  const chiBoard = await loc("Boardroom", "room", "CHI-BRD", hq);
  const chiHuddle = await loc("Huddle 4A", "room", "CHI-4A", hq);
  const chiNet = await loc("MDF closet", "room", "CHI-MDF", hq);
  const ausIt = await loc("IT Cage", "room", "AUS-IT", austin);
  const ausConf = await loc("Lone Star room", "room", "AUS-LSR", austin);
  const ausNet = await loc("Network closet", "room", "AUS-NET", austin);
  const denIt = await loc("Supply closet", "room", "DEN-SUP", denver);
  const denNet = await loc("Server rack", "room", "DEN-NET", denver);
  const officeChoices = [hq, hq, hq, austin, austin, denver, remote];
  const stockLocations = [chiShelfA, chiBin1, chiBin2, ausIt, denIt];

  // People: Nidus accounts for people in the local fake directory, so the
  // hourly directory sync links them and keeps them active instead of
  // marking them departed. The sync owns the directory rows themselves.
  type Person = { userId: Id<"users">; name: string; email: string; dept: string; office: typeof hq; lifecycle: "active" | "offboarding" | "offboarded" };
  const people: Person[] = [];
  for (const [i, identity] of seedIdentities(64, options.emailDomain).entries()) {
    const lifecycle: Person["lifecycle"] = i >= 60 ? "offboarded" : i >= 57 ? "offboarding" : "active";
    const office = pick(officeChoices);
    const userId = await ctx.db.insert("users", {
      tenantId,
      betterAuthUserId: `seed:${identity.id}`,
      entraObjectId: identity.id,
      email: identity.mail,
      displayName: identity.displayName,
      userPrincipalName: identity.userPrincipalName,
      department: identity.department,
      jobTitle: identity.jobTitle,
      lifecycle,
      accountEnabled: lifecycle !== "offboarded",
      isArchived: false,
      createdAt: ago(int(30, 900)),
      updatedAt: ago(int(1, 30)),
      ...(lifecycle === "active" && rand() < 0.7 ? { lastSignInAt: ago(rand() * 10) } : {}),
    });
    bump("users");
    people.push({ userId, name: identity.displayName, email: identity.mail, dept: identity.department, office, lifecycle });
  }
  if (options.directory === "sync") {
    // The sync creates the directory rows and links them to these accounts.
    await ctx.scheduler.runAfter(0, internal.directory.syncAll, {});
  } else {
    // No Graph here (the public demo): write the same fake directory the
    // dev sync would, linked to these accounts.
    bump("directoryPeople", await writeFakeDirectory(ctx, tenantId, now, options.emailDomain));
  }
  const techs = people.filter((person) => person.dept === "Information Technology" && person.lifecycle === "active");
  const actorPool = [admin._id, ...techs.map((tech) => tech.userId)];
  const actor = () => pick(actorPool);
  const assignable = people.filter((person) => person.lifecycle !== "offboarded");

  // Categories.
  const categoryIds: Record<string, Id<"categories">> = {};
  for (const category of ASSET_CATEGORIES) {
    categoryIds[category.slug] = await ctx.db.insert("categories", {
      tenantId,
      name: category.name,
      slug: category.slug,
      description: category.description,
      kind: category.kind,
      isArchived: false,
      createdAt: ago(730),
      updatedAt: ago(400),
    });
    bump("categories");
  }
  for (const [slug, name] of Object.entries(STOCK_CATEGORIES)) {
    categoryIds[slug] = await ctx.db.insert("categories", {
      tenantId,
      name,
      slug: `stock-${slug}`,
      kind: "stock",
      isArchived: false,
      createdAt: ago(730),
      updatedAt: ago(400),
    });
    bump("categories");
  }

  // Hardware stock SKUs for "both" (Assets and stock) categories so New Asset and
  // Issue as assets have real stocked models to pull from. Uses its own PRNG so
  // the rest of the seed stays deterministic and identical.
  const hwRand = rng(20261125);
  const hwInt = (min: number, max: number) => min + Math.floor(hwRand() * (max - min + 1));
  const hwAgo = (days: number) => now - Math.floor(days * DAY) - hwInt(0, 8 * 60 * 60 * 1000);
  const hwActor = () => actorPool[Math.floor(hwRand() * actorPool.length)]!;
  const modelStockItemIds = new Map<string, Id<"stockItems">>();
  let hwIndex = 0;
  for (const category of ASSET_CATEGORIES) {
    if (category.kind !== "both") continue;
    for (const model of category.models) {
      if (!model.sku) continue;
      const created = hwAgo(hwInt(200, 650));
      const itemName = `${model.make} ${model.model}`;
      const stockItemId = await ctx.db.insert("stockItems", {
        tenantId,
        sku: model.sku,
        name: itemName,
        unit: "each",
        categoryId: categoryIds[category.slug]!,
        condition: "new",
        unitCostMinor: model.costMinor,
        unitCurrency: "USD",
        searchText: buildSearchText([model.sku, itemName, category.name]),
        isArchived: false,
        createdAt: created,
        updatedAt: hwAgo(hwInt(0, 20)),
        ...(category.reorderPoint !== undefined ? { reorderPoint: category.reorderPoint } : {}),
      });
      modelStockItemIds.set(model.sku, stockItemId);
      bump("stockItems");

      // Seed a mix of healthy stock, low stock, and out-of-stock SKUs across IT stockrooms.
      const outOfStock = hwIndex === 4 || hwIndex === 14;
      const lowStock = !outOfStock && (hwIndex === 6 || hwIndex === 11 || hwIndex === 16);
      const homes = hwIndex % 3 === 0 ? [chiShelfA, ausIt, denIt] : hwIndex % 2 === 0 ? [chiShelfA, ausIt] : [chiShelfA];
      for (const [homeIndex, home] of homes.entries()) {
        const received = hwInt(6, 18);
        const targetOnHand = outOfStock
          ? 0
          : lowStock
            ? homeIndex === 0
              ? 1
              : 0
            : homeIndex === 0
              ? hwInt(4, 9)
              : hwInt(1, 4);
        const issued = Math.max(0, received - targetOnHand);
        await ctx.db.insert("stockMovements", {
          tenantId,
          stockItemId,
          movementType: "receipt",
          quantity: received,
          toLocationId: home.id,
          actorUserId: hwActor(),
          reason: `PO ${hwInt(5100, 5999)} from ${model.vendor}`,
          createdAt: created + DAY,
        });
        bump("stockMovements");
        if (issued > 0) {
          await ctx.db.insert("stockMovements", {
            tenantId,
            stockItemId,
            movementType: "issue",
            quantity: -issued,
            fromLocationId: home.id,
            actorUserId: hwActor(),
            reason: "Issued as tagged assets",
            createdAt: hwAgo(hwInt(2, 90)),
          });
          bump("stockMovements");
        }
        await ctx.db.insert("stockBalances", {
          tenantId,
          stockItemId,
          locationId: home.id,
          quantity: targetOnHand,
          updatedAt: hwAgo(hwInt(0, 10)),
        });
        bump("stockBalances");
      }
      await audit("stock.created", "stockItems", stockItemId, created, hwActor(), { sku: model.sku });
      hwIndex += 1;
    }
  }

  // Assets with serials, custody history, transfers, and activity.
  const assets: Array<{ id: Id<"assets">; tag: string; slug: string; status: string; assigneeId?: Id<"users"> }> = [];
  const tagCounters: Record<string, number> = {};
  const pendingAcks: Array<{ assignmentId: Id<"custodyAssignments">; userId: Id<"users"> }> = [];
  for (const category of ASSET_CATEGORIES) {
    for (let i = 0; i < category.count; i += 1) {
      const model = pick(category.models);
      tagCounters[model.prefix] = (tagCounters[model.prefix] ?? 1000) + 1;
      const tag = `${model.prefix}-${tagCounters[model.prefix]}`;
      const serial = `${model.make.slice(0, 2).toUpperCase()}${Math.floor(rand() * 36 ** 6).toString(36).toUpperCase().padStart(6, "0")}${int(10, 99)}`;
      const purchasedDaysAgo = int(20, 1400);
      const purchaseDate = ago(purchasedDaysAgo);
      const warrantyExpiresAt = purchaseDate + category.warrantyYears * 365 * DAY;
      const personal = ["laptops", "phones", "tablets", "monitors", "docks"].includes(category.slug);
      const roll = rand();
      let status: "in_stock" | "assigned" | "in_repair" | "retired" | "lost" | "pending";
      if (purchasedDaysAgo > 1250 && roll < 0.6) status = "retired";
      else if (purchasedDaysAgo < 30 && roll < 0.4) status = "pending";
      else if (roll < 0.03) status = "lost";
      else if (roll < 0.09) status = "in_repair";
      else if (personal && roll < 0.8) status = "assigned";
      else status = personal ? "in_stock" : roll < 0.85 ? "assigned" : "in_stock";
      if (!personal && status === "assigned") status = "in_stock";
      const condition =
        status === "retired" ? pick(["poor", "damaged", "fair"] as const)
        : status === "in_repair" ? pick(["damaged", "poor"] as const)
        : status === "pending" ? "new"
        : purchasedDaysAgo < 200 ? pick(["new", "good"] as const)
        : pick(["good", "good", "good", "fair", "fair", "poor"] as const);
      const assignee = status === "assigned" ? pick(assignable) : undefined;
      const fixedLocation =
        category.slug === "network" ? pick([chiNet, ausNet, denNet])
        : category.slug === "av" ? pick([chiBoard, chiHuddle, ausConf])
        : category.slug === "printers" ? pick([hq, austin, denver])
        : undefined;
      const location =
        fixedLocation ?? (status === "in_repair" ? chiRepair
        : status === "assigned" && assignee ? assignee.office
        : status === "retired" ? chiShelfB
        : pick([chiShelfA, chiShelfA, ausIt, denIt]));
      const name = category.slug === "network" || category.slug === "av" || category.slug === "printers"
        ? `${model.namePrefix}-${location.name.replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase()}-${int(1, 9)}`
        : assignee ? `${model.namePrefix}-${assignee.name.split(" ")[0]!.toUpperCase()}${assignee.name.split(" ")[1]![0]}`
        : `${model.namePrefix}-${tagCounters[model.prefix]}`;
      const notes =
        status === "in_repair" ? pick(["Sent to Dell depot, RMA 88231.", "Waiting on replacement keyboard.", "Screen replacement scheduled.", "Battery swelling, do not reissue."])
        : status === "lost" ? pick(["Reported lost in transit.", "Left in rideshare, remote wipe sent.", "Not returned at offboarding."])
        : status === "retired" ? pick(["Past refresh cycle.", "Wiped and sent to e-waste vendor.", "Failed board, not worth repair."])
        : rand() < 0.12 ? pick(["Has 32 GB RAM upgrade.", "Spare charger in the bag.", "Loaner pool.", "Executive device, white glove."])
        : undefined;
      const created = purchaseDate + int(1, 10) * DAY;
      // Shared printers are on a copier lease, and every fifth piece of
      // network gear is ISP-managed. No extra rand() so the rest of the seed stays the same.
      const ownership =
        category.slug === "printers" ? ("leased" as const)
        : category.slug === "network" && i % 5 === 0 ? ("vendor_managed" as const)
        : undefined;
      const linkedStockItemId = model.sku ? modelStockItemIds.get(model.sku) : undefined;
      const assetId = await ctx.db.insert("assets", {
        tenantId,
        assetTag: tag,
        categoryId: categoryIds[category.slug]!,
        name,
        make: model.make,
        model: model.model,
        condition,
        status,
        locationId: location.id,
        purchaseDate,
        purchaseCostMinor: model.costMinor,
        purchaseCurrency: "USD",
        // Charged to the holder's department, else IT, so Budgets has spend per cost center.
        costCenter: (assignee && fakeDepartmentCostCenter(assignee.dept)) ?? "CC-1100",
        vendor: model.vendor,
        warrantyExpiresAt,
        customFields: [],
        searchText: buildSearchText([tag, name, model.make, model.model, serial]),
        isArchived: false,
        createdByUserId: actor(),
        createdAt: Math.min(created, now - DAY),
        updatedAt: ago(int(0, 90)),
        ...(linkedStockItemId ? { stockItemId: linkedStockItemId } : {}),
        ...(assignee ? { assigneeId: assignee.userId } : {}),
        ...(ownership ? { ownership } : {}),
        ...(notes ? { notes } : {}),
      });
      bump("assets");
      await ctx.db.insert("assetSerials", {
        tenantId,
        assetId,
        serialRaw: serial,
        serialNormalized: normalizeSerial(serial),
        isPrimary: true,
        source: personal && rand() < 0.6 ? "intune" : "itam",
        createdAt: Math.min(created, now - DAY),
      });
      await audit("asset.created", "assets", assetId, Math.min(created, now - DAY), actor(), { assetTag: tag });

      // Past custody: some devices had a previous owner.
      let custodyCursor = Math.min(created, now - 2 * DAY);
      if (personal && rand() < 0.35 && purchasedDaysAgo > 200) {
        const previous = pick(people);
        const assignedAt = custodyCursor + int(1, 20) * DAY;
        const returnedAt = assignedAt + int(60, Math.max(61, purchasedDaysAgo - 60)) * DAY;
        if (returnedAt < now - 5 * DAY) {
          const assignmentId = await ctx.db.insert("custodyAssignments", {
            tenantId,
            assetId,
            assigneeId: previous.userId,
            assignedByUserId: actor(),
            status: "returned",
            assignedAt,
            returnedAt,
            returnCondition: pick(["good", "fair", "fair", "poor"] as const),
            locationId: previous.office.id,
            suggestedFromIntune: false,
            acknowledgedAt: assignedAt + int(0, 3) * DAY,
          });
          await ctx.db.insert("acknowledgments", {
            tenantId,
            custodyAssignmentId: assignmentId,
            userId: previous.userId,
            status: "signed",
            requestedAt: assignedAt,
            signedAt: assignedAt + DAY,
            ...typedSignature(previous.name, assignedAt + DAY),
          });
          bump("custodyAssignments");
          await audit("custody.assigned", "assets", assetId, assignedAt, actor(), { assigneeId: previous.userId });
          await audit("custody.returned", "assets", assetId, returnedAt, actor(), { assigneeId: previous.userId });
          custodyCursor = returnedAt;
        }
      }
      if (assignee) {
        // About one in twelve handoffs is this week, so some are still unsigned.
        const assignedAt = rand() < 0.08 ? ago(rand() * 8 + 0.5) : Math.min(now - DAY, custodyCursor + int(1, 30) * DAY);
        const recent = now - assignedAt < 12 * DAY;
        const signed = !recent || rand() < 0.4;
        const assignmentId = await ctx.db.insert("custodyAssignments", {
          tenantId,
          assetId,
          assigneeId: assignee.userId,
          assignedByUserId: actor(),
          status: "active",
          assignedAt,
          locationId: assignee.office.id,
          suggestedFromIntune: rand() < 0.2,
          ...(signed ? { acknowledgedAt: assignedAt + int(0, 2) * DAY } : {}),
          ...(assignee.lifecycle === "offboarding" ? { returnRequestedAt: ago(int(1, 6)) } : {}),
        });
        await ctx.db.insert("acknowledgments", {
          tenantId,
          custodyAssignmentId: assignmentId,
          userId: assignee.userId,
          status: signed ? "signed" : "pending",
          requestedAt: assignedAt,
          ...(signed
            ? { signedAt: assignedAt + DAY, ...typedSignature(assignee.name, assignedAt + DAY) }
            : {}),
        });
        if (!signed) pendingAcks.push({ assignmentId, userId: assignee.userId });
        bump("custodyAssignments");
        await audit("custody.assigned", "assets", assetId, assignedAt, actor(), { assigneeId: assignee.userId });
      }
      if (rand() < 0.15) {
        const from = pick([chiShelfA, ausIt, denIt]);
        const transferredAt = ago(int(5, 300));
        await ctx.db.insert("assetTransfers", {
          tenantId,
          assetId,
          fromLocationId: from.id,
          toLocationId: location.id,
          actorUserId: actor(),
          createdAt: transferredAt,
          ...(rand() < 0.5 ? { note: pick(["Moved for new hire.", "Rebalancing stock between offices.", "Shipped via FedEx 2-day.", "Back from repair."]) } : {}),
        });
        bump("assetTransfers");
        await audit("asset.transferred", "assets", assetId, transferredAt, actor(), { toLocation: location.name });
      }
      if (status === "retired" || status === "in_repair" || status === "lost") {
        await audit(`asset.status_${status}`, "assets", assetId, ago(int(1, 120)), actor(), { status });
      }
      assets.push({ id: assetId, tag, slug: category.slug, status, ...(assignee ? { assigneeId: assignee.userId } : {}) });
    }
  }

  // Stock: items, balances per location, and movement history.
  for (const item of STOCK) {
    const created = ago(int(200, 700));
    const stockItemId = await ctx.db.insert("stockItems", {
      tenantId,
      sku: item.sku,
      name: item.name,
      unit: item.unit,
      categoryId: categoryIds[item.category]!,
      searchText: buildSearchText([item.sku, item.name, item.description]),
      isArchived: false,
      createdAt: created,
      updatedAt: ago(int(0, 30)),
      ...(item.reorderPoint !== undefined ? { reorderPoint: item.reorderPoint } : {}),
    });
    bump("stockItems");
    const homes = item.category === "cables" ? [chiBin1, ausIt, denIt] : item.category === "adapters" ? [chiBin2, ausIt] : [pick(stockLocations), ...(rand() < 0.5 ? [ausIt] : [])];
    for (const home of homes) {
      let onHand = 0;
      const received = int(10, 80);
      onHand += received;
      await ctx.db.insert("stockMovements", {
        tenantId,
        stockItemId,
        movementType: "receipt",
        quantity: received,
        toLocationId: home.id,
        actorUserId: actor(),
        reason: `PO ${int(4100, 4999)} from ${pick(["CDW", "Amazon Business", "SHI"])}`,
        createdAt: created + DAY,
      });
      bump("stockMovements");
      const events = int(4, 14);
      for (let e = 0; e < events; e += 1) {
        const at = ago(int(1, 180));
        const kind = rand();
        if (kind < 0.7 && onHand > 2) {
          const qty = Math.min(onHand - 1, int(1, 4));
          onHand -= qty;
          await ctx.db.insert("stockMovements", {
            tenantId, stockItemId, movementType: "issue", quantity: -qty, fromLocationId: home.id, actorUserId: actor(),
            reason: pick(["New hire kit", `For ${pick(people).name}`, "Conference room refresh", "Replacement", "Desk setup"]),
            createdAt: at,
          });
        } else if (kind < 0.85) {
          const qty = int(1, 2);
          onHand += qty;
          await ctx.db.insert("stockMovements", {
            tenantId, stockItemId, movementType: "return", quantity: qty, toLocationId: home.id, actorUserId: actor(),
            reason: "Returned at offboarding", createdAt: at,
          });
        } else {
          const qty = int(10, 40);
          onHand += qty;
          await ctx.db.insert("stockMovements", {
            tenantId, stockItemId, movementType: "receipt", quantity: qty, toLocationId: home.id, actorUserId: actor(),
            reason: `PO ${int(4100, 4999)}`, createdAt: at,
          });
        }
        bump("stockMovements");
      }
      // A few items run low so the dashboard has something to flag.
      if (rand() < 0.18) {
        const qty = Math.max(0, onHand - int(0, 2));
        if (qty > 0) {
          onHand -= qty;
          await ctx.db.insert("stockMovements", {
            tenantId, stockItemId, movementType: "issue", quantity: -qty, fromLocationId: home.id, actorUserId: actor(),
            reason: "Onboarding wave", createdAt: ago(int(1, 6)),
          });
          bump("stockMovements");
        }
      }
      await ctx.db.insert("stockBalances", { tenantId, stockItemId, locationId: home.id, quantity: onHand, updatedAt: ago(int(0, 6)) });
      bump("stockBalances");
    }
    await audit("stock.created", "stockItems", stockItemId, created, actor(), { sku: item.sku });
  }

  // Freshdesk tickets linked to assets, plus a couple of reliability reviews.
  const laptops = assets.filter((asset) => asset.slug === "laptops" && asset.status !== "retired");
  let ticketNumber = 18240;
  const troubled = laptops.slice(0, 3);
  for (let i = 0; i < 46; i += 1) {
    const template = pick(TICKET_SUBJECTS);
    const asset = i < 15 ? troubled[i % troubled.length]! : rand() < 0.65 ? pick(laptops) : undefined;
    const openedAt = i < 15 ? ago(int(2, 85)) : ago(int(1, 240));
    ticketNumber += 1;
    const requester = asset?.assigneeId ? people.find((person) => person.userId === asset.assigneeId) : pick(people);
    const ticketId = await ctx.db.insert("tickets", {
      tenantId,
      freshdeskTicketId: String(ticketNumber),
      subject: asset ? `${template.subject} (${asset.tag})` : template.subject,
      status: openedAt > now - 7 * DAY ? pick(["Open", "Pending"]) : pick(["Resolved", "Closed", "Closed"]),
      openedAt,
      url: `https://northwind.freshdesk.com/a/tickets/${ticketNumber}`,
      requesterEmail: requester?.email ?? "helpdesk@northwind.test",
      origin: "webhook_new",
      classification: asset ? "hardware" : template.classification,
      classifiedAt: openedAt + 2 * 60 * 60 * 1000,
      assetTagsSeen: asset ? [asset.tag] : [],
      descriptionExcerpt: `${template.subject}. User reports the issue started ${pick(["this morning", "after the last update", "last week", "after travel"])}.`,
    });
    bump("tickets");
    if (asset) {
      await ctx.db.insert("ticketAssetLinks", {
        tenantId, ticketId, assetId: asset.id, linkSource: "asset_tag", openedAt, qualifying: true, linkedAt: openedAt,
      });
    }
  }
  for (const [index, asset] of troubled.entries()) {
    await ctx.db.insert("reliabilityReviews", {
      tenantId,
      assetId: asset.id,
      windowStart: now - 90 * DAY,
      windowEnd: now,
      qualifyingTicketCount: 5,
      status: index === 0 ? "replacement_recommended" : "open",
      openedAt: ago(int(1, 10)),
    });
    bump("reliabilityReviews");
  }

  // Discovery: devices Intune and Datto saw that nobody has approved yet.
  const discovered = [
    ["intune", "DESKTOP-8KQ2M1", "Dell Inc.", "Latitude 5440"],
    ["intune", "MBP-NEWHIRE-03", "Apple", "MacBook Pro 14\" M3"],
    ["intune", "iPhone (Grace)", "Apple", "iPhone 15"],
    ["intune", "LAPTOP-R7VX0P", "LENOVO", "ThinkPad X1 Carbon Gen 11"],
    ["datto", "CHI-PRN-02", "HP", "LaserJet Pro M404dn"],
    ["datto", "AUS-SW-02", "Cisco", "Catalyst 9200L-24P"],
    ["datto", "DEN-NUC-01", "Intel", "NUC 13 Pro"],
    ["intune", "SM-S911U", "samsung", "Galaxy S23"],
  ] as const;
  for (const [index, [source, display, manufacturer, model]] of discovered.entries()) {
    const serialRaw = `${manufacturer.slice(0, 2).toUpperCase()}${(9000000 + index * 7919).toString(36).toUpperCase()}`;
    const seen = ago(int(0, 3));
    await ctx.db.insert("discoveryCandidates", {
      tenantId,
      source,
      externalId: `${source}-${index}-${serialRaw}`,
      serialNormalized: normalizeSerial(serialRaw),
      serialRaw,
      status: "pending",
      conflictFlags: index === 3 ? ["name_mismatch"] : [],
      payloadJson: JSON.stringify({ deviceName: display, manufacturer, model, serialNumber: serialRaw }),
      displayName: display,
      manufacturer,
      model,
      firstSeenAt: ago(int(2, 20)),
      lastSeenAt: seen,
    });
    bump("discoveryCandidates");
  }

  // Notifications for the local admin.
  const notes: Array<{ title: string; body: string; severity: "info" | "urgent"; href?: string; read: boolean; days: number }> = [
    { title: "Replacement recommended", body: `${troubled[0]?.tag} has 5 hardware tickets in 90 days.`, severity: "urgent", href: troubled[0] ? `/assets/${troubled[0].id}` : undefined, read: false, days: 0.2 },
    { title: "Low stock", body: "USB-C to HDMI adapter is below 3 at IT Stockroom.", severity: "urgent", href: "/inventory", read: false, days: 0.6 },
    { title: "8 devices waiting for review", body: "Intune and Datto found devices that are not in Nidus yet.", severity: "info", href: "/discovery", read: false, days: 1 },
    { title: `${pendingAcks.length} acknowledgments pending`, body: "Some people have not signed for their equipment yet.", severity: "info", read: false, days: 1.5 },
    { title: "Offboarding started", body: `${people[57]?.name} is offboarding with assets still assigned.`, severity: "urgent", href: people[57] ? `/people/${people[57].userId}` : undefined, read: true, days: 3 },
    { title: "Warranty expiring", body: "11 laptops leave warranty in the next 60 days.", severity: "info", href: "/reports", read: true, days: 5 },
    { title: "Directory sync finished", body: "67 people synced from Microsoft Entra.", severity: "info", read: true, days: 6 },
  ];
  for (const note of notes) {
    const createdAt = ago(note.days);
    await ctx.db.insert("notifications", {
      tenantId,
      userId: admin._id,
      channel: "in_app",
      severity: note.severity,
      title: note.title,
      body: note.body,
      isRead: note.read,
      createdAt,
      ...(note.href ? { href: note.href } : {}),
      ...(note.read ? { readAt: createdAt + 60 * 60 * 1000 } : {}),
    });
    bump("notifications");
  }

  await seedModuleData(ctx, {
    tenantId,
    admin,
    people,
    techs,
    assets,
    places: { hq: hq.id, austin: austin.id, denver: denver.id, shelfA: chiShelfA.id },
    rand,
    now,
    bump,
  });

  await audit("dev.seeded", "tenants", tenantId, now, admin._id, stats);
  return stats;
}
