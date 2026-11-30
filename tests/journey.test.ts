import test from "node:test";
import assert from "node:assert/strict";
import { calculateJourneyCompletion, initialMilestones } from "../src/lib/utils/journey";

test("initial milestones produce a partial completion value", () => {
  const milestones = initialMilestones();
  assert.equal(calculateJourneyCompletion(milestones), 10);
});

test("waived and not-applicable milestones are excluded from the denominator", () => {
  const result = calculateJourneyCompletion([
    { key: "a", title: "Completed", weight: 50, status: "COMPLETED" },
    { key: "b", title: "Waived", weight: 50, status: "WAIVED" },
  ]);
  assert.equal(result, 100);
});

test("zero applicable weight returns zero", () => {
  assert.equal(calculateJourneyCompletion([{ key: "a", title: "Not applicable", weight: 10, status: "NOT_APPLICABLE" }]), 0);
});
