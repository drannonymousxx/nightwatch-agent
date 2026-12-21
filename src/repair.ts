import { normalize, runPipeline, type Operations } from "./pipeline.js";
import { openJournal } from "./journal.js";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { operations } from "./worker.js";

const emit = (event: object) => console.log(JSON.stringify({at: new Date().toISOString(), ...event}));
const clean = (text: string) => text.replace(/[^\x20-\x7e]/g, " ").slice(0, 300);

async function main() {
  const dir = process.argv[2];
  if (!dir || process.argv.length !== 3) throw new Error("Expected one worktree");
  const revision = execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const job = process.env.NIGHTWATCH_JOB;
  if (!job || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(job)) throw new Error("Invalid job ID");
  const journal = openJournal(resolve("runs", job), JSON.stringify([resolve(dir), revision]));
  let blocked = false;
  const ops = operations(dir, async () => {
    blocked = true;
    throw new Error("Sonar not configured");
  });
  const step: NonNullable<Operations["step"]> = async (stage, action) => {
    try {
      const result = await journal.step(stage, action);
      const event: Record<string, unknown> = { stage, status: journal.events().at(-1)?.status };
      if (typeof result === "string") {
        if (/repair|candidate|validat/i.test(stage)) {
          const candidate = normalize(result);
          if (candidate !== null) event.candidate = candidate;
        } else if (/triage|scout|diagnos|investigat/i.test(stage)) {
          event.detail = clean(result);
        }
      } else if (result && typeof result === "object") {
        for (const [key, value] of Object.entries(result)) {
          if (key === "ok" && typeof value === "boolean") event.ok = value;
          if (/^(triage|diagnosis|summary|detail|reason|category)$/.test(key) &&
            typeof value === "string") event[key] = clean(value);
        }
      }
      emit(event);
      return result;
    } catch {
      emit({ stage, status: blocked ? "blocked" : "failed" });
      throw new Error(blocked ? "Sonar not configured" : "Stage failed");
    }
  };
  ops.step = step;
  const outcome = await runPipeline(ops).finally(journal.close);
  emit({ status: blocked ? "blocked" : outcome.status, stage: outcome.stage,
    attempts: outcome.attempts, ...(blocked ? { reason: "Sonar not configured" } : {}) });
  process.exitCode = 1;
}

main().catch(() => {
  emit({ status: "failed", reason: "Repair could not complete" });
  process.exitCode = 1;
});
