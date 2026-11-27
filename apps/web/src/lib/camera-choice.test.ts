import assert from "node:assert/strict";
import test from "node:test";
import { isPhoneCamera, preferredCamera } from "./camera-choice.ts";

const builtIn = { deviceId: "a", label: "FaceTime HD Camera" };
const iphone = { deviceId: "b", label: "Jonathen’s iPhone Camera" };
const desk = { deviceId: "c", label: "Desk View Camera" };

test("an iPhone camera is preferred over the built-in one", () => {
  assert.equal(preferredCamera([builtIn, iphone, desk], null), "b");
});

test("a camera picked before wins while it is still there", () => {
  assert.equal(preferredCamera([builtIn, iphone], "a"), "a");
  assert.equal(preferredCamera([builtIn, iphone], "gone"), "b");
});

test("no phone and nothing saved leaves the browser's default", () => {
  assert.equal(preferredCamera([builtIn, desk], null), null);
});

test("phone cameras are recognized by name", () => {
  assert.ok(isPhoneCamera("iPhone 17 Pro Camera"));
  assert.ok(isPhoneCamera("Phone Link Camera"));
  assert.ok(!isPhoneCamera("Logitech BRIO"));
});
