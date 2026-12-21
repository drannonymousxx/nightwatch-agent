import assert from "node:assert/strict";
import test from "node:test";
import { pollGate } from "../src/sonar.js";

const sha = "a".repeat(40);
const analysis = { analyses: [{ revision: sha, key: "key-1", date: "2026-01-01" }] };
const gate = (status: string, conditions: unknown[] = []) => ({ projectStatus: { status, conditions } });

function mock(...responses: unknown[]) {
  let calls = 0;
  const transport: typeof fetch = async () => {
    const body = responses[Math.min(calls++, responses.length - 1)];
    if (body instanceof Error) throw body;
    return Response.json(body);
  };
  return { transport, sleep: async () => {}, calls: () => calls };
}

test("missing SHA makes no requests", async () => {
  const api = mock(analysis);
  assert.equal((await pollGate("", api)).ok, false);
  assert.equal(api.calls(), 0);
});

test("missing analysis exhausts bounded polls", async () => {
  const api = mock({ analyses: [] });
  assert.equal((await pollGate(sha, api)).ok, false);
  assert.equal(api.calls(), 24);
});

test("stale revision never reaches gate", async () => {
  const api = mock({ analyses: [{ revision: "b".repeat(40), key: "old" }] });
  assert.equal((await pollGate(sha, api)).analysisId, "");
  assert.equal(api.calls(), 24);
});

test("NONE cannot pass", async () => {
  const api = mock(...Array.from({ length: 24 }, () => [analysis, gate("NONE")]).flat());
  const result = await pollGate(sha, api);
  assert.equal(result.status, "NONE");
  assert.equal(result.ok, false);
});

test("failed gate exposes only safe feedback", async () => {
  const condition = { status: "ERROR", metricKey: "coverage", actualValue: "70", errorThreshold: "80" };
  const result = await pollGate(sha, mock(analysis, gate("ERROR", [condition, { ...condition, actualValue: "secret" }])));
  assert.equal(result.ok, false);
  assert.equal(result.detail, "coverage: 70 (threshold 80)");
});

test("malformed responses fail closed", async () => {
  const result = await pollGate(sha, mock(analysis, { projectStatus: { status: "secret" } }));
  assert.equal(result.ok, false);
  assert.doesNotMatch(JSON.stringify(result), /secret/);
});

test("eventual success after transient failure, absence and NONE", async () => {
  const api = mock(new Error("secret"), { analyses: [] }, analysis, gate("NONE"), analysis, gate("OK"));
  const result = await pollGate(sha, api);
  assert.equal(result.ok, true);
  assert.equal(result.revision, sha);
  assert.equal(result.analysisId, "key-1");
  assert.equal(api.calls(), 6);
});
