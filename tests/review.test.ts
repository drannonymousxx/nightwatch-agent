import assert from "node:assert/strict";
import test from "node:test";
import { verifyReview } from "../src/review.js";

const base = "a".repeat(40);
const sha = "b".repeat(40);
const candidate = '{"delay":100}\n';
const blob = "c".repeat(40);
const branch = "nightwatch/policy-review";
const path = "sample/backoff.json";
const github = "https://api.github.com/repos/drannonymousxx/nightwatch-agent";
const sonar = "https://sonarcloud.io/api";
const project = "drannonymousxx_nightwatch-agent";

function mock(
  gate = "OK",
  revision = sha,
  mode = "100644",
  overrides: Record<string, unknown> = {},
  treeBlob = blob,
  changedBlob = blob,
): typeof fetch {
  const head = { ref: branch, sha, repo: { full_name: "drannonymousxx/nightwatch-agent" } };
  const file = { filename: path, status: "modified", sha: changedBlob };
  const entry = { path, type: "blob", mode: "100644", sha: treeBlob };
  const contents = {
    path,
    type: "file",
    sha: blob,
    encoding: "base64",
    size: Buffer.byteLength(candidate, "utf8"),
    content: Buffer.from(candidate, "utf8").toString("base64") + "\n",
    ...overrides,
  };
  const status = { qualityGateStatus: gate };
  const review = { key: "1", branch, base: "main", commit: { sha: revision }, status };
  const responses = new Map<string, unknown>([
    [`${github}/pulls/1`, { state: "open", draft: true, base: { ref: "main" }, head }],
    [`${github}/compare/${base}...${sha}`, { merge_base_commit: { sha: base }, ahead_by: 1, files: [file] }],
    [`${github}/git/trees/${base}?recursive=1`, { truncated: false, tree: [{ ...entry, sha: base }] }],
    [`${github}/git/trees/${sha}?recursive=1`, { truncated: false, tree: [{ ...entry, mode }] }],
    [`${github}/contents/${path}?ref=${sha}`, contents],
    [`${sonar}/project_pull_requests/list?project=${project}`, { pullRequests: [review] }],
    [`${sonar}/issues/search?componentKeys=${project}&pullRequest=1&resolved=false`,
      { issues: [{ rule: "typescript:S1234" }, { rule: "unsafe\nfeedback" }] }],
  ]);
  let signal: AbortSignal | undefined;
  return async (url, init) => {
    assert.equal(init?.method, "GET");
    assert.equal(init?.redirect, "error");
    assert.ok(init?.signal);
    signal ??= init.signal;
    assert.equal(init.signal, signal);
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

test("rejects mismatched fetched bytes with identical size and blob metadata", async () => {
  const different = '{"delay":101}\n';
  assert.equal(Buffer.byteLength(different), Buffer.byteLength(candidate));
  const content = Buffer.from(different, "utf8").toString("base64");
  const result = await verifyReview(base, candidate, mock("OK", sha, "100644", { content }));
  assert.equal(result.ok, false);
  assert.match(result.detail, /candidate content mismatch/i);
});

test("rejects inconsistent contents, tree and changed file blob IDs", async () => {
  const other = "d".repeat(40);
  for (const transport of [
    mock("OK", sha, "100644", { sha: other }),
    mock("OK", sha, "100644", {}, other),
    mock("OK", sha, "100644", {}, blob, other),
    mock("OK", sha, "100644", { sha: "invalid" }, "invalid", "invalid"),
  ]) {
    assert.equal((await verifyReview(base, candidate, transport)).ok, false);
  }
});

test("rejects invalid content encoding, metadata and size bounds", async () => {
  const encoded = Buffer.from(candidate, "utf8").toString("base64");
  for (const overrides of [
    { encoding: "utf8" },
    { encoding: "none" },
    { content: null },
    { content: encoded.slice(0, -1) + "!" },
    { content: encoded.slice(0, -4) },
    { content: encoded + "AAAA" },
    { size: -1 },
    { size: 1.5 },
    { size: "14" },
    { size: Buffer.byteLength(candidate) + 1 },
    { size: 1024 * 1024 + 1 },
    { type: "symlink" },
    { path: "sample/other.json" },
  ]) {
    const result = await verifyReview(base, candidate, mock("OK", sha, "100644", overrides));
    assert.equal(result.ok, false);
    assert.match(result.detail, /candidate content mismatch/i);
  }
});

test("rejects oversized content even when candidate bytes match", async () => {
  const oversized = "x".repeat(1024 * 1024 + 1);
  const overrides = {
    size: Buffer.byteLength(oversized),
    content: Buffer.from(oversized, "utf8").toString("base64"),
  };
  const result = await verifyReview(base, oversized, mock("OK", sha, "100644", overrides));
  assert.equal(result.ok, false);
  assert.match(result.detail, /candidate content mismatch/i);
});

test("accepts line-wrapped base64 and exact UTF-8 bytes", async () => {
  const unicode = JSON.stringify({ label: "café".repeat(20) }) + "\n";
  const encoded = Buffer.from(unicode, "utf8").toString("base64");
  const overrides = {
    size: Buffer.byteLength(unicode, "utf8"),
    content: encoded.replace(/.{60}/g, "$&\n"),
  };
  const result = await verifyReview(base, unicode, mock("OK", sha, "100644", overrides));
  assert.equal(result.ok, true);
  assert.equal(result.revision, sha);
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
