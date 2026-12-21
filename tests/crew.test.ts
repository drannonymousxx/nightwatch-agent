import assert from "node:assert/strict";
import { test } from "node:test";
import {
  parseTirionResult,
  runCrew,
  type CiTask,
  type Reasoner,
  type ReasoningRequest,
} from "../src/crew.js";

const task: CiTask = {
  id: "CI-003",
  stage: "TypeScript build",
  command: "npm run build",
  exitCode: 2,
  diagnostic:
    "src/config.ts(18,7): error TS2322: Type 'string | undefined' is not assignable to type 'string'.",
};

const triage =
  "CI-003: TypeScript build failed with TS2322. A possibly undefined value was assigned to a required string.";

const diagnosis =
  "CI-003: The likely cause is an unchecked optional configuration value. Verify its type and validation before assignment.";

test("real Omega team hands Scout output to Investigator", async () => {
  const requests: ReasoningRequest[] = [];

  const reasoner: Reasoner = async (request) => {
    requests.push(request);
    return request.role === "scout" ? triage : diagnosis;
  };

  const result = await runCrew(task, reasoner);

  assert.equal(requests.length, 2);

  const scout = requests[0];
  const investigator = requests[1];

  assert.ok(scout);
  assert.ok(investigator);

  assert.equal(scout.role, "scout");
  assert.equal(investigator.role, "investigator");
  assert.match(scout.instructions, /Scout/u);
  assert.match(investigator.instructions, /Investigator/u);
  assert.notEqual(scout.instructions, investigator.instructions);

  assert.ok(scout.message.includes(task.id));
  assert.ok(scout.message.includes("TS2322"));
  assert.ok(scout.message.includes(task.command));
  assert.ok(investigator.message.includes(triage));

  assert.equal(result.taskId, task.id);
  assert.equal(result.triage, triage);
  assert.equal(result.handoff, investigator.message);
  assert.equal(result.diagnosis, diagnosis);

  assert.deepEqual(result.exchanges, [
    {
      role: "scout",
      input: scout.message,
      output: triage,
    },
    {
      role: "investigator",
      input: investigator.message,
      output: diagnosis,
    },
  ]);
});

test("separate workflow runs do not share exchanges", async () => {
  const reasoner: Reasoner = async ({ role }) =>
    role === "scout" ? triage : diagnosis;

  const [first, second] = await Promise.all([
    runCrew(task, reasoner),
    runCrew(task, reasoner),
  ]);

  assert.equal(first.exchanges.length, 2);
  assert.equal(second.exchanges.length, 2);
  assert.notEqual(first.exchanges, second.exchanges);
  assert.deepEqual(first.exchanges, second.exchanges);
});

test("Scout failure prevents Investigator from running", async () => {
  const roles: string[] = [];

  await assert.rejects(
    runCrew(task, async ({ role }) => {
      roles.push(role);
      throw new Error("Private provider failure details");
    }),
  );

  assert.deepEqual(roles, ["scout"]);
});

test("Investigator failure rejects the workflow", async () => {
  const roles: string[] = [];

  await assert.rejects(
    runCrew(task, async ({ role }) => {
      roles.push(role);

      if (role === "scout") {
        return triage;
      }

      throw new Error("Investigator unavailable");
    }),
  );

  assert.deepEqual(roles, ["scout", "investigator"]);
});

test("empty model responses are rejected", async () => {
  await assert.rejects(runCrew(task, async () => "   "));
});

test("oversized model responses are rejected", async () => {
  await assert.rejects(runCrew(task, async () => "x".repeat(3_001)));
});

test("invalid task inputs are rejected before reasoning", async () => {
  let calls = 0;

  const reasoner: Reasoner = async () => {
    calls += 1;
    return triage;
  };

  const invalidTasks: CiTask[] = [
    { ...task, id: "" },
    { ...task, id: "../invalid" },
    { ...task, id: "x".repeat(65) },
    { ...task, stage: " " },
    { ...task, command: "x".repeat(257) },
    { ...task, exitCode: 0 },
    { ...task, exitCode: -1 },
    { ...task, exitCode: 1.5 },
    { ...task, exitCode: 256 },
    { ...task, diagnostic: "" },
    { ...task, diagnostic: "x".repeat(2_001) },
    { ...task, diagnostic: "invalid\u0000diagnostic" },
  ];

  for (const invalidTask of invalidTasks) {
    await assert.rejects(runCrew(invalidTask, reasoner), /Invalid/u);
  }

  assert.equal(calls, 0);
});

test("unexpected task properties are not forwarded to the model", async () => {
  const extendedTask = {
    ...task,
    unrelated: "DO_NOT_FORWARD_THIS_VALUE",
  };

  const result = await runCrew(extendedTask, async ({ role, message }) => {
    assert.ok(!message.includes(extendedTask.unrelated));
    return role === "scout" ? triage : diagnosis;
  });

  assert.equal(result.diagnosis, diagnosis);
});

test("Tirion completed JSON returns final text", () => {
  const stdout = JSON.stringify({
    outcome: { status: "completed" },
    final_text: "  CI-003: Build failure confirmed.  ",
    tool_calls: [],
    usage: { tool_calls: 0 },
  });

  assert.equal(
    parseTirionResult(stdout),
    "CI-003: Build failure confirmed.",
  );
});

test("Tirion accepts final text inside a completed outcome", () => {
  const stdout = JSON.stringify({
    outcome: {
      status: "completed",
      final_text: triage,
      tool_calls: 0,
    },
  });

  assert.equal(parseTirionResult(stdout), triage);
});

test("Tirion rejects malformed and incomplete results", () => {
  const invalidResults = [
    "",
    "not JSON",
    "null",
    "[]",
    "{}",
    JSON.stringify({ final_text: triage }),
    JSON.stringify({
      outcome: { status: "failed" },
      final_text: triage,
    }),
    JSON.stringify({
      outcome: { status: "cancelled" },
      final_text: triage,
    }),
    JSON.stringify({
      outcome: { status: "completed" },
    }),
    JSON.stringify({
      outcome: { status: "completed" },
      final_text: "   ",
    }),
    JSON.stringify({
      outcome: { status: "completed" },
      final_text: 42,
    }),
    JSON.stringify({
      outcome: { status: "completed" },
      final_text: "x".repeat(3_001),
    }),
    JSON.stringify({
      outcome: { status: "completed" },
      final_text: triage,
      error: "Unexpected failure",
    }),
  ];

  for (const stdout of invalidResults) {
    assert.throws(() => parseTirionResult(stdout));
  }
});

test("Tirion rejects reported tool activity", () => {
  const results = [
    { outcome: { status: "completed" }, tools: { calls: 1 } },
    {
      outcome: { status: "completed" },
      tool_calls: [{ name: "unexpected" }],
    },
    {
      outcome: { status: "completed", tool_calls: 1 },
    },
    {
      outcome: { status: "completed" },
      usage: { tool_calls: 1 },
    },
    {
      outcome: { status: "completed" },
      stats: { tool_call_count: 2 },
    },
    {
      outcome: { status: "completed" },
      metrics: { tools_used: ["unexpected"] },
    },
  ];

  for (const result of results) {
    assert.throws(
      () =>
        parseTirionResult(
          JSON.stringify({
            ...result,
            final_text: triage,
          }),
        ),
      /unexpected tool activity/u,
    );
  }
});

test("Tirion errors do not expose raw response contents", () => {
  const privateDetail = "DO_NOT_EXPOSE_PROVIDER_DETAILS";

  assert.throws(
    () =>
      parseTirionResult(
        JSON.stringify({
          outcome: { status: "failed" },
          error: privateDetail,
        }),
      ),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.ok(!error.message.includes(privateDetail));
      return true;
    },
  );
});
