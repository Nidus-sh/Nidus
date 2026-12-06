/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { peopleSearchText } from "./lib/directoryPeople";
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
const TENANT_B = "22222222-2222-4222-8222-222222222222";
const CLIENT_B = "33333333-3333-4333-8333-333333333333";
const ADMIN_GROUP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ADMIN_OID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const OTHER_OID = "56565656-5656-4565-8565-565656565656";
const DORA_OID = "d0d0d0d0-d0d0-4d0d-8d0d-d0d0d0d0d0d0";

async function boot() {
  process.env.MICROSOFT_TENANT_ID = TENANT_A;
  process.env.ITAM_BOOTSTRAP_ADMIN_GROUP_ID = ADMIN_GROUP;
  process.env.ITAM_SIGNUP_ENABLED = "true";
  delete process.env.ITAM_EMAIL_API_KEY;
  delete process.env.ITAM_EMAIL_FROM;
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
  const admin = t.withIdentity({ subject: "ba-admin" });
  await admin.mutation(internal.tenants.provision, {
    name: "Northwind",
    slug: "northwind",
    entraDirectoryId: TENANT_B,
    clientId: CLIENT_B,
    clientSecret: "northwind-secret",
  });
  await t.mutation(internal.authz.applyDirectorySync, {
    betterAuthUserId: "ba-other",
    entraObjectId: OTHER_OID,
    entraTenantId: TENANT_B,
    displayName: "Bea North",
    email: "bea@northwind.example",
    groupIds: [],
    source: "graph",
  });
  const tenantId = await t.run(async (ctx) => {
    const ada = await ctx.db
      .query("users")
      .withIndex("by_better_auth_user_id", (q) => q.eq("betterAuthUserId", "ba-admin"))
      .unique();
    return ada!.tenantId;
  });
  const otherTenantId = await t.run(async (ctx) => {
    const bea = await ctx.db
      .query("users")
      .withIndex("by_better_auth_user_id", (q) => q.eq("betterAuthUserId", "ba-other"))
      .unique();
    return bea!.tenantId;
  });
  return { t, admin, other: t.withIdentity({ subject: "ba-other" }), tenantId, otherTenantId };
}

type Boot = Awaited<ReturnType<typeof boot>>;

async function addPerson(
  b: Boot,
  fields: {
    tenantId?: Id<"tenants">;
    entraObjectId: string;
    displayName: string;
    mail?: string;
    status?: "active" | "disabled" | "departed";
    hasLicense?: boolean;
    excluded?: boolean;
    userId?: Id<"users">;
  },
) {
  return await b.t.run(async (ctx) => {
    const now = Date.now();
    return await ctx.db.insert("directoryPeople", {
      tenantId: fields.tenantId ?? b.tenantId,
      entraObjectId: fields.entraObjectId,
      displayName: fields.displayName,
      ...(fields.mail ? { mail: fields.mail, userPrincipalName: fields.mail } : {}),
      accountEnabled: fields.status !== "disabled",
      userType: "Member",
      status: fields.status ?? "active",
      excluded: fields.excluded ?? false,
      ...(fields.hasLicense === undefined ? {} : { hasLicense: fields.hasLicense }),
      searchText: peopleSearchText({ displayName: fields.displayName, mail: fields.mail, userPrincipalName: fields.mail }),
      lastSyncedAt: now,
      ...(fields.userId ? { userId: fields.userId } : {}),
      directoryValues: { displayName: fields.displayName },
      overrides: {},
      createdAt: now,
      updatedAt: now,
    });
  });
}

async function createLaptop(b: Boot, tag: string) {
  const category = await b.admin.mutation(api.categories.create, { name: `Laptops ${tag}`, kind: "asset" });
  return await b.admin.mutation(api.assets.create, {
    assetTag: tag,
    categoryId: category.categoryId,
    name: "Spare laptop",
    condition: "good",
    status: "in_stock",
    serials: [],
    customFields: [],
  });
}

const counts = (b: Boot) =>
  b.t.run(async (ctx) => ({
    users: (await ctx.db.query("users").collect()).length,
    acknowledgments: (await ctx.db.query("acknowledgments").collect()).length,
    notifications: (await ctx.db.query("notifications").collect()).length,
  }));

describe("directory-only assignees (#65)", () => {
  test("assigns an asset to a directory-only person without creating any account", async () => {
    const b = await boot();
    const dora = await addPerson(b, { entraObjectId: DORA_OID, displayName: "Dora Field", mail: "dora@contoso.example" });
    const laptop = await createLaptop(b, "LAPTOP-D1");
    const before = await counts(b);

    const assigned = await b.admin.mutation(api.custody.assign, { assetId: laptop.assetId, assigneePersonId: dora });
    expect(assigned).toMatchObject({ acknowledgmentId: null, handoffComplete: false, assigneeKind: "directory" });
    // No users row (and so no Better Auth link), no acknowledgment, no inbox item.
    expect(await counts(b)).toEqual(before);

    const asset = await b.t.run(async (ctx) => ctx.db.get(laptop.assetId));
    expect(asset).toMatchObject({ status: "assigned", assigneePersonId: dora });
    expect(asset?.assigneeId).toBeUndefined();

    const history = await b.admin.query(api.custody.assignmentsForAsset, { assetId: laptop.assetId });
    expect(history.assignments[0]).toMatchObject({
      status: "active",
      assigneeName: "Dora Field",
      assigneeKind: "directory",
      assigneePersonId: dora,
      assigneeId: null,
    });
    const listed = await b.admin.query(api.assets.get, { assetId: laptop.assetId });
    expect(listed).toMatchObject({ assigneeName: "Dora Field", assigneeKind: "directory" });

    const holdings = await b.admin.query(api.people.directoryHoldings, { personId: dora });
    expect(holdings.currentAssets.map((row) => row.assetTag)).toEqual(["LAPTOP-D1"]);
    expect(holdings.hasAccount).toBe(false);

    await expect(
      b.admin.mutation(api.custody.assign, { assetId: laptop.assetId, assigneePersonId: dora }),
    ).rejects.toThrow(/Return the asset/i);

    await b.admin.mutation(api.custody.returnToStock, { assetId: laptop.assetId });
    const returned = await b.t.run(async (ctx) => ctx.db.get(laptop.assetId));
    expect(returned).toMatchObject({ status: "in_stock" });
    expect(returned?.assigneePersonId).toBeUndefined();
    const after = await b.admin.query(api.people.directoryHoldings, { personId: dora });
    expect(after.currentAssets).toEqual([]);
    expect(after.history.map((row) => row.status)).toEqual(["returned"]);
  });

  test("issues stock to a directory-only person and records who received it", async () => {
    const b = await boot();
    const dora = await addPerson(b, { entraObjectId: DORA_OID, displayName: "Dora Field", mail: "dora@contoso.example" });
    const cage = await b.admin.mutation(api.locations.create, { name: "Cage", kind: "room", code: "CAGE" });
    const item = await b.admin.mutation(api.stock.create, { sku: "dock-usbc", name: "USB-C dock" });
    await b.admin.mutation(api.stock.move, {
      stockItemId: item.stockItemId,
      movementType: "receipt",
      quantity: 4,
      toLocationId: cage.locationId,
    });
    const before = await counts(b);
    await b.admin.mutation(api.stock.move, {
      stockItemId: item.stockItemId,
      movementType: "issue",
      quantity: 1,
      fromLocationId: cage.locationId,
      recipientPersonId: dora,
    });
    expect((await counts(b)).users).toBe(before.users);

    const detail = await b.admin.query(api.stock.get, { stockItemId: item.stockItemId });
    const issue = detail.movements.find((row) => row.movementType === "issue");
    expect(issue).toMatchObject({ recipient: { name: "Dora Field", kind: "directory" }, recipientPersonId: dora });
    expect(detail.balances[0]?.quantity).toBe(3);

    const holdings = await b.admin.query(api.people.directoryHoldings, { personId: dora });
    expect(holdings.stockIssued).toMatchObject([{ sku: "DOCK-USBC", quantity: 1 }]);

    await expect(
      b.admin.mutation(api.stock.move, {
        stockItemId: item.stockItemId,
        movementType: "receipt",
        quantity: 1,
        toLocationId: cage.locationId,
        recipientPersonId: dora,
      }),
    ).rejects.toThrow(/Only an issue/i);
  });

  test("issues stock to a location, a person and a location, and keeps it out of that location's balance", async () => {
    const b = await boot();
    const dora = await addPerson(b, { entraObjectId: DORA_OID, displayName: "Dora Field", mail: "dora@contoso.example" });
    const cage = await b.admin.mutation(api.locations.create, { name: "Cage", kind: "room", code: "CAGE" });
    const boardroom = await b.admin.mutation(api.locations.create, { name: "Boardroom", kind: "room", code: "BRD" });
    const item = await b.admin.mutation(api.stock.create, { sku: "hdmi-2m", name: "HDMI cable" });
    await b.admin.mutation(api.stock.move, { stockItemId: item.stockItemId, movementType: "receipt", quantity: 5, toLocationId: cage.locationId });

    await b.admin.mutation(api.stock.move, {
      stockItemId: item.stockItemId,
      movementType: "issue",
      quantity: 2,
      fromLocationId: cage.locationId,
      issuedToLocationId: boardroom.locationId,
    });
    await b.admin.mutation(api.stock.move, {
      stockItemId: item.stockItemId,
      movementType: "issue",
      quantity: 1,
      fromLocationId: cage.locationId,
      recipientPersonId: dora,
      issuedToLocationId: boardroom.locationId,
    });

    const detail = await b.admin.query(api.stock.get, { stockItemId: item.stockItemId });
    const issues = detail.movements.filter((row) => row.movementType === "issue");
    expect(issues).toHaveLength(2);
    expect(issues.every((row) => row.issuedToLocationName === "Boardroom")).toBe(true);
    expect(issues.some((row) => row.recipient?.name === "Dora Field")).toBe(true);
    // Issued stock is used up: only the cage holds a balance.
    expect(detail.balances).toMatchObject([{ locationName: "Cage", quantity: 2 }]);

    await expect(
      b.admin.mutation(api.stock.move, {
        stockItemId: item.stockItemId,
        movementType: "receipt",
        quantity: 1,
        toLocationId: cage.locationId,
        issuedToLocationId: boardroom.locationId,
      }),
    ).rejects.toThrow(/Only an issue records the location/i);
  });

  test("rejects departed, excluded, and other-company directory people", async () => {
    const b = await boot();
    const gone = await addPerson(b, { entraObjectId: "d1d1d1d1-d1d1-4d1d-8d1d-d1d1d1d1d1d1", displayName: "Gone", status: "departed" });
    const guest = await addPerson(b, { entraObjectId: "d2d2d2d2-d2d2-4d2d-8d2d-d2d2d2d2d2d2", displayName: "Guest", excluded: true });
    const foreign = await addPerson(b, {
      tenantId: b.otherTenantId,
      entraObjectId: "d3d3d3d3-d3d3-4d3d-8d3d-d3d3d3d3d3d3",
      displayName: "Foreign",
    });
    const laptop = await createLaptop(b, "LAPTOP-D2");
    await expect(b.admin.mutation(api.custody.assign, { assetId: laptop.assetId, assigneePersonId: gone })).rejects.toThrow(
      /left the directory/i,
    );
    await expect(b.admin.mutation(api.custody.assign, { assetId: laptop.assetId, assigneePersonId: guest })).rejects.toThrow(
      /not in this company/i,
    );
    await expect(
      b.admin.mutation(api.custody.assign, { assetId: laptop.assetId, assigneePersonId: foreign }),
    ).rejects.toThrow(/not in this company/i);
    await expect(b.admin.mutation(api.custody.assign, { assetId: laptop.assetId })).rejects.toThrow(/Choose one person/i);
    await expect(b.other.query(api.people.directoryHoldings, { personId: gone })).rejects.toThrow(/not found/i);
  });

  test("the picker lists accounts and directory people by name or email per People list rules", async () => {
    const b = await boot();
    const ada = await b.t.run(async (ctx) =>
      ctx.db
        .query("users")
        .withIndex("by_better_auth_user_id", (q) => q.eq("betterAuthUserId", "ba-admin"))
        .unique(),
    );
    await addPerson(b, { entraObjectId: ADMIN_OID, displayName: "Ada Admin", mail: "ada@contoso.example", userId: ada!._id });
    await addPerson(b, { entraObjectId: DORA_OID, displayName: "Dora Field", mail: "dora@contoso.example" });
    await addPerson(b, {
      entraObjectId: "d4d4d4d4-d4d4-4d4d-8d4d-d4d4d4d4d4d4",
      displayName: "Uma Unlicensed",
      mail: "uma@contoso.example",
      hasLicense: false,
    });
    await addPerson(b, { entraObjectId: "d5d5d5d5-d5d5-4d5d-8d5d-d5d5d5d5d5d5", displayName: "Dan Departed", status: "departed" });
    await addPerson(b, {
      tenantId: b.otherTenantId,
      entraObjectId: "d6d6d6d6-d6d6-4d6d-8d6d-d6d6d6d6d6d6",
      displayName: "Dora Elsewhere",
    });

    const all = await b.admin.query(api.people.searchRecipients, { search: "" });
    expect(all.recipients.map((row) => [row.displayName, row.kind])).toEqual([
      ["Ada Admin", "account"],
      ["Dora Field", "directory"],
    ]);
    expect(all.hidingUnlicensed).toBe(true);
    const shown = await b.admin.query(api.people.searchRecipients, { search: "", showHidden: true });
    expect(shown.recipients.map((row) => row.displayName)).toContain("Uma Unlicensed");

    const byName = await b.admin.query(api.people.searchRecipients, { search: "dora" });
    expect(byName.recipients.map((row) => row.displayName)).toEqual(["Dora Field"]);
    const byEmail = await b.admin.query(api.people.searchRecipients, { search: "uma@contoso.example" });
    expect(byEmail.recipients).toMatchObject([{ displayName: "Uma Unlicensed", kind: "directory", unlicensed: true }]);
    const departed = await b.admin.query(api.people.searchRecipients, { search: "dan" });
    expect(departed.recipients).toEqual([]);
    // Ada has an account and a directory row: listed once, as the account.
    const adaRows = (await b.admin.query(api.people.searchRecipients, { search: "ada" })).recipients;
    expect(adaRows).toMatchObject([{ kind: "account", userId: ada!._id }]);
  });

  test("first sign-in moves directory custody onto the new account and opens the acknowledgment", async () => {
    const b = await boot();
    const dora = await addPerson(b, { entraObjectId: DORA_OID, displayName: "Dora Field", mail: "dora@contoso.example" });
    const laptop = await createLaptop(b, "LAPTOP-D3");
    const assigned = await b.admin.mutation(api.custody.assign, { assetId: laptop.assetId, assigneePersonId: dora });

    await b.t.mutation(internal.authz.applyDirectorySync, {
      betterAuthUserId: "ba-dora",
      entraObjectId: DORA_OID,
      entraTenantId: TENANT_A,
      displayName: "Dora Field",
      email: "dora@contoso.example",
      userPrincipalName: "dora@contoso.example",
      groupIds: [],
      source: "graph",
    });
    const user = await b.t.run(async (ctx) =>
      ctx.db
        .query("users")
        .withIndex("by_better_auth_user_id", (q) => q.eq("betterAuthUserId", "ba-dora"))
        .unique(),
    );
    const row = await b.t.run(async (ctx) => ctx.db.get(assigned.assignmentId));
    expect(row).toMatchObject({ assigneeId: user!._id, assigneePersonId: dora, status: "active" });
    const asset = await b.t.run(async (ctx) => ctx.db.get(laptop.assetId));
    expect(asset).toMatchObject({ assigneeId: user!._id, assigneePersonId: dora });
    const acks = await b.t.run(async (ctx) =>
      ctx.db
        .query("acknowledgments")
        .withIndex("by_assignment", (q) => q.eq("custodyAssignmentId", assigned.assignmentId))
        .collect(),
    );
    expect(acks).toMatchObject([{ userId: user!._id, status: "pending" }]);
    const history = await b.admin.query(api.custody.assignmentsForAsset, { assetId: laptop.assetId });
    expect(history.assignments[0]).toMatchObject({ assigneeKind: "account", acknowledgmentStatus: "pending" });
  });

  test("account holders are still assigned by user id, and the directory link is kept", async () => {
    const b = await boot();
    const ada = await b.t.run(async (ctx) =>
      ctx.db
        .query("users")
        .withIndex("by_better_auth_user_id", (q) => q.eq("betterAuthUserId", "ba-admin"))
        .unique(),
    );
    const adaPerson = await addPerson(b, { entraObjectId: ADMIN_OID, displayName: "Ada Admin", userId: ada!._id });
    const laptop = await createLaptop(b, "LAPTOP-D4");
    const assigned = await b.admin.mutation(api.custody.assign, { assetId: laptop.assetId, assigneeId: ada!._id });
    expect(assigned).toMatchObject({ assigneeKind: "account" });
    expect(assigned.acknowledgmentId).not.toBeNull();
    const row = await b.t.run(async (ctx) => ctx.db.get(assigned.assignmentId));
    expect(row).toMatchObject({ assigneeId: ada!._id, assigneePersonId: adaPerson });
    // Picking Ada's directory row resolves to her account too.
    const second = await createLaptop(b, "LAPTOP-D5");
    const viaPerson = await b.admin.mutation(api.custody.assign, { assetId: second.assetId, assigneePersonId: adaPerson });
    expect(viaPerson.assigneeKind).toBe("account");
    const mine = await b.admin.query(api.custody.myAssignments, {});
    expect(mine.assignments.map((row) => row.assetTag).sort()).toEqual(["LAPTOP-D4", "LAPTOP-D5"]);
  });
});
