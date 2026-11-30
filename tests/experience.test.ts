import test from "node:test";
import assert from "node:assert/strict";
import { calculateExperienceYears } from "../src/lib/utils/experience";

test("employment date ranges do not double-count overlaps", () => {
  const now = new Date("2024-01-01T00:00:00Z");
  const result = calculateExperienceYears([
    { startDate: "2020-01-01", endDate: "2021-01-01" },
    { startDate: "2020-07-01", endDate: "2022-01-01" },
  ], now);
  assert.equal(result, 2);
});

test("ongoing employment uses the supplied current date", () => {
  const now = new Date("2022-01-01T00:00:00Z");
  const result = calculateExperienceYears([{ startDate: "2020-01-01" }], now);
  assert.equal(result, 2);
});

test("invalid and reversed employment periods are ignored", () => {
  const result = calculateExperienceYears([{ startDate: "not-a-date" }, { startDate: "2023-01-01", endDate: "2022-01-01" }]);
  assert.equal(result, 0);
});
