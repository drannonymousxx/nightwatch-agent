import { normalize, runPipeline, type Operations } from "./pipeline.js";
import { operations } from "./worker.js";

const emit = (event: object) => console.log(JSON.stringify({at: new Date().toISOString(), ...event}));
const clean = (text: string) => text.replace(/[^\x20-\x7e]/g, " ").slice(0, 300);

async function main() {
  const dir = process.argv[2];
  if (!dir || process.argv.length !== 3) throw new Error("Expected one worktree");
  let blocked = false;
  const ops = operations(dir, async () => {
    blocked = true;
    throw new Error("Sonar not configured");
  });
  const step: NonNullable<Operations["step"]> = async (stage, action) => {
    try {
      const result = await action();
      const event: Record<string, unknown> = { stage, status: "completed" };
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
  const outcome = await runPipeline(ops);
  emit({ status: blocked ? "blocked" : outcome.status, stage: outcome.stage,
    attempts: outcome.attempts, ...(blocked ? { reason: "Sonar not configured" } : {}) });
  process.exitCode = 1;
}

main().catch(() => {
  emit({ status: "failed", reason: "Repair could not complete" });
  process.exitCode = 1;
});
