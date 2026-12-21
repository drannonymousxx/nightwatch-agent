import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { verifyReview } from "../src/review.js";

const base = "a".repeat(40);
const sha = "b".repeat(40);
const candidate = '{"delay":100}\n';
const blob = createHash("sha1").update(`blob ${Buffer.byteLength(candidate)}\0${candidate}`).digest("hex");
const branch = "nightwatch/policy-review";
const path = "sample/backoff.json";
const github = "https://api.github.com/repos/drannonymousxx/nightwatch-agent";
const sonar = "https://sonarcloud.io/api";
const project = "drannonymousxx_nightwatch-agent";

function mock(gate = "OK", revision = sha, mode = "100644"): typeof fetch {
  const head = { ref: branch, sha, repo: { full_name: "drannonymousxx/nightwatch-agent" } };
  const file = { filename: path, status: "modified", sha: blob };
  const entry = { path, type: "blob", mode: "100644", sha: blob };
  const status = { qualityGateStatus: gate };
  const review = { key: "1", branch, base: "main", commit: { sha: revision }, status };
  const responses = new Map<string, unknown>([
    [`${github}/pulls/1`, { state: "open", draft: true, base: { ref: "main" }, head }],
    [`${github}/compare/${base}...${sha}`, { merge_base_commit: { sha: base }, ahead_by: 1, files: [file] }],
    [`${github}/git/trees/${base}?recursive=1`, { truncated: false, tree: [{ ...entry, sha: base }] }],
    [`${github}/git/trees/${sha}?recursive=1`, { truncated: false, tree: [{ ...entry, mode }] }],
    [`${sonar}/project_pull_requests/list?project=${project}`, { pullRequests: [review] }],
    [`${sonar}/issues/search?componentKeys=${project}&pullRequest=1&resolved=false`,
      { issues: [{ rule: "typescript:S1234" }, { rule: "unsafe\nfeedback" }] }],
  ]);
  return async (url, init) => {
    assert.equal(init?.method, "GET");
    assert.equal(init?.redirect, "error");
    assert.ok(init?.signal);
    assert.ok(responses.has(String(url)));
    return Response.json(responses.get(String(url)));
  };
}

test("verifies exact candidate bytes and analyzed revision", async () => {
  const result = await verifyReview(base, candidate, mock());
  assert.equal(result.ok, true);
  assert.equal(result.revision, sha);
});

test("rejects different bytes and symlinks", async () => {
  assert.equal((await verifyReview(base, candidate.trim(), mock())).ok, false);
  assert.equal((await verifyReview(base, candidate, mock("OK", sha, "120000"))).ok, false);
});

test("rejects stale analysis and pending gates", async () => {
  for (const transport of [mock("OK", base), mock("PENDING"), mock("")]) {
    const result = await verifyReview(base, candidate, transport);
    assert.equal(result.ok, false);
    assert.match(result.detail, /pending/i);
  }
});

test("reports only safe rule IDs on gate failure", async () => {
  const result = await verifyReview(base, candidate, mock("ERROR"));
  assert.equal(result.ok, false);
  assert.match(result.detail, /typescript:S1234/);
  assert.doesNotMatch(result.detail, /unsafe/);
});

test("rejects invalid revisions and hides transport errors", async () => {
  let calls = 0;
  const transport: typeof fetch = async () => {
    calls++;
    throw new Error("private network detail");
  };
  assert.equal((await verifyReview("../main", candidate, transport)).ok, false);
  assert.equal(calls, 0);
  const result = await verifyReview(base, candidate, transport);
  assert.equal(result.ok, false);
  assert.doesNotMatch(result.detail, /private/);
});
