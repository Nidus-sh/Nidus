import { describe, expect, test } from "vitest";
import { sidebarTokenFor, tokenMatches } from "./lib/freshdeskAuth";

describe("Freshdesk sidebar token", () => {
  test("is not the webhook secret, is stable, and changes with it", async () => {
    const secret = "webhook-secret-0123456789abcdef";
    const token = await sidebarTokenFor(secret);
    expect(token.startsWith("fds_")).toBe(true);
    expect(token).not.toContain(secret);
    expect(await sidebarTokenFor(secret)).toBe(token);
    expect(await sidebarTokenFor(`${secret}-rotated`)).not.toBe(token);
    // The webhook secret does not pass as the sidebar token, and vice versa.
    expect(await tokenMatches(secret, token)).toBe(false);
    expect(await tokenMatches(token, secret)).toBe(false);
  });
});
