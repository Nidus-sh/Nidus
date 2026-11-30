import { beforeEach } from "vitest";

/** Deploy-time code that unlocks creating the first platform operator (see platform.bootstrap). */
export const TEST_BOOTSTRAP_CODE = "test-bootstrap-code-0123456789";

/** base64url of 32 bytes, test only. */
const TEST_SECRETS_KEY = "AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA";

beforeEach(() => {
  process.env.ITAM_PLATFORM_BOOTSTRAP_CODE = TEST_BOOTSTRAP_CODE;
  // Many tests use ctx.storage.store() as an upload fixture.
  process.env.ITAM_ALLOW_LEGACY_UPLOADS = "true";
  // Secrets are sealed as on prod; secretBox.test.ts clears it to test the no-key rules.
  process.env.ITAM_SECRETS_KEY = TEST_SECRETS_KEY;
});
