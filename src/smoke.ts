import { runCrew, type CiTask } from "./crew.js";

const sampleFailure: CiTask = {
  id: "CI-003",
  stage: "TypeScript build",
  command: "npm run build",
  exitCode: 2,
  diagnostic:
    "src/config.ts(18,7): error TS2322: Type 'string | undefined' is not assignable to type 'string'.",
};

async function main(): Promise<void> {
  const result = await runCrew(sampleFailure);

  console.log(`NightWatch — ${result.taskId}`);
  console.log("\nScout output:");
  console.log(result.triage);
  console.log("\nActual Omega handoff to Investigator:");
  console.log(result.handoff);
  console.log("\nInvestigator output:");
  console.log(result.diagnosis);
}

void main().catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message : "Unknown workflow failure";

  console.error(`NightWatch smoke failed: ${message}`);
  process.exitCode = 1;
});
