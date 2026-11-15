import { beforeEach } from "vitest";

/** Deploy-time code that unlocks creating the first platform operator (see platform.bootstrap). */
export const TEST_BOOTSTRAP_CODE = "test-bootstrap-code-0123456789";

beforeEach(() => {
  process.env.ITAM_PLATFORM_BOOTSTRAP_CODE = TEST_BOOTSTRAP_CODE;
  // Many tests use ctx.storage.store() as an upload fixture.
  process.env.ITAM_ALLOW_LEGACY_UPLOADS = "true";
});
