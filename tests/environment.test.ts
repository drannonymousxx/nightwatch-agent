import assert from "node:assert/strict";
import test from "node:test";
import { environment } from "../src/environment.js";

test("subprocess environment excludes private variables", () => {
  process.env.NIGHTWATCH_TEST_SECRET = "private";
  try {
    assert.equal(environment().NIGHTWATCH_TEST_SECRET, undefined);
    for (const key of Object.keys(environment())) {
      assert.doesNotMatch(key, /token|secret|password|github|sonar|api_key/i);
    }
  } finally {
    delete process.env.NIGHTWATCH_TEST_SECRET;
  }
});
