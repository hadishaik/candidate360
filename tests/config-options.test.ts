import test from "node:test";
import assert from "node:assert/strict";
import { APP_CONFIG_CATEGORIES, DEFAULT_APP_OPTIONS, isAppConfigCategory, optionKey } from "../src/lib/config/options";

test("application configuration categories are valid and seeded", () => {
  for (const category of APP_CONFIG_CATEGORIES) {
    assert.equal(isAppConfigCategory(category.value), true);
    assert.ok(DEFAULT_APP_OPTIONS[category.value].length > 0);
  }
});

test("option keys are stable, normalized and URL-safe", () => {
  assert.equal(optionKey("React Developer"), "react-developer");
  assert.equal(optionKey(" AML / KYC "), "aml-kyc");
  assert.equal(optionKey("React   Developer"), "react-developer");
});
