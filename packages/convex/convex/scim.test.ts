import { describe, expect, test, vi, onTestFinished } from "vitest";
import { bootTwoCompanies } from "../test/kit";
import { api, internal } from "./_generated/api";
import { SCIM_ENTERPRISE_SCHEMA, applyScimPatch, parseScimUser, scimOriginFor } from "./lib/scimModel";

const BASE = "https://acme.nidus.sh/scim/v2";

describe("SCIM mapping", () => {
  test("reads a User and applies Entra- and Okta-style patches", () => {
    const input = parseScimUser({
      userName: "Ada@Contoso.example",
      externalId: "00u1",
      name: { givenName: "Ada", familyName: "Lovelace" },
      emails: [{ value: "Ada@Contoso.example", type: "work", primary: true }],
      active: true,
      title: "Engineer",
      [SCIM_ENTERPRISE_SCHEMA]: { department: "R&D", employeeNumber: "42" },
    });
    expect(input).toMatchObject({ userName: "Ada@Contoso.example", email: "ada@contoso.example", department: "R&D", employeeNumber: "42" });
    // Entra sends strings for booleans and paths for each field.
    const entra = applyScimPatch(input, [
      { op: "Replace", path: "active", value: "False" },
      { op: "Replace", path: 'emails[type eq "work"].value', value: "ada.l@contoso.example" },
      { op: "Replace", path: `${SCIM_ENTERPRISE_SCHEMA}:department`, value: "Research" },
    ]);
    expect(entra).toMatchObject({ active: false, email: "ada.l@contoso.example", department: "Research" });
    // Okta sends a value object without a path.
    const okta = applyScimPatch(input, [{ op: "replace", value: { active: false, title: "Lead" } }]);
    expect(okta).toMatchObject({ active: false, title: "Lead" });
  });
});

describe("SCIM provisioning", () => {
  test("tokens, create, filter, disable, delete; another company sees nothing", async () => {
    const { t, admin, viewer } = await bootTwoCompanies(["scim", "lifecycle"]);
    await expect(viewer.mutation(api.scim.createToken, {})).rejects.toThrow();
    const { token } = await admin.mutation(api.scim.createToken, {});
    expect(token.startsWith("scim_")).toBe(true);
    const tokenHash = await (await import("@itam/shared")).sha256Hex(new TextEncoder().encode(token));
    const auth = await t.mutation(internal.scim.authorize, { tokenHash });
    expect(auth.ok).toBe(true);
    if (!auth.ok) return;
    const tenantId = auth.tenantId;

    // An onboarding template that starts automatically.
    await admin.mutation(api.lifecycle.saveTemplate, { kind: "onboarding", name: "Starter", steps: [{ title: "Laptop" }], autoStart: true });
    await admin.mutation(api.lifecycle.saveTemplate, { kind: "offboarding", name: "Leaver", steps: [], autoStart: true });

    const created = await t.mutation(internal.scim.createUser, {
      tenantId,
      baseUrl: BASE,
      body: { userName: "nia@contoso.example", externalId: "okta-1", displayName: "Nia New", active: true, emails: [{ value: "nia@contoso.example", primary: true }] },
    });
    expect(created.status).toBe(201);
    const id = (created.body as { id: string }).id;
    expect(created.body).toMatchObject({ userName: "nia@contoso.example", active: true, meta: { location: `${BASE}/Users/${id}` } });
    expect(
      (await t.mutation(internal.scim.createUser, { tenantId, baseUrl: BASE, body: { userName: "nia@contoso.example" } })).status,
    ).toBe(409);
    const filtered = await t.query(internal.scim.listUsers, { tenantId, baseUrl: BASE, filter: 'userName eq "nia@contoso.example"' });
    expect(filtered.body).toMatchObject({ totalResults: 1 });
    expect((await t.query(internal.scim.listUsers, { tenantId, baseUrl: BASE, filter: "displayName co x" })).status).toBe(400);

    const checklists = async () => (await admin.query(api.lifecycle.list, {})).checklists.map((row) => row.kind).sort();
    expect(await checklists()).toEqual(["onboarding"]);

    const disabled = await t.mutation(internal.scim.patchUser, { tenantId, baseUrl: BASE, id, body: { Operations: [{ op: "Replace", path: "active", value: "False" }] } });
    expect(disabled.body).toMatchObject({ active: false });
    expect(await checklists()).toEqual(["offboarding", "onboarding"]);

    expect((await t.mutation(internal.scim.deleteUser, { tenantId, id })).status).toBe(204);
    expect((await t.query(internal.scim.getUser, { tenantId, baseUrl: BASE, id })).status).toBe(404);
    const row = await t.run(async (ctx) => ctx.db.normalizeId("directoryPeople", id) && ctx.db.get(ctx.db.normalizeId("directoryPeople", id)!));
    expect(row?.status).toBe("departed");

    // Northwind's tenant cannot read Contoso's SCIM users.
    const northwind = await t.run(async (ctx) => (await ctx.db.query("tenants").withIndex("by_slug", (q) => q.eq("slug", "northwind")).unique())!._id);
    expect((await t.query(internal.scim.getUser, { tenantId: northwind, baseUrl: BASE, id })).status).toBe(404);
  });
});

describe("SCIM groups", () => {
  test("create, Entra add/remove members, Okta replace, filter, delete", async () => {
    const { t, admin } = await bootTwoCompanies(["scim"]);
    const { token } = await admin.mutation(api.scim.createToken, {});
    const auth = await t.mutation(internal.scim.authorize, { tokenHash: await (await import("@itam/shared")).sha256Hex(new TextEncoder().encode(token)) });
    if (!auth.ok) throw new Error("no auth");
    const tenantId = auth.tenantId;
    const user = async (userName: string) =>
      ((await t.mutation(internal.scim.createUser, { tenantId, baseUrl: BASE, body: { userName, active: true } })).body as { id: string }).id;
    const ada = await user("ada@contoso.example");
    const bob = await user("bob@contoso.example");

    const created = await t.mutation(internal.scim.createGroup, { tenantId, baseUrl: BASE, body: { displayName: "IT Staff", externalId: "g-1", members: [{ value: ada }, { value: "not-a-user" }] } });
    expect(created.status).toBe(201);
    const id = (created.body as { id: string }).id;
    expect((created.body as { members: unknown[] }).members).toHaveLength(1);
    expect((await t.mutation(internal.scim.createGroup, { tenantId, baseUrl: BASE, body: { displayName: "IT Staff" } })).status).toBe(409);

    const added = await t.mutation(internal.scim.patchGroup, { tenantId, baseUrl: BASE, id, body: { Operations: [{ op: "Add", path: "members", value: [{ value: bob }] }] } });
    expect((added.body as { members: Array<{ value: string }> }).members.map((row) => row.value).sort()).toEqual([ada, bob].sort());
    const removed = await t.mutation(internal.scim.patchGroup, { tenantId, baseUrl: BASE, id, body: { Operations: [{ op: "Remove", path: `members[value eq "${ada}"]` }] } });
    expect((removed.body as { members: Array<{ value: string }> }).members.map((row) => row.value)).toEqual([bob]);
    const replaced = await t.mutation(internal.scim.patchGroup, { tenantId, baseUrl: BASE, id, body: { Operations: [{ op: "replace", value: { displayName: "IT", members: [{ value: ada }] } }] } });
    expect(replaced.body).toMatchObject({ displayName: "IT", members: [{ value: ada }] });

    const filtered = await t.query(internal.scim.listGroups, { tenantId, baseUrl: BASE, filter: 'externalId eq "g-1"' });
    expect(filtered.body).toMatchObject({ totalResults: 1 });
    expect((await admin.query(api.scim.groupsOverview, {})).groups).toEqual([{ id, displayName: "IT", members: 1 }]);
    const northwind = await t.run(async (ctx) => (await ctx.db.query("tenants").withIndex("by_slug", (q) => q.eq("slug", "northwind")).unique())!._id);
    expect((await t.query(internal.scim.getGroup, { tenantId: northwind, baseUrl: BASE, id })).status).toBe(404);
    expect((await t.mutation(internal.scim.deleteGroup, { tenantId, id })).status).toBe(204);
  });
});

describe("SCIM base URL", () => {
  const CONVEX = "https://example.convex.site/scim/v2/Users";
  test("each token is rate limited per minute", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
    onTestFinished(() => void vi.useRealTimers());
    const { t, admin } = await bootTwoCompanies(["scim"]);
    const { token } = await admin.mutation(api.scim.createToken, {});
    const tokenHash = await (await import("@itam/shared")).sha256Hex(new TextEncoder().encode(token));
    for (let call = 0; call < 600; call += 1) {
      expect((await t.mutation(internal.scim.authorize, { tokenHash })).ok).toBe(true);
    }
    expect(await t.mutation(internal.scim.authorize, { tokenHash })).toMatchObject({ ok: false, status: 429 });
  });

  test("x-forwarded-host is used only with the Worker's proof and an allowed host", () => {
    expect(scimOriginFor(CONVEX, "evil.example", false, "nidus.sh")).toBe("https://example.convex.site");
    expect(scimOriginFor(CONVEX, "acme.nidus.sh", false, "nidus.sh")).toBe("https://example.convex.site");
    expect(scimOriginFor(CONVEX, "evil.example", true, "nidus.sh")).toBe("https://example.convex.site");
    expect(scimOriginFor(CONVEX, "a.b.nidus.sh", true, "nidus.sh")).toBe("https://example.convex.site");
    expect(scimOriginFor(CONVEX, "acme.nidus.sh/x", true, "nidus.sh")).toBe("https://example.convex.site");
    expect(scimOriginFor(CONVEX, null, true, "nidus.sh")).toBe("https://example.convex.site");
    expect(scimOriginFor(CONVEX, "Acme.Nidus.sh", true, "nidus.sh")).toBe("https://acme.nidus.sh");
    expect(scimOriginFor(CONVEX, "nidus.sh", true, "nidus.sh")).toBe("https://nidus.sh");
  });
});
