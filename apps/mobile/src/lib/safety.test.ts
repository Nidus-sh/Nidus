import { describe, expect, it } from "vitest";
import {
  boundCache,
  cleanCompanySlug,
  countDraftKey,
  endsSession,
  isAnySsoCallback,
  isCancelled,
  isSsoCallback,
  isSsoCallbackPath,
  mailtoUrl,
  signupToken,
  singleFlight,
} from "./safety";

describe("cleanCompanySlug", () => {
  it("keeps only what a host name allows", () => {
    expect(cleanCompanySlug("  Acme ")).toBe("acme");
    expect(cleanCompanySlug("north wind/../evil")).toBe("northwindevil");
    expect(cleanCompanySlug("acme.evil.com")).toBe("acmeevilcom");
    expect(cleanCompanySlug("-acme-co-")).toBe("acme-co");
    expect(cleanCompanySlug("ÄCME@corp")).toBe("cmecorp");
    expect(cleanCompanySlug("a".repeat(80))).toHaveLength(63);
  });
});

describe("mailtoUrl", () => {
  it("opens Mail only for a plain address", () => {
    expect(mailtoUrl("pat@acme.com")).toBe("mailto:pat@acme.com");
    expect(mailtoUrl(" pat.lee+it@mail.acme.co.uk ")).toBe("mailto:pat.lee+it@mail.acme.co.uk");
    expect(mailtoUrl("pat@acme.com?subject=hi")).toBeNull();
    expect(mailtoUrl("pat@acme.com&cc=x@evil.com")).toBeNull();
    expect(mailtoUrl("not an email")).toBeNull();
    expect(mailtoUrl("pat@localhost")).toBeNull();
    expect(mailtoUrl("")).toBeNull();
    expect(mailtoUrl(null)).toBeNull();
  });
});

describe("deep links", () => {
  const token = "abcDEF0123456789_-xyzABC";

  it("accepts a signup link only on https://nidus.sh", () => {
    expect(signupToken(`https://nidus.sh/start/confirm?token=${token}`)).toBe(token);
    expect(signupToken(`http://nidus.sh/start/confirm?token=${token}`)).toBeNull();
    expect(signupToken(`https://evil.sh/start/confirm?token=${token}`)).toBeNull();
    expect(signupToken(`https://nidus.sh.evil.com/start/confirm?token=${token}`)).toBeNull();
    expect(signupToken(`https://acme.nidus.sh/start/confirm?token=${token}`)).toBeNull();
    expect(signupToken(`https://nidus.sh:8443/start/confirm?token=${token}`)).toBeNull();
    expect(signupToken(`https://nidus.sh/start/other?token=${token}`)).toBeNull();
    expect(signupToken("https://nidus.sh/start/confirm?token=short")).toBeNull();
    expect(signupToken(`https://nidus.sh/start/confirm?token=${token}%3Cscript`)).toBeNull();
    expect(signupToken("not a url")).toBeNull();
  });

  it("accepts the Microsoft return only on the callback the app asked for", () => {
    const prod = "https://nidus.sh/mobile/sso/callback";
    expect(isSsoCallback("https://nidus.sh/mobile/sso/callback?code=x", prod)).toBe(true);
    expect(isSsoCallback("https://evil.sh/mobile/sso/callback?code=x", prod)).toBe(false);
    expect(isSsoCallback("https://nidus.sh/other?code=x", prod)).toBe(false);
    expect(isSsoCallback("nidus://sso?code=x", prod)).toBe(false);
    expect(isSsoCallback("nidus://sso?code=x", "nidus://sso")).toBe(true);
    expect(isSsoCallback("evil://sso?code=x", "nidus://sso")).toBe(false);
  });

  it("recognizes Microsoft sign-in return links and router paths", () => {
    expect(isAnySsoCallback("nidus://sso?code=x")).toBe(true);
    expect(isAnySsoCallback("https://nidus.sh/mobile/sso/callback?code=x")).toBe(true);
    expect(isAnySsoCallback("https://evil.sh/mobile/sso/callback?code=x")).toBe(false);
    expect(isAnySsoCallback("nidus://shortcut/trip-start")).toBe(false);

    expect(isSsoCallbackPath("nidus://sso?code=x")).toBe(true);
    expect(isSsoCallbackPath("https://nidus.sh/mobile/sso/callback?code=x")).toBe(true);
    expect(isSsoCallbackPath("/sso?code=x")).toBe(true);
    expect(isSsoCallbackPath("sso?code=x")).toBe(true);
    expect(isSsoCallbackPath("/mobile/sso/callback?code=x")).toBe(true);
    expect(isSsoCallbackPath("https://evil.sh/mobile/sso/callback?code=x")).toBe(false);
    expect(isSsoCallbackPath("/assets/123")).toBe(false);
  });
});

describe("session failures", () => {
  it("ends the session only on 401", () => {
    expect(endsSession({ status: 401 })).toBe(true);
    expect(endsSession({ status: 403 })).toBe(false);
    expect(endsSession({ status: 500 })).toBe(false);
    expect(endsSession(new Error("Could not reach Nidus."))).toBe(false);
    expect(endsSession(null)).toBe(false);
  });

  it("treats a called-off request as cancelled, not an error", () => {
    const abort = new Error("Aborted");
    abort.name = "AbortError";
    expect(isCancelled(abort)).toBe(true);
    expect(isCancelled({ code: "ERR_CANCELED" })).toBe(true);
    expect(isCancelled(new Error("Network request failed"))).toBe(false);
    expect(isCancelled(undefined)).toBe(false);
  });

  it("shares one token refresh between callers that start together", async () => {
    let calls = 0;
    let release: (value: string) => void = () => undefined;
    const refresh = singleFlight(() => {
      calls += 1;
      return new Promise<string>((resolve) => {
        release = resolve;
      });
    });
    const all = Promise.all([refresh(), refresh(), refresh()]);
    release("jwt");
    expect(await all).toEqual(["jwt", "jwt", "jwt"]);
    expect(calls).toBe(1);
    const next = refresh();
    release("jwt2");
    expect(await next).toBe("jwt2");
    expect(calls).toBe(2);
  });

  it("lets the next caller retry after a failed refresh", async () => {
    let calls = 0;
    const refresh = singleFlight(async () => {
      calls += 1;
      if (calls === 1) throw new Error("offline");
      return "jwt";
    });
    await expect(refresh()).rejects.toThrow("offline");
    expect(await refresh()).toBe("jwt");
  });
});

describe("local data", () => {
  it("keys a count draft by backend and person", () => {
    expect(countDraftKey("production:user1")).toBe("nidus.countDraft.production:user1");
    expect(countDraftKey("production:user1")).not.toBe(countDraftKey("production:user2"));
    expect(countDraftKey("production:user1")).not.toBe(countDraftKey("development:user1"));
  });

  it("bounds the place cache, dropping the oldest", () => {
    const cache: Record<string, number> = {};
    for (let i = 0; i < 5; i += 1) cache[`k${i}`] = i;
    expect(Object.keys(boundCache(cache, 3))).toEqual(["k2", "k3", "k4"]);
    expect(boundCache(cache, 10)).toBe(cache);
  });
});
