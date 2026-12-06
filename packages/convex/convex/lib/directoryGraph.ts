/**
 * Microsoft Graph directory reads for the people sync (DECISIONS.md,
 * Directory people sync). App-only token (client credentials, `.default`)
 * like the Intune fetch. Needs the Application permission User.Read.All.
 * Every network call goes through an injectable `fetch` so tests and local
 * dev use the fake directory in `directoryFake.ts`, never real Graph.
 */

export const GRAPH_ORIGIN = "https://graph.microsoft.com";

const BASE_SELECT = [
  "id",
  "displayName",
  "mail",
  "userPrincipalName",
  "jobTitle",
  "department",
  "officeLocation",
  "companyName",
  "employeeId",
  "accountEnabled",
  "usageLocation",
  "city",
  "country",
  "userType",
  "assignedLicenses",
  "manager",
];

export function initialDeltaUrl() {
  return `${GRAPH_ORIGIN}/v1.0/users/delta?$select=${BASE_SELECT.join(",")}`;
}

export type DirectoryUser = {
  entraObjectId: string;
  removed: boolean;
  displayName?: string;
  mail?: string;
  userPrincipalName?: string;
  jobTitle?: string;
  department?: string;
  officeLocation?: string;
  companyName?: string;
  employeeId?: string;
  costCenter?: string;
  division?: string;
  /** undefined = not reported on this page, null = manager removed. */
  managerEntraId?: string | null;
  accountEnabled?: boolean;
  usageLocation?: string;
  city?: string;
  country?: string;
  userType?: "Member" | "Guest";
  /** undefined = not reported on this page; else whether any license is assigned. */
  hasLicense?: boolean;
};

export type GraphErrorKind = "permission" | "auth" | "throttled" | "expired" | "config" | "other";

export class GraphError extends Error {
  constructor(
    public kind: GraphErrorKind,
    message: string,
    public retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

export const PERMISSION_MESSAGE =
  "Microsoft Graph denied access (403). Add the Application permission User.Read.All to the Nidus app registration in Entra, grant admin consent, then press Retry. Sign-in is not affected.";

function asRecord(value: unknown) {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function str(value: unknown) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.replace(/\s+/g, " ").trim();
  return trimmed ? trimmed.slice(0, 200) : undefined;
}

function graphLink(value: unknown) {
  const link = typeof value === "string" ? value : undefined;
  return link && link.startsWith(`${GRAPH_ORIGIN}/`) ? link : undefined;
}

export function parseDeltaPage(body: unknown): {
  users: DirectoryUser[];
  nextLink?: string;
  deltaLink?: string;
} {
  const record = asRecord(body);
  const rows = Array.isArray(record?.value) ? record.value : [];
  const users: DirectoryUser[] = [];
  for (const row of rows) {
    const item = asRecord(row);
    const id = str(item?.id);
    if (!item || !id) continue;
    if (item["@removed"]) {
      users.push({ entraObjectId: id, removed: true });
      continue;
    }
    let managerEntraId: string | null | undefined;
    const managerDelta = item["manager@delta"];
    if (Array.isArray(managerDelta)) {
      const first = asRecord(managerDelta[0]);
      managerEntraId = first && !first["@removed"] ? (str(first.id) ?? null) : null;
    } else if (asRecord(item.manager)) {
      managerEntraId = str(asRecord(item.manager)?.id) ?? null;
    }
    const org = asRecord(item.employeeOrgData);
    const userType = str(item.userType);
    users.push({
      entraObjectId: id,
      removed: false,
      displayName: str(item.displayName),
      mail: str(item.mail)?.toLowerCase(),
      userPrincipalName: str(item.userPrincipalName)?.toLowerCase(),
      jobTitle: str(item.jobTitle),
      department: str(item.department),
      officeLocation: str(item.officeLocation),
      companyName: str(item.companyName),
      employeeId: str(item.employeeId),
      costCenter: str(org?.costCenter),
      division: str(org?.division),
      managerEntraId,
      accountEnabled: typeof item.accountEnabled === "boolean" ? item.accountEnabled : undefined,
      usageLocation: str(item.usageLocation),
      city: str(item.city),
      country: str(item.country),
      userType: userType === "Guest" ? "Guest" : userType === "Member" ? "Member" : undefined,
      hasLicense: Array.isArray(item.assignedLicenses) ? item.assignedLicenses.length > 0 : undefined,
    });
  }
  return {
    users,
    nextLink: graphLink(record?.["@odata.nextLink"]),
    deltaLink: graphLink(record?.["@odata.deltaLink"]),
  };
}

/** Most manager lookups one page makes (a Graph page holds at most 100 users). */
export const MANAGER_LOOKUP_CAP = 100;

/**
 * Who on a page needs a direct manager lookup (#71). In a full pass, a user
 * reported without a manager may only be missing it, so each is looked up.
 * A delta page leaves out managers that did not change, so its users are
 * looked up only when the run carries no manager data at all (Graph refused
 * `$select=manager`, see fetchDeltaPage).
 */
export function managerLookupIds(users: DirectoryUser[], mode: "full" | "delta", managerDropped: boolean) {
  if (mode === "delta" && !managerDropped) return [];
  return users
    .filter((user) => !user.removed && user.managerEntraId === undefined)
    .map((user) => user.entraObjectId)
    .slice(0, MANAGER_LOOKUP_CAP);
}

/**
 * Reads `/users/{id}/manager` for each id in $batch requests of 20.
 * Result: the manager's object id, or null when Graph says there is none
 * (404). Ids Graph would not answer for (403, throttling, other errors) are
 * left out, so the stored manager stays as it was.
 */
export async function fetchManagers(ids: string[], token: string, fetchImpl: typeof fetch) {
  const result = new Map<string, string | null>();
  for (let start = 0; start < ids.length; start += 20) {
    const chunk = ids.slice(start, start + 20);
    const response = await fetchImpl(`${GRAPH_ORIGIN}/v1.0/$batch`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        requests: chunk.map((id, index) => ({
          id: String(index),
          method: "GET",
          url: `/users/${encodeURIComponent(id)}/manager?$select=id`,
        })),
      }),
    });
    if (!response.ok) await failure(response, "Directory manager lookup");
    const body = asRecord(await response.json());
    const responses = Array.isArray(body?.responses) ? body.responses : [];
    for (const entry of responses) {
      const item = asRecord(entry);
      const index = Number(item?.id);
      const userId = Number.isInteger(index) ? chunk[index] : undefined;
      if (!userId) continue;
      if (item?.status === 404) {
        result.set(userId, null);
        continue;
      }
      if (item?.status !== 200) continue;
      const managerId = str(asRecord(item.body)?.id);
      if (managerId) result.set(userId, managerId);
    }
  }
  return result;
}

/** Microsoft's error code/message, trimmed; never echoes headers with tokens. */
export async function graphErrorDetail(response: Response) {
  let code = "";
  let message = "";
  try {
    const body = asRecord(await response.json());
    const error = asRecord(body?.error);
    code = str(error?.code) ?? "";
    message = str(error?.message) ?? "";
  } catch {
    // Body was empty or not JSON.
  }
  let wwwAuthenticate = "";
  if (response.status === 401 || response.status === 403) {
    wwwAuthenticate = (str(response.headers.get("WWW-Authenticate")) ?? "").replace(
      /(eyJ[\w-]+\.[\w-]+\.[\w-]+)/g,
      "[redacted]",
    );
  }
  const parts = [code && message ? `${code}: ${message}` : code || message];
  if (wwwAuthenticate) parts.push(`WWW-Authenticate: ${wwwAuthenticate}`);
  return { code, message, wwwAuthenticate, text: parts.filter(Boolean).join(" | ") };
}

async function failure(response: Response, label: string, path = ""): Promise<never> {
  const detail = await graphErrorDetail(response);
  const code = detail.code;
  if (response.status >= 400) {
    console.warn(`[directory] Graph ${label}${path ? ` ${path}` : ""} failed ${response.status}: ${detail.text || "(no body)"}`);
  }
  if (response.status === 403) {
    throw new GraphError("permission", detail.text ? `${PERMISSION_MESSAGE} Microsoft said: ${detail.text}` : PERMISSION_MESSAGE);
  }
  if (response.status === 429 || response.status === 503) {
    const retry = Number(response.headers.get("Retry-After"));
    throw new GraphError(
      "throttled",
      `Microsoft Graph is throttling requests (${response.status}). Nidus will retry automatically.`,
      Number.isFinite(retry) && retry > 0 ? Math.min(retry, 600) : 30,
    );
  }
  if (response.status === 410 || /syncStateNotFound|resyncRequired|syncStateInvalid/i.test(code)) {
    throw new GraphError("expired", "The saved directory delta link expired; running a full resync.");
  }
  const target = path ? ` to ${path}` : "";
  const said = detail.text ? `: ${detail.text}` : "";
  if (response.status === 401) {
    throw new GraphError(
      "auth",
      `Graph rejected the request${target} (401)${said}. Check that the Application permission User.Read.All is granted with admin consent.`,
    );
  }
  throw new GraphError("other", `${label} failed (${response.status})${said}.`);
}

export async function fetchAppToken(
  config: { tenantId: string; clientId: string; clientSecret: string },
  fetchImpl: typeof fetch,
) {
  const response = await fetchImpl(
    `https://login.microsoftonline.com/${encodeURIComponent(config.tenantId)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: config.clientId,
        client_secret: config.clientSecret,
        scope: `${GRAPH_ORIGIN}/.default`,
      }),
    },
  );
  if (!response.ok) {
    if (response.status === 400 || response.status === 401) {
      throw new GraphError(
        "auth",
        `Entra token request was rejected (${response.status}). Check the client secret on this page.`,
      );
    }
    await failure(response, "Entra token request");
  }
  // Do not use str(): it caps values at 200 chars, and access tokens are ~1-2 KB JWTs.
  const raw = asRecord(await response.json())?.access_token;
  const token = typeof raw === "string" ? raw.trim() : "";
  if (!token) throw new GraphError("auth", "Entra token request returned no token.");
  return token;
}

/** Delta URL with `manager` dropped from $select, or null if it had none. */
export function withoutManagerSelect(url: string) {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.searchParams.has("$skiptoken") || parsed.searchParams.has("$deltatoken")) return null;
  const select = parsed.searchParams.get("$select");
  if (!select) return null;
  const fields = select.split(",");
  if (!fields.includes("manager")) return null;
  return `${parsed.origin}${parsed.pathname}?$select=${fields.filter((field) => field !== "manager").join(",")}`;
}

async function getDelta(url: string, token: string, fetchImpl: typeof fetch) {
  return fetchImpl(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", Prefer: "odata.maxpagesize=100" },
  });
}

export async function fetchDeltaPage(url: string, token: string, fetchImpl: typeof fetch) {
  if (!url.startsWith(`${GRAPH_ORIGIN}/`)) {
    throw new GraphError("config", "Refusing a directory link outside Microsoft Graph.");
  }
  let response = await getDelta(url, token, fetchImpl);
  let managerDropped = false;
  if (!response.ok && (response.status === 400 || response.status === 401)) {
    const fallback = withoutManagerSelect(url);
    if (fallback) {
      const detail = await graphErrorDetail(response.clone());
      console.warn(
        `[directory] Graph /users/delta rejected $select with manager (${response.status}): ${detail.text || "(no body)"}; retrying once without manager.`,
      );
      response = await getDelta(fallback, token, fetchImpl);
      managerDropped = true;
    }
  }
  if (!response.ok) await failure(response, "Directory page", "/users/delta");
  return { ...parseDeltaPage(await response.json()), managerDropped };
}

/**
 * Cost center and division live in `employeeOrgData`, which /users/delta does
 * not return. One $batch (20 per request) reads it for the page's users.
 */
export async function fetchOrgData(ids: string[], token: string, fetchImpl: typeof fetch) {
  const result = new Map<string, { costCenter?: string; division?: string }>();
  for (let start = 0; start < ids.length; start += 20) {
    const chunk = ids.slice(start, start + 20);
    const response = await fetchImpl(`${GRAPH_ORIGIN}/v1.0/$batch`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        requests: chunk.map((id, index) => ({
          id: String(index),
          method: "GET",
          url: `/users/${encodeURIComponent(id)}?$select=id,employeeOrgData`,
        })),
      }),
    });
    if (!response.ok) await failure(response, "Directory org data");
    const body = asRecord(await response.json());
    const responses = Array.isArray(body?.responses) ? body.responses : [];
    for (const entry of responses) {
      const item = asRecord(entry);
      if (item?.status === 403) throw new GraphError("permission", PERMISSION_MESSAGE);
      const user = asRecord(item?.body);
      const id = str(user?.id);
      if (!id) continue;
      const org = asRecord(user?.employeeOrgData);
      result.set(id, { costCenter: str(org?.costCenter), division: str(org?.division) });
    }
  }
  return result;
}
