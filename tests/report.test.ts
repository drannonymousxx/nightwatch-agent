import assert from "node:assert/strict";
import test from "node:test";
import { morningReport, type Stage } from "../src/report.js";
import type { ShiftEvent } from "../src/shift.js";

const at = "2026-01-02T03:04:05.000Z";
const stage = (name: string, ok?: boolean, status = "completed"): Stage => ({
	time: at,
	pid: 1,
	stage: name,
	status,
	...(ok === undefined ? {} : { ok }),
});
const stages = [
	stage("pipeline", undefined, "started"),
	stage("scout", false),
	stage("investigate"),
	stage("repair-1"),
	stage("apply-1"),
	stage("test-1", true),
	{ ...stage("review", true), revision: "abcdef123456" },
	stage("sonar-1", true),
	stage("final", undefined, "verified"),
];
function events(
	status: "verified" | "failed" | "skipped" = "verified",
): ShiftEvent[] {
	return [
		{ at, type: "RUN_STARTED", mode: "official", durationMs: 60000 },
		{ at, type: "REPAIR_RESULT", status, summary: "private", attempts: 1 },
		{
			at,
			type: "INSPECTION",
			head: "1234567",
			gate: "OK",
			open: 0,
			local: true,
			review: true,
			healthy: true,
		},
		{ at, type: "ASSESSMENT", verdict: "CLEAR", healthy: true },
		{
			at,
			type: "RUN_COMPLETED",
			passed: status !== "failed",
			elapsedMs: 60000,
			inspections: 1,
			assessments: 1,
			failures: 0,
			maxGapMs: 0,
		},
	];
}

test("verified repair reports evidence and monitoring", () => {
	const text = morningReport(events(), stages);
	for (const value of [
		"READY",
		"Verified 1",
		"Discovered 1",
		"abcdef123456",
		"Sonar PASS",
		"CLEAR 1",
		"1m 0s",
		"UTC",
	])
		assert.ok(text.includes(value), value);
});

test("failed repair holds merge", () => {
	const text = morningReport(events("failed"), stages);
	assert.match(text, /Failed 1/);
	assert.match(text, /Verified 0/);
	assert.match(text, /Hold merge/);
});

test("skipped repair does not claim verification", () => {
	assert.match(morningReport(events("skipped"), []), /Verified 0.*Skipped 1/);
});

test("restored stages are visible", () => {
	assert.match(
		morningReport(events(), [
			stage("investigate", undefined, "restored"),
			...stages,
		]),
		/1 restored · investigate/,
	);
});

test("private data and injected fields stay out of Markdown", () => {
	const input = events();
	input.push({ at, type: "REPAIR_FAILED", reason: "private" });
	input.push({
		at: "private",
		type: "INSPECTION",
		head: "private",
		gate: "private",
		open: 1,
		local: false,
		review: false,
		healthy: false,
	});
	assert.doesNotMatch(
		morningReport(input, [
			stage("private"),
			{ ...stage("review"), revision: "private" },
		]),
		/private/,
	);
});

test("partial and mixed-attempt evidence cannot verify", () => {
	for (const missing of ["apply-1", "test-1", "sonar-1", "final"]) {
		const partial = stages.filter((s) => s.stage !== missing);
		assert.match(morningReport(events(), partial), /Verified 0/);
	}
	assert.match(
		morningReport(events(), [...stages, stage("sonar-2", true)]),
		/Verified 0.*Retried 1/,
	);
	assert.doesNotMatch(morningReport(events().slice(0, -1), stages), /READY/);
});
