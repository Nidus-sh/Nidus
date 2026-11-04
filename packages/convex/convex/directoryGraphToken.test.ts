import { describe, expect, it, vi } from "vitest";
import { fetchAppToken, fetchDeltaPage, GRAPH_ORIGIN } from "./lib/directoryGraph";

const longToken = `eyJ${"a".repeat(900)}.eyJ${"b".repeat(900)}.${"c".repeat(342)}`;

describe("directory Graph token", () => {
  it("passes the full access_token as the Bearer header", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      if (String(url).includes("login.microsoftonline.com")) {
        return new Response(JSON.stringify({ token_type: "Bearer", expires_in: 3599, access_token: longToken }), { status: 200 });
      }
      return new Response(JSON.stringify({ value: [], "@odata.deltaLink": `${GRAPH_ORIGIN}/v1.0/users/delta?$deltatoken=x` }), { status: 200 });
    }) as unknown as typeof fetch;
    const token = await fetchAppToken({ tenantId: "t", clientId: "c", clientSecret: "s" }, fetchImpl);
    expect(token).toBe(longToken);
    await fetchDeltaPage(`${GRAPH_ORIGIN}/v1.0/users/delta?$select=id`, token, fetchImpl);
    const call = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[1];
    expect((call[1] as RequestInit).headers).toMatchObject({ Authorization: `Bearer ${longToken}` });
  });
});
