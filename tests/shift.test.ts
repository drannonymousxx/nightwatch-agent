import assert from "node:assert/strict";
import test from "node:test";
import { runShift, type ShiftDeps, type ShiftEvent } from "../src/shift.js";

function simulated(mode: ShiftDeps["mode"] = "rehearsal") {
	let time = 0;
	let repairs = 0;
	const events: ShiftEvent[] = [];
	const advance = (ms: number) => {
		time += ms;
	};
	const deps: ShiftDeps = {
		mode,
		now: () => time,
		sleep: async (ms) => advance(ms),
		emit: (event) => events.push(event),
		repair: async () => {
			repairs++;
			return { status: "verified", summary: "Simulated", attempts: 1 };
		},
		inspect: async () => ({ head: "abcdef1", gate: "OK", open: 0, local: true, review: true }),
		assess: async () => "CLEAR",
	};
	return { deps, events, advance, repairs: () => repairs };
}

test("simulated rehearsal starts its two minutes after repair", async () => {
	const { deps, events, advance, repairs } = simulated();
	const repair = deps.repair;
	deps.repair = async () => {
		advance(30_000);
		return repair();
	};
	assert.equal(await runShift(deps), true);
	assert.equal(repairs(), 1);
	assert.deepEqual(events.filter((e) => e.type === "INSPECTION").map((e) => Date.parse(e.at)), [
		30_000, 90_000, 150_000,
	]);
	assert.equal(events.filter((e) => e.type === "ASSESSMENT").length, 2);
});

test("simulated official shift inspects through minute 370 and assesses hourly", async () => {
	const { deps, events, repairs } = simulated("official");
	assert.equal(await runShift(deps), true);
	assert.equal(repairs(), 1);
	assert.equal(events.filter((e) => e.type === "INSPECTION").length, 20);
	assert.deepEqual(events.filter((e) => e.type === "ASSESSMENT").map((e) => Date.parse(e.at) / 60_000),
		[0, 60, 120, 180, 240, 300, 360, 370]);
});

test("simulated CLEAR cannot override unhealthy observations or skipped repairs", async () => {
	for (const change of [{ gate: "FAIL" }, { open: 1 }, { head: "" }, { local: false }, { review: false }]) {
		const { deps } = simulated();
		const inspect = deps.inspect;
		deps.inspect = async () => ({ ...(await inspect()), ...change });
		assert.equal(await runShift(deps), false);
	}
	const { deps } = simulated();
	deps.repair = async () => ({ status: "skipped", summary: "Simulated", attempts: 0 });
	assert.equal(await runShift(deps), false);
});

test("simulated errors and invalid model text are not leaked", async () => {
	const { deps, events } = simulated();
	deps.repair = async () => { throw new Error("private"); };
	deps.assess = async () => "CLEAR private";
	assert.equal(await runShift(deps), false);
	assert.equal(JSON.stringify(events).includes("private"), false);
	assert.ok(events.some((e) => e.type === "REPAIR_FAILED"));
	assert.ok(events.some((e) => e.type === "ASSESSMENT_FAILED"));
});

test("simulated monitor failure prevents success", async () => {
	const { deps, events } = simulated();
	deps.inspect = async () => { throw new Error("offline"); };
	assert.equal(await runShift(deps), false);
	assert.equal(events.some((e) => e.type === "ASSESSMENT"), false);
});

test("simulated official scheduler rejects delays exceeding two minutes", async () => {
	const { deps, advance, events } = simulated("official");
	deps.sleep = async (ms) => advance(ms + 120_001);
	assert.equal(await runShift(deps), false);
	assert.ok(events.some((e) => e.type === "SCHEDULER_FAILED"));
});
