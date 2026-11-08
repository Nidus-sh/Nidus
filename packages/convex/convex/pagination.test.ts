/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob([
  "./**/*.ts",
  "!./**/*.test.ts",
  "!./auth.ts",
  "!./auth.config.ts",
  "!./convex.config.ts",
  "!./http.ts",
  "!./entra.ts",
]);

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const ADMIN_GROUP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

async function boot() {
  process.env.MICROSOFT_TENANT_ID = TENANT_A;
  process.env.ITAM_BOOTSTRAP_ADMIN_GROUP_ID = ADMIN_GROUP;
  process.env.ITAM_SIGNUP_ENABLED = "true";
  delete process.env.ITAM_EMAIL_API_KEY;
  delete process.env.ITAM_EMAIL_FROM;
  delete process.env.ITAM_EMAIL_API_URL;
  const t = convexTest(schema, modules);
  await t.mutation(api.authz.ensureSystemRoles, {});
  await t.mutation(internal.authz.applyDirectorySync, {
    betterAuthUserId: "ba-admin",
    entraObjectId: ADMIN_OID,
    entraTenantId: TENANT_A,
    displayName: "Ada Admin",
    email: "ada@contoso.example",
    userPrincipalName: "ada@contoso.example",
    groupIds: [ADMIN_GROUP],
    source: "graph",
  });
  return { t, admin: t.withIdentity({ subject: "ba-admin" }) };
}

type Booted = Awaited<ReturnType<typeof boot>>;

async function seedAssets(admin: Booted["admin"], count: number) {
  const category = await admin.mutation(api.categories.create, { name: "Laptops", kind: "asset" });
  for (let index = 0; index < count; index += 1) {
    await admin.mutation(api.assets.create, {
      assetTag: `LT-${String(index).padStart(4, "0")}`,
      categoryId: category.categoryId,
      name: index === count - 1 ? "Zebra workstation" : `Laptop ${index}`,
      condition: "good",
      status: index % 2 === 0 ? "in_stock" : "in_repair",
      serials: [],
      customFields: [],
    });
  }
}

async function seedPeople(t: Booted["t"], count: number) {
  await t.run(async (ctx) => {
    const ada = await ctx.db
      .query("users")
      .withIndex("by_better_auth_user_id", (q) => q.eq("betterAuthUserId", "ba-admin"))
      .unique();
    const now = Date.now();
    for (let index = 0; index < count; index += 1) {
      await ctx.db.insert("users", {
        tenantId: ada!.tenantId,
        betterAuthUserId: `ba-seed-${index}`,
        displayName: index === count - 1 ? "Quentin Last" : `Person ${index}`,
        email: `person${index}@contoso.example`,
        lifecycle: index % 10 === 0 ? "offboarding" : "active",
        accountEnabled: true,
        isArchived: false,
        createdAt: now,
        updatedAt: now,
      });
    }
  });
}

async function allPages<T>(fetch: (cursor: string | null) => Promise<{ page: T[]; isDone: boolean; continueCursor: string }>) {
  const rows: T[] = [];
  let cursor: string | null = null;
  for (let guard = 0; guard < 50; guard += 1) {
    const result = await fetch(cursor);
    rows.push(...result.page);
    if (result.isDone) return rows;
    cursor = result.continueCursor;
  }
  throw new Error("pagination did not finish");
}

describe("asset pagination (#54)", () => {
  test("pages past 50 to every asset and keeps the status filter", async () => {
    const { admin } = await boot();
    await seedAssets(admin, 120);

    const first = await admin.query(api.assets.listPage, { paginationOpts: { numItems: 50, cursor: null } });
    expect(first.page).toHaveLength(50);
    expect(first.isDone).toBe(false);

    const all = await allPages((cursor) => admin.query(api.assets.listPage, { paginationOpts: { numItems: 50, cursor } }));
    expect(new Set(all.map((asset) => asset.id)).size).toBe(120);

    const repair = await allPages((cursor) =>
      admin.query(api.assets.listPage, { paginationOpts: { numItems: 25, cursor }, status: "in_repair" }),
    );
    expect(repair).toHaveLength(60);
    expect(repair.every((asset) => asset.status === "in_repair")).toBe(true);
  });

  test("finds an asset beyond the first 50 by tag and by name", async () => {
    const { admin } = await boot();
    await seedAssets(admin, 80);

    const byTag = await admin.query(api.assets.listPage, { paginationOpts: { numItems: 50, cursor: null }, query: "LT-0079" });
    expect(byTag.page[0]?.assetTag).toBe("LT-0079");
    expect(byTag.page.filter((asset) => asset.assetTag === "LT-0079")).toHaveLength(1);

    const byName = await admin.query(api.assets.listPage, { paginationOpts: { numItems: 50, cursor: null }, query: "Zebra" });
    expect(byName.page.map((asset) => asset.assetTag)).toEqual(["LT-0079"]);
  });

  test("include archived lists archived rows alongside active ones", async () => {
    const { admin } = await boot();
    await seedAssets(admin, 3);
    const first = await admin.query(api.assets.listPage, { paginationOpts: { numItems: 10, cursor: null } });
    await admin.mutation(api.assets.archive, { assetId: first.page[0]!.id });

    const active = await admin.query(api.assets.listPage, { paginationOpts: { numItems: 10, cursor: null } });
    expect(active.page).toHaveLength(2);
    const withArchived = await admin.query(api.assets.listPage, {
      paginationOpts: { numItems: 10, cursor: null },
      includeArchived: true,
    });
    expect(withArchived.page).toHaveLength(3);
    expect(withArchived.page.at(-1)?.isArchived).toBe(true);
  });
});

describe("people pagination and search (#54)", () => {
  test("account list pages past 50 and counts do not depend on the page", async () => {
    const { t, admin } = await boot();
    await seedPeople(t, 90);

    const all = await allPages((cursor) => admin.query(api.people.listPage, { paginationOpts: { numItems: 40, cursor } }));
    expect(all).toHaveLength(91);

    const offboarding = await allPages((cursor) =>
      admin.query(api.people.listPage, { paginationOpts: { numItems: 40, cursor }, lifecycle: "offboarding" }),
    );
    expect(offboarding).toHaveLength(9);

    const stats = await admin.query(api.people.stats, {});
    expect(stats).toMatchObject({ total: 91, offboarding: 9, active: 82, offboarded: 0, capped: false });
  });

  test("picker search reaches people beyond the first 50 by name or email", async () => {
    const { t, admin } = await boot();
    await seedPeople(t, 90);

    const byName = await admin.query(api.people.search, { search: "Quentin", lifecycle: "active" });
    expect(byName.people.map((person) => person.displayName)).toEqual(["Quentin Last"]);

    const byEmail = await admin.query(api.people.search, { search: "person89@contoso.example" });
    expect(byEmail.people.map((person) => person.displayName)).toContain("Quentin Last");

    const listed = await admin.query(api.people.listPage, {
      paginationOpts: { numItems: 10, cursor: null },
      search: "Quentin",
    });
    expect(listed.page.map((person) => person.displayName)).toEqual(["Quentin Last"]);

    const empty = await admin.query(api.people.search, { search: "", limit: 20 });
    expect(empty.people).toHaveLength(20);
    expect(empty.more).toBe(true);
  });
});
