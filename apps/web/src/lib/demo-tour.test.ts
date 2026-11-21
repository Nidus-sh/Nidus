import assert from "node:assert/strict";
import test from "node:test";
import { DEMO_TOUR_STEPS, demoTourIndex, demoTourSteps, parseDemoTourState } from "./demo-tour.ts";

test("demo tour keeps every step when every page is visible", () => {
  const steps = demoTourSteps(DEMO_TOUR_STEPS.map((step) => step.path));
  assert.equal(steps.length, DEMO_TOUR_STEPS.length);
});

test("demo tour drops pages the visitor can't open but keeps the welcome and the end", () => {
  const steps = demoTourSteps(["/assets"]);
  assert.deepEqual(
    steps.map((step) => step.id),
    ["welcome", "assets", "done"],
  );
});

test("demo tour step ids are unique", () => {
  const ids = DEMO_TOUR_STEPS.map((step) => step.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("demo tour state parses saved values and rejects junk", () => {
  assert.deepEqual(parseDemoTourState('{"status":"active","stepId":"people"}'), { status: "active", stepId: "people" });
  assert.deepEqual(parseDemoTourState('{"status":"closed"}'), { status: "closed" });
  assert.equal(parseDemoTourState(null), null);
  assert.equal(parseDemoTourState("not json"), null);
  assert.equal(parseDemoTourState('{"status":"active"}'), null);
  assert.equal(parseDemoTourState("[]"), null);
});

test("demo tour index falls back to the start for a step that is gone", () => {
  const steps = demoTourSteps(["/assets"]);
  assert.equal(demoTourIndex(steps, "assets"), 1);
  assert.equal(demoTourIndex(steps, "licenses"), 0);
});
