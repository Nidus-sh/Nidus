import { resolveRequestHost } from "@itam/shared";
import type { Doc } from "../_generated/dataModel";

/** SCIM 2.0 resource mapping for directory people (see scim.ts). */
export const SCIM_USER_SCHEMA = "urn:ietf:params:scim:schemas:core:2.0:User";
export const SCIM_ENTERPRISE_SCHEMA = "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User";
export const SCIM_LIST_SCHEMA = "urn:ietf:params:scim:api:messages:2.0:ListResponse";
export const SCIM_ERROR_SCHEMA = "urn:ietf:params:scim:api:messages:2.0:Error";
export const SCIM_MAX_COUNT = 100;

export type ScimUserInput = {
  userName?: string;
  externalId?: string;
  displayName?: string;
  givenName?: string;
  familyName?: string;
  email?: string;
  active?: boolean;
  title?: string;
  department?: string;
  employeeNumber?: string;
  costCenter?: string;
};

function str(value: unknown, max = 200) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.replace(/\s+/g, " ").trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

function bool(value: unknown) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value.trim().toLowerCase() === "true";
  return undefined;
}

/** Reads a SCIM User resource body (POST or PUT). */
export function parseScimUser(body: unknown): ScimUserInput {
  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const name = record.name && typeof record.name === "object" ? (record.name as Record<string, unknown>) : {};
  const emails = Array.isArray(record.emails) ? (record.emails as Array<Record<string, unknown>>) : [];
  const email = emails.find((row) => row && row.primary === true) ?? emails.find((row) => row && row.type === "work") ?? emails[0];
  const enterprise =
    record[SCIM_ENTERPRISE_SCHEMA] && typeof record[SCIM_ENTERPRISE_SCHEMA] === "object"
      ? (record[SCIM_ENTERPRISE_SCHEMA] as Record<string, unknown>)
      : {};
  return {
    userName: str(record.userName),
    externalId: str(record.externalId),
    displayName: str(record.displayName) ?? str(name.formatted),
    givenName: str(name.givenName),
    familyName: str(name.familyName),
    email: str(email?.value)?.toLowerCase(),
    active: bool(record.active),
    title: str(record.title),
    department: str(enterprise.department),
    employeeNumber: str(enterprise.employeeNumber),
    costCenter: str(enterprise.costCenter),
  };
}

/** Applies SCIM PatchOp operations on top of the current values. */
export function applyScimPatch(current: ScimUserInput, operations: unknown): ScimUserInput {
  const next: ScimUserInput = { ...current };
  const ops = Array.isArray(operations) ? operations : [];
  const set = (path: string, value: unknown, remove: boolean) => {
    const key = path.trim().toLowerCase();
    const text = remove ? undefined : str(value);
    if (key === "active") next.active = remove ? undefined : bool(value);
    else if (key === "username") next.userName = text;
    else if (key === "externalid") next.externalId = text;
    else if (key === "displayname" || key === "name.formatted") next.displayName = text;
    else if (key === "name.givenname") next.givenName = text;
    else if (key === "name.familyname") next.familyName = text;
    else if (key === "title") next.title = text;
    else if (key.startsWith("emails")) next.email = text?.toLowerCase();
    else if (key === `${SCIM_ENTERPRISE_SCHEMA}:department`.toLowerCase()) next.department = text;
    else if (key === `${SCIM_ENTERPRISE_SCHEMA}:employeenumber`.toLowerCase()) next.employeeNumber = text;
    else if (key === `${SCIM_ENTERPRISE_SCHEMA}:costcenter`.toLowerCase()) next.costCenter = text;
  };
  for (const raw of ops) {
    const op = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const kind = String(op.op ?? "").toLowerCase();
    const remove = kind === "remove";
    if (kind !== "add" && kind !== "replace" && !remove) continue;
    if (typeof op.path === "string" && op.path) {
      // emails[type eq "work"].value and similar collapse to "emails".
      set(op.path.replace(/\[.*?\]/g, "").replace(/\.value$/, ""), Array.isArray(op.value) ? (op.value[0] as Record<string, unknown>)?.value : op.value, remove);
    } else if (op.value && typeof op.value === "object") {
      for (const [path, value] of Object.entries(op.value as Record<string, unknown>)) {
        if (path === SCIM_ENTERPRISE_SCHEMA && value && typeof value === "object") {
          for (const [sub, subValue] of Object.entries(value as Record<string, unknown>)) set(`${SCIM_ENTERPRISE_SCHEMA}:${sub}`, subValue, false);
        } else if (path === "name" && value && typeof value === "object") {
          for (const [sub, subValue] of Object.entries(value as Record<string, unknown>)) set(`name.${sub}`, subValue, false);
        } else if (path === "emails" && Array.isArray(value)) {
          set("emails", (value[0] as Record<string, unknown>)?.value, false);
        } else {
          set(path, value, false);
        }
      }
    }
  }
  return next;
}

export function inputFromPerson(person: Doc<"directoryPeople">): ScimUserInput {
  return {
    userName: person.userPrincipalName,
    externalId: person.entraObjectId.startsWith("scim:") ? person.entraObjectId.slice(5) : undefined,
    displayName: person.displayName,
    email: person.mail,
    active: person.status === "active",
    title: person.jobTitle,
    department: person.department,
    employeeNumber: person.employeeId,
    costCenter: person.costCenter,
  };
}

export function presentScimUser(person: Doc<"directoryPeople">, baseUrl: string) {
  const values = inputFromPerson(person);
  return {
    schemas: [SCIM_USER_SCHEMA, SCIM_ENTERPRISE_SCHEMA],
    id: person._id,
    ...(values.externalId ? { externalId: values.externalId } : {}),
    userName: values.userName ?? values.email ?? person._id,
    displayName: person.displayName,
    name: { formatted: person.displayName },
    active: values.active,
    ...(values.email ? { emails: [{ value: values.email, type: "work", primary: true }] } : {}),
    ...(values.title ? { title: values.title } : {}),
    [SCIM_ENTERPRISE_SCHEMA]: {
      ...(values.department ? { department: values.department } : {}),
      ...(values.employeeNumber ? { employeeNumber: values.employeeNumber } : {}),
      ...(values.costCenter ? { costCenter: values.costCenter } : {}),
    },
    meta: {
      resourceType: "User",
      created: new Date(person.createdAt).toISOString(),
      lastModified: new Date(person.updatedAt).toISOString(),
      location: `${baseUrl}/Users/${person._id}`,
    },
  };
}

export function scimError(status: number, detail: string, scimType?: string) {
  return { status, body: { schemas: [SCIM_ERROR_SCHEMA], status: String(status), detail, ...(scimType ? { scimType } : {}) } };
}


export const SERVICE_PROVIDER_CONFIG = {
  schemas: ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
  patch: { supported: true },
  bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
  filter: { supported: true, maxResults: SCIM_MAX_COUNT },
  changePassword: { supported: false },
  sort: { supported: false },
  etag: { supported: false },
  authenticationSchemes: [{ type: "oauthbearertoken", name: "Bearer token", description: "A SCIM token from Nidus Administration → API and webhooks." }],
};

export const SCIM_GROUP_SCHEMA = "urn:ietf:params:scim:schemas:core:2.0:Group";
export const SCIM_GROUP_MEMBERS_MAX = 5000;

/** Member ids from a Group body or a PatchOp value. */
export function memberIdsFrom(value: unknown): string[] {
  const rows = Array.isArray(value) ? value : value && typeof value === "object" ? [value] : [];
  return rows
    .map((row) => (row && typeof row === "object" ? (row as Record<string, unknown>).value : undefined))
    .filter((id): id is string => typeof id === "string" && id.length > 0 && id.length < 100);
}

/**
 * Applies Group PatchOps to a member list and name. Handles Entra's
 * `{op: "Add", path: "members", value: [{value}]}`, removal by
 * `path: 'members[value eq "id"]'`, and replace of `displayName`.
 */
export function applyGroupPatch(current: { displayName: string; members: string[] }, operations: unknown) {
  let displayName = current.displayName;
  const members = new Set(current.members);
  for (const raw of Array.isArray(operations) ? operations : []) {
    const op = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const kind = String(op.op ?? "").toLowerCase();
    const path = typeof op.path === "string" ? op.path.trim() : "";
    const filtered = /^members\[\s*value\s+eq\s+"([^"]+)"\s*\]$/i.exec(path);
    if (path.toLowerCase() === "members" || filtered) {
      if (kind === "add") for (const id of memberIdsFrom(op.value)) members.add(id);
      else if (kind === "remove") {
        if (filtered) members.delete(filtered[1]!);
        else if (op.value === undefined) members.clear();
        else for (const id of memberIdsFrom(op.value)) members.delete(id);
      } else if (kind === "replace") {
        members.clear();
        for (const id of memberIdsFrom(op.value)) members.add(id);
      }
    } else if (path.toLowerCase() === "displayname" && (kind === "replace" || kind === "add") && typeof op.value === "string") {
      displayName = op.value.trim().slice(0, 200) || displayName;
    } else if (!path && op.value && typeof op.value === "object") {
      const value = op.value as Record<string, unknown>;
      if (typeof value.displayName === "string") displayName = value.displayName.trim().slice(0, 200) || displayName;
      if ("members" in value && kind === "replace") {
        members.clear();
        for (const id of memberIdsFrom(value.members)) members.add(id);
      } else if ("members" in value) {
        for (const id of memberIdsFrom(value.members)) members.add(id);
      }
    }
  }
  return { displayName, members: [...members] };
}

export function presentScimGroup(group: Doc<"scimGroups">, baseUrl: string) {
  return {
    schemas: [SCIM_GROUP_SCHEMA],
    id: group._id,
    ...(group.externalId ? { externalId: group.externalId } : {}),
    displayName: group.displayName,
    // `$ref` is optional in SCIM, and Convex values cannot have `$` keys.
    members: group.memberIds.map((id) => ({ value: id })),
    meta: {
      resourceType: "Group",
      created: new Date(group.createdAt).toISOString(),
      lastModified: new Date(group.updatedAt).toISOString(),
      location: `${baseUrl}/Groups/${group._id}`,
    },
  };
}

/**
 * Origin for SCIM `meta.location` URLs. The web Worker forwards the company's
 * host in x-forwarded-host; it counts only with the Worker's proof and only
 * when it is the apex or a company under it. Otherwise the Convex URL is used.
 */
export function scimOriginFor(requestUrl: string, forwardedHost: string | null, fromWorker: boolean, apexDomain: string) {
  const fallback = new URL(requestUrl).origin;
  const host = forwardedHost?.trim().toLowerCase() ?? "";
  if (!host || !fromWorker || !/^[a-z0-9.-]+$/.test(host)) return fallback;
  const kind = resolveRequestHost(host, apexDomain).kind;
  return kind === "company" || kind === "apex" ? `https://${host}` : fallback;
}
