import assert from "node:assert/strict";
import { fork, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openJournal } from "../dist/src/journal.js";

import { gitInfo, siblingWorktree } from "../dist/src/git.js";

const [input, id, mode] = process.argv.slice(2);
const dir = siblingWorktree(input);
assert(dir && /^[a-z0-9-]{1,60}$/.test(id ?? ""), "Pass a fresh worktree and a unique run ID");
const folder = resolve("runs", id);

const revision = gitInfo(dir, "revision");
const identity = JSON.stringify([resolve(dir), revision]);

async function child() {
  const { operations } = await import("../dist/src/worker.js");
  const { runPipeline } = await import("../dist/src/pipeline.js");
  const journal = openJournal(folder, identity);
  const ops = operations(dir, async () => {
    if (mode === "interrupt") {
      process.send({ at: new Date().toISOString(), barrier: "before-cloud" });
      await new Promise(() => setInterval(() => {}, 10000));
    }
    throw new Error("No cloud verification in recovery test");
  });
  ops.step = journal.step;
  const outcome = await runPipeline(ops).finally(journal.close);
  if (mode !== "resume") throw new Error("Interrupted trial failed before barrier at " + outcome.stage);
  assert.equal(outcome.stage, "sonar-1");
  assert.equal(outcome.status, "failed");
  process.send(outcome);
}

async function trial(phase) {
  const proc = fork(fileURLToPath(import.meta.url), [input, id, phase], { windowsHide: true });
  const timer = setTimeout(() => proc.kill("SIGKILL"), 360000);
  let message;
  proc.once("message", (value) => {
    message = value;
    if (phase === "interrupt" && value.barrier === "before-cloud") proc.kill("SIGKILL");
  });
  const [code, signal] = await once(proc, "exit");
  clearTimeout(timer);
  assert(message, "Child did not reach the expected stage");
  if (phase === "interrupt") assert.equal(signal, "SIGKILL");
  else assert.equal(code, 0);
  return { phase, pid: proc.pid, exited: new Date().toISOString(), code, signal, message };
}

async function parent() {
  const config = () => JSON.parse(readFileSync(resolve(dir, "sample/backoff.json"), "utf8"));
  assert.deepEqual(config(), { baseMs: 1000, capMs: 500, attempts: 4 });
  mkdirSync(folder);
  const stopped = await trial("interrupt");
  console.log(stopped);
  const restarted = await trial("resume");
  const journal = openJournal(folder, identity);
  const events = journal.events();
  journal.close();
  for (const stage of ["scout", "investigate", "repair-1", "apply-1", "test-1"]) {
    const rows = events.filter(e => e.stage === stage);
    assert.deepEqual(rows.map(e => e.status), ["started", "completed", "restored"]);
    assert.equal(rows[0].pid, stopped.pid);
    assert.equal(rows[2].pid, restarted.pid);
  }
  assert.deepEqual(events.filter(e => e.stage === "sonar-1").map(e => e.status), ["started", "started", "failed"]);
  assert.deepEqual(config(), { baseMs: 1000, capMs: 8000, attempts: 4 });
  assert.equal(gitInfo(dir, "revision"), revision);
  const test = execFileSync(process.execPath, ["sample/check.mjs"], { cwd: dir, encoding: "utf8" }).trim();
  const evidence = { revision, stopped, restarted, events, test, repeatedCompletedStages: 0, cloudAnalysis: "not attempted" };
  writeFileSync(resolve(folder, "recovery.json"), JSON.stringify(evidence, null, 2)+"\n", {flag:"wx"});
  console.log(evidence);
}

if (mode) await child();
else await parent();
