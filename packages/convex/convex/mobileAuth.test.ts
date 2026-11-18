import { describe, expect, it, test } from "vitest";
import {
  appCallbackUrl,
  challengeFor,
  finishPath,
  isChallenge,
  isHandoffCode,
  isVerifier,
  mobileCompanySlug,
  startPage,
  verifierMatches,
} from "./lib/mobileAuth";

const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";

describe("mobile SSO handoff helpers", () => {
  it("computes the RFC 7636 S256 challenge", async () => {
    // Test vector from RFC 7636 appendix B.
    expect(await challengeFor(verifier)).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it("matches only the right verifier", async () => {
    const challenge = await challengeFor(verifier);
    expect(await verifierMatches(verifier, challenge)).toBe(true);
    expect(await verifierMatches(`${verifier.slice(0, -1)}A`, challenge)).toBe(false);
    expect(await verifierMatches("short", challenge)).toBe(false);
    expect(await verifierMatches(verifier, "not-a-challenge")).toBe(false);
  });

  it("validates inputs", () => {
    expect(isChallenge("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")).toBe(true);
    expect(isChallenge("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-c=")).toBe(false);
    expect(isVerifier(verifier)).toBe(true);
    expect(isVerifier("a".repeat(42))).toBe(false);
    expect(isHandoffCode("a".repeat(40))).toBe(true);
    expect(isHandoffCode("a".repeat(40) + "-")).toBe(false);
    expect(mobileCompanySlug(" Acme ")).toBe("acme");
    expect(mobileCompanySlug("../evil")).toBeNull();
    expect(mobileCompanySlug(42)).toBeNull();
  });

  it("builds app callback and finish URLs", () => {
    expect(appCallbackUrl({ code: "abc" })).toBe("nidus://sso?code=abc");
    expect(appCallbackUrl({ error: "a b" })).toBe("nidus://sso?error=a+b");
    expect(finishPath("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")).toBe(
      "/api/auth/mobile/sso/finish?challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });

  it("start page uses the nonce and cannot be broken out of", () => {
    const html = startPage({ slug: "acme</script><script>alert(1)", challenge: "x", nonce: "n0nce" });
    expect(html).toContain('<script nonce="n0nce">');
    expect(html).not.toContain("</script><script>alert(1)");
    expect(html).toContain("/api/auth/sign-in/social");
    expect(html).toContain('provider: "microsoft"');
  });
});

describe("mobile SSO finish is bound to a start in the same browser", () => {
  const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
  const SECRET = "better-auth-secret-for-tests-0123456789";

  test("the start cookie is signed and cannot be forged", async () => {
    const { mobileSsoCookieValue, signMobileSsoCookie, verifyMobileSsoCookie, readMobileSsoCookie } = await import(
      "./lib/mobileAuthPlugin"
    );
    const value = mobileSsoCookieValue(CHALLENGE, 1_700_000_000_000);
    const signed = await signMobileSsoCookie(SECRET, value);
    expect(await verifyMobileSsoCookie(SECRET, signed)).toBe(value);
    expect(readMobileSsoCookie(value)).toEqual({ challenge: CHALLENGE, startedAt: 1_700_000_000_000, https: false });
    expect(await verifyMobileSsoCookie("another-secret-0123456789abcdef", signed)).toBeNull();
    expect(await verifyMobileSsoCookie(SECRET, `${mobileSsoCookieValue(CHALLENGE, 1)}~${signed.split("~")[1]}`)).toBeNull();
    expect(await verifyMobileSsoCookie(SECRET, null)).toBeNull();
  });

  test("an older web session or another challenge is refused", async () => {
    const { finishAllowed } = await import("./lib/mobileAuthPlugin");
    const now = Date.now();
    const started = { challenge: CHALLENGE, startedAt: now - 60_000 };
    // A session made by the Microsoft sign-in this start began.
    expect(finishAllowed(started, CHALLENGE, now - 30_000, now)).toBe(true);
    // No start cookie: an app opened /finish directly.
    expect(finishAllowed(null, CHALLENGE, now - 30_000, now)).toBe(false);
    // A start for a different challenge.
    expect(finishAllowed(started, "x".repeat(43), now - 30_000, now)).toBe(false);
    // A web session from before the start.
    expect(finishAllowed(started, CHALLENGE, now - 3_600_000, now)).toBe(false);
    // A stale start.
    expect(finishAllowed({ challenge: CHALLENGE, startedAt: now - 20 * 60_000 }, CHALLENGE, now - 60_000, now)).toBe(false);
  });
});

describe("Universal Link callback", () => {
  test("the https choice is part of the signed cookie and needs an https site", async () => {
    const { mobileSsoCookieValue, readMobileSsoCookie } = await import("./lib/mobileAuthPlugin");
    const { httpsCallbackUrl } = await import("./lib/mobileAuth");
    const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
    expect(readMobileSsoCookie(mobileSsoCookieValue(challenge, 5, true))).toEqual({ challenge, startedAt: 5, https: true });
    expect(readMobileSsoCookie(mobileSsoCookieValue(challenge, 5))).toEqual({ challenge, startedAt: 5, https: false });
    expect(readMobileSsoCookie(`${challenge}.5.x`)).toBeNull();
    const saved = process.env.SITE_URL;
    process.env.SITE_URL = "https://nidus.sh";
    expect(httpsCallbackUrl({ code: "abc" })).toBe("https://nidus.sh/mobile/sso/callback?code=abc");
    process.env.SITE_URL = "http://127.0.0.1:43123";
    expect(httpsCallbackUrl({ code: "abc" })).toBeNull();
    if (saved === undefined) delete process.env.SITE_URL;
    else process.env.SITE_URL = saved;
  });
});

describe("mobile SSO cookie reaches /finish on the apex", () => {
  test("scoped to the cross-subdomain cookie domain when Better Auth uses one", async () => {
    const { mobileSsoCookieDomain, mobileSsoSetCookie } = await import("./lib/mobileAuthPlugin");
    const domain = mobileSsoCookieDomain({ advanced: { crossSubDomainCookies: { enabled: true, domain: "nidus.sh" } } });
    expect(domain).toBe("nidus.sh");
    expect(mobileSsoSetCookie("v~s", { secure: true, domain })).toBe(
      "nidus_mobile_sso=v~s; Path=/api/auth/mobile/sso; Max-Age=600; Domain=nidus.sh; HttpOnly; SameSite=Lax; Secure",
    );
  });

  test("host-only on localhost", async () => {
    const { mobileSsoCookieDomain, mobileSsoSetCookie } = await import("./lib/mobileAuthPlugin");
    expect(mobileSsoCookieDomain({})).toBeUndefined();
    expect(mobileSsoCookieDomain({ advanced: { crossSubDomainCookies: { enabled: false, domain: "nidus.sh" } } })).toBeUndefined();
    expect(mobileSsoSetCookie("v~s", { secure: false })).toBe("nidus_mobile_sso=v~s; Path=/api/auth/mobile/sso; Max-Age=600; HttpOnly; SameSite=Lax");
  });
});
