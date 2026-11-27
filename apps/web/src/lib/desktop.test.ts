import assert from "node:assert/strict";
import test from "node:test";
import { desktopPlatform, isNewerVersion } from "./desktop.ts";

test("versions compare part by part", () => {
  assert.ok(isNewerVersion("2.0.0", "1.25"));
  assert.ok(isNewerVersion("2.0.1", "2.0"));
  assert.ok(isNewerVersion("2.10.0", "2.9.9"));
  assert.ok(!isNewerVersion("2.0", "2.0.0"));
  assert.ok(!isNewerVersion("1.9", "2.0.0"));
  assert.ok(!isNewerVersion("2.0.0", null));
});

test("the desktop OS maps to its download platform", () => {
  assert.equal(desktopPlatform("darwin"), "mac");
  assert.equal(desktopPlatform("win32"), "windows");
  assert.equal(desktopPlatform("linux"), "linux");
  assert.equal(desktopPlatform("freebsd"), null);
});
