import { afterEach, describe, expect, test } from "vitest";
import {
  EXTRA_TRUSTED_ORIGINS_ENV,
  extraTrustedOriginsFromEnv,
  parseExtraTrustedOrigins,
} from "./lib/extraTrustedOrigins";

describe("ITAM_EXTRA_TRUSTED_ORIGINS", () => {
  const previous = process.env[EXTRA_TRUSTED_ORIGINS_ENV];
  afterEach(() => {
    if (previous === undefined) {
      delete process.env[EXTRA_TRUSTED_ORIGINS_ENV];
    } else {
      process.env[EXTRA_TRUSTED_ORIGINS_ENV] = previous;
    }
  });

  test("accepts an exact exp:// host", () => {
    expect(parseExtraTrustedOrigins("exp://arko-aq-joncolon-8081.exp.direct")).toEqual([
      "exp://arko-aq-joncolon-8081.exp.direct",
    ]);
  });

  test("trims entries, drops trailing slashes and duplicates", () => {
    expect(
      parseExtraTrustedOrigins(
        "  exp://a-8081.exp.direct/ , exp://192.168.1.5:8081,exp://a-8081.exp.direct",
      ),
    ).toEqual(["exp://a-8081.exp.direct", "exp://192.168.1.5:8081"]);
  });

  test("rejects wildcards", () => {
    expect(parseExtraTrustedOrigins("exp://*,exp://**,exp://*.exp.direct,exp://a*b")).toEqual([]);
  });

  test("rejects http, https and other schemes", () => {
    expect(
      parseExtraTrustedOrigins(
        "https://evil.example.com,http://evil.example.com,itam://x,javascript:alert(1),evil.example.com",
      ),
    ).toEqual([]);
  });

  test("rejects empty and whitespace entries", () => {
    expect(parseExtraTrustedOrigins(undefined)).toEqual([]);
    expect(parseExtraTrustedOrigins("")).toEqual([]);
    expect(parseExtraTrustedOrigins("   ")).toEqual([]);
    expect(parseExtraTrustedOrigins(",, ,")).toEqual([]);
    expect(parseExtraTrustedOrigins("exp://")).toEqual([]);
    expect(parseExtraTrustedOrigins("exp://   ")).toEqual([]);
    expect(parseExtraTrustedOrigins("exp:///path")).toEqual([]);
    expect(parseExtraTrustedOrigins("exp://a b.exp.direct")).toEqual([]);
  });

  test("keeps valid entries next to invalid ones", () => {
    expect(parseExtraTrustedOrigins("https://x.com, exp://ok-8081.exp.direct ,exp://*")).toEqual([
      "exp://ok-8081.exp.direct",
    ]);
  });

  test("reads the env var", () => {
    delete process.env[EXTRA_TRUSTED_ORIGINS_ENV];
    expect(extraTrustedOriginsFromEnv()).toEqual([]);
    process.env[EXTRA_TRUSTED_ORIGINS_ENV] = "exp://ok-8081.exp.direct,https://nope.com";
    expect(extraTrustedOriginsFromEnv()).toEqual(["exp://ok-8081.exp.direct"]);
  });
});
