import { describe, expect, test } from "vitest";
import { bootTwoCompanies } from "../test/kit";
import { api, internal } from "./_generated/api";
import { SCIM_ENTERPRISE_SCHEMA, applyScimPatch, parseScimUser } from "./lib/scimModel";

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
