import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { openJournal } from "../src/journal.js";

test("exclusive ownership, identity, restart and durable results", async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "nightwatch-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const first = openJournal(dir, "job");
	assert.throws(() => openJournal(dir, "job"));
	await first.step("scout", async () => ({ items: [1, 2] }));
	first.close();
	assert.throws(() => openJournal(dir, "other"));
	const next = openJournal(dir, "job");
	const result = await next.step("scout", async () => assert.fail("rerun"));
	assert.deepEqual(result, { items: [1, 2] });
	assert.deepEqual(next.events().map((e) => e.status), ["started", "completed", "restored"]);
	next.close();
});

test("safe interruption resumes; ambiguous operations require review", async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "nightwatch-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const first = openJournal(dir, "job");
	const fail = async () => { throw new Error("private payload"); };
	const keys = ["scout", "test-1", "sonar-2", "repair-1", "investigate", "apply-2"];
	for (const key of keys) await assert.rejects(first.step(key, fail), /^Error: Step failed$/);
	first.close();
	const next = openJournal(dir, "job");
	for (const key of keys.slice(0, 3))
		assert.equal(await next.step(key, async () => 42), 42);
	for (const key of keys.slice(3))
		await assert.rejects(next.step(key, async () => 42), /review required/);
	assert.equal(next.events().filter((e) => e.status === "failed").length, 6);
	assert.doesNotMatch(JSON.stringify(next.events()), /private payload/);
	next.close();
});
