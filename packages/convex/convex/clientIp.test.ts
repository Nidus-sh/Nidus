import { workerProxyToken } from "@itam/shared";
import { afterEach, describe, expect, test } from "vitest";
import { clientIpFromRequest, requestFromWorker } from "./lib/clientIp";
import { ACCOUNT_KEY_CAP_WITH_IP_MS, lockedUntil } from "./lib/attemptWindow";

const SECRET = "test-files-secret-0123456789abcdef0123456789";

afterEach(() => {
  delete process.env.ITAM_FILES_SECRET;
});

function request(headers: Record<string, string>) {
  return new Request("https://example.convex.site/api/auth/sign-in", { method: "POST", headers });
}

describe("client IP from the web Worker", () => {
  test("ignores spoofable forwarding headers on a direct call", async () => {
    process.env.ITAM_FILES_SECRET = SECRET;
    const direct = request({
      "cf-connecting-ip": "203.0.113.9",
      "x-real-ip": "203.0.113.9",
      "x-forwarded-for": "203.0.113.9",
      "x-itam-client-ip": "203.0.113.9",
    });
    expect(await requestFromWorker(direct)).toBe(false);
    expect(await clientIpFromRequest(direct)).toBeNull();
    const forged = request({ "x-itam-worker": "not-the-proof", "x-itam-client-ip": "203.0.113.9" });
    expect(await clientIpFromRequest(forged)).toBeNull();
  });

  test("trusts the Worker's header only with the Worker's proof", async () => {
    process.env.ITAM_FILES_SECRET = SECRET;
    const proof = await workerProxyToken(SECRET);
    const viaWorker = request({ "x-itam-worker": proof, "x-itam-client-ip": "198.51.100.7", "cf-connecting-ip": "10.0.0.1" });
    expect(await clientIpFromRequest(viaWorker)).toBe("198.51.100.7");
    // A proof made with another secret does not count.
    const otherProof = await workerProxyToken("another-secret-0123456789abcdef0123456789");
    expect(await clientIpFromRequest(request({ "x-itam-worker": otherProof, "x-itam-client-ip": "198.51.100.7" }))).toBeNull();
  });

  test("without a configured secret nothing is trusted", async () => {
    const proof = await workerProxyToken(SECRET);
    expect(await clientIpFromRequest(request({ "x-itam-worker": proof, "x-itam-client-ip": "198.51.100.7" }))).toBeNull();
  });

  test("the account-key cap is shorter than the full backoff", () => {
    const now = Date.now();
    const failures = Array.from({ length: 12 }, (_, index) => now - 1000 + index);
    const full = lockedUntil(failures, now)!;
    expect(full - now).toBeGreaterThan(ACCOUNT_KEY_CAP_WITH_IP_MS);
  });
});
