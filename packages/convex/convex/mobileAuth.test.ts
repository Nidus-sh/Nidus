import { describe, expect, it } from "vitest";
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
