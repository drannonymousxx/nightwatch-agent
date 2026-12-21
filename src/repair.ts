import { normalize, runPipeline, type Operations } from "./pipeline.js";
import { openJournal } from "./journal.js";
import { gitInfo, siblingWorktree } from "./git.js";
import { verifyReview } from "./review.js";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { operations } from "./worker.js";

const emit = (event: object) => console.log(JSON.stringify({at: new Date().toISOString(), ...event}));
const clean = (text: string) => text.replace(/[^\x20-\x7e]/g, " ").slice(0, 300);

async function main() {
  const dir = siblingWorktree(process.argv[2] ?? "");
  if (!dir || process.argv.length !== 3) throw new Error("Expected one worktree");
  const revision = gitInfo(dir, "revision");
  const job = process.env.NIGHTWATCH_JOB;
  if (!job || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(job)) throw new Error("Invalid job ID");
  const journal = openJournal(resolve("runs", job), JSON.stringify([resolve(dir), revision]));

  const ops = operations(dir, async () => {
    const text = await readFile(resolve(dir, "sample/backoff.json"), "utf8");
    if (gitInfo(dir, "revision") !== revision || normalize(text) !== text) throw new Error("Candidate drift");
    return verifyReview(revision, text);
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
          if (/^(triage|diagnosis|summary|detail|reason|category|revision)$/.test(key) &&
            typeof value === "string") event[key] = clean(value);
        }
      }
      emit(event);
      return result;
    } catch {
      emit({ stage, status: "failed" });
      throw new Error("Stage failed");
    }
  };
  ops.step = step;
  const outcome = await runPipeline(ops).finally(journal.close);
  emit({ status: outcome.status, stage: outcome.stage,
    attempts: outcome.attempts, summary: outcome.summary });
  process.exitCode = outcome.status === "failed" ? 1 : 0;
}

main().catch(() => {
  emit({ status: "failed", reason: "Repair could not complete" });
  process.exitCode = 1;
});
