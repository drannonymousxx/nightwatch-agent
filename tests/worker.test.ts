import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { operations } from "../src/worker.js";

const sonar = async () => ({ ok: true, detail: "unused" });

test("rejects main checkout even on an unsafe branch", async () => {
  await assert.rejects(operations(process.cwd(), sonar).reproduce(), /Isolated worktree/);
});

test("rejects malformed and non-worktree paths", async () => {
  for (const path of ["sample", "sample/check.mjs", "missing-worktree", "\0"]) {
    await assert.rejects(operations(join(process.cwd(), path), sonar).reproduce());
  }
});
