/**
 * A fake Microsoft Graph for the directory sync, used by local dev
 * (ITAM_LOCAL_DEV_BYPASS or ITAM_DIRECTORY_FAKE=fixtures) and tests. It
 * answers the token endpoint, /users/delta paging and $batch the way Graph
 * does, over a deterministic directory of a few hundred people.
 * ITAM_DIRECTORY_FAKE=forbidden returns 403 like a missing User.Read.All.
 */
import { GRAPH_ORIGIN } from "./directoryGraph";

const DEPARTMENTS = [
  ["Information Technology", "CC-1100"],
  ["Finance", "CC-1200"],
  ["Human Resources", "CC-1300"],
  ["Residential Services", "CC-2100"],
  ["Day Programs", "CC-2200"],
  ["Facilities", "CC-3100"],
  ["Development", "CC-3200"],
  ["Clinical Services", "CC-2300"],
] as const;
/** The fake directory's cost center for a department name, if it is one of ours. */
export function fakeDepartmentCostCenter(department: string): string | undefined {
  return DEPARTMENTS.find(([name]) => name === department)?.[1];
}
const FIRST = ["Ana", "Ben", "Carla", "Dev", "Elena", "Femi", "Grace", "Hugo", "Iris", "Jamal", "Kira", "Luis", "Maya", "Noah", "Omar", "Priya", "Quinn", "Rosa", "Sam", "Tara", "Uma", "Victor", "Wen", "Ximena", "Yusuf", "Zoe"];
const LAST = ["Alvarez", "Brooks", "Chen", "Diaz", "Evans", "Fischer", "Garcia", "Hughes", "Ibrahim", "Jones", "Kim", "Lopez", "Murphy", "Nguyen", "Okafor", "Patel", "Reyes", "Singh", "Torres", "Walsh"];
const OFFICES = ["Main Office", "North Campus", "Riverside", "Remote"];
const TITLES = ["Coordinator", "Specialist", "Analyst", "Associate", "Technician", "Supervisor"];

export const FAKE_PAGE_SIZE = 50;

function oid(index: number) {
  const hex = (index + 1).toString(16).padStart(12, "0");
  return `d0000000-0000-4000-8000-${hex}`;
}

export function fakeDirectory(count = 320, domain = "contoso.example") {
  const people: Array<Record<string, unknown>> = [];
  for (let i = 0; i < count; i += 1) {
    const [department, costCenter] = DEPARTMENTS[i % DEPARTMENTS.length];
    const first = FIRST[i % FIRST.length];
    const last = LAST[(i * 7) % LAST.length];
    const guest = i % 13 === 12;
    const isHead = i < DEPARTMENTS.length;
    const upn = guest
      ? `${first}.${last}${i}_partner.example#EXT#@${domain}`.toLowerCase()
      : `${first}.${last}${i}@${domain}`.toLowerCase();
    people.push({
      id: oid(i),
      displayName: `${first} ${last}${guest ? " (Guest)" : ""}`,
      mail: guest ? `${first}.${last}@partner.example`.toLowerCase() : upn,
      userPrincipalName: upn,
      jobTitle: isHead ? `Director of ${department}` : guest ? "Contractor" : `${department.split(" ")[0]} ${TITLES[i % TITLES.length]}`,
      department: guest ? null : department,
      officeLocation: OFFICES[i % OFFICES.length],
      companyName: guest ? "Partner Co" : "Contoso",
      employeeId: guest ? null : `E${(10000 + i).toString()}`,
      accountEnabled: i % 41 !== 40,
      usageLocation: "US",
      city: ["Fall River", "New Bedford", "Providence"][i % 3],
      country: "United States",
      userType: guest ? "Guest" : "Member",
      // Every 9th person (and every guest) has no license, like shared mailboxes and service accounts.
      assignedLicenses: guest || i % 9 === 8 ? [] : [{ skuId: "c7df2760-2c81-4ef7-b578-5b5392b571df", disabledPlans: [] }],
      employeeOrgData: guest ? null : { costCenter, division: i % 2 ? "Programs" : "Operations" },
      ...(isHead || guest ? {} : { "manager@delta": [{ id: oid(i % DEPARTMENTS.length) }] }),
    });
  }
  return people;
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

export function createFakeGraphFetch(
  options: { mode?: string; count?: number; /** Leave manager out of /users/delta, like a tenant that drops it. */ omitManager?: boolean } = {},
): typeof fetch {
  const directory = fakeDirectory(options.count ?? 320);
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith("https://login.microsoftonline.com/")) {
      return json({ access_token: "fake-token", token_type: "Bearer", expires_in: 3600 });
    }
    if (options.mode === "forbidden") {
      return json({ error: { code: "Authorization_RequestDenied", message: "Insufficient privileges" } }, 403);
    }
    if (url === `${GRAPH_ORIGIN}/v1.0/$batch`) {
      const body = JSON.parse(String(init?.body ?? "{}")) as { requests: Array<{ id: string; url: string }> };
      return json({
        responses: body.requests.map((request) => {
          const path = request.url.split("/users/")[1]?.split("?")[0] ?? "";
          const [rawId, sub] = path.split("/");
          const id = decodeURIComponent(rawId ?? "");
          const person = directory.find((row) => row.id === id);
          if (sub === "manager") {
            const managerId = (person?.["manager@delta"] as Array<{ id: string }> | undefined)?.[0]?.id;
            return managerId
              ? { id: request.id, status: 200, body: { "@odata.type": "#microsoft.graph.user", id: managerId } }
              : { id: request.id, status: 404, body: { error: { code: "Request_ResourceNotFound" } } };
          }
          return person
            ? { id: request.id, status: 200, body: { id, employeeOrgData: person.employeeOrgData } }
            : { id: request.id, status: 404, body: {} };
        }),
      });
    }
    if (url.startsWith(`${GRAPH_ORIGIN}/v1.0/users/delta`)) {
      const parsed = new URL(url);
      if (parsed.searchParams.get("$deltatoken")) {
        return json({ value: [], "@odata.deltaLink": url });
      }
      const page = Number(parsed.searchParams.get("$skiptoken")?.replace("fake-", "") ?? "0");
      const rows = directory
        .slice(page * FAKE_PAGE_SIZE, (page + 1) * FAKE_PAGE_SIZE)
        .map(({ employeeOrgData: _org, "manager@delta": manager, ...rest }) =>
          options.omitManager || manager === undefined ? rest : { ...rest, "manager@delta": manager },
        );
      const more = (page + 1) * FAKE_PAGE_SIZE < directory.length;
      return json({
        value: rows,
        ...(more
          ? { "@odata.nextLink": `${GRAPH_ORIGIN}/v1.0/users/delta?$skiptoken=fake-${page + 1}` }
          : { "@odata.deltaLink": `${GRAPH_ORIGIN}/v1.0/users/delta?$deltatoken=fake-1` }),
      });
    }
    return json({ error: { code: "NotFound" } }, 404);
  }) as typeof fetch;
}
