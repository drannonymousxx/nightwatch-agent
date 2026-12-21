import { pollGate } from "./sonar.js";

const result = await pollGate(process.env.GITHUB_SHA ?? "");
console.log(JSON.stringify(result));
process.exitCode = result.ok ? 0 : 1;
