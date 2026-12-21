import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openJournal } from "../src/journal.js";

test("hard kill restores a completed step and resumes only the unfinished check", async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "nightwatch-crash-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const child = fork(
		new URL("./fixtures/interrupted.js", import.meta.url),
		[dir],
		{
			windowsHide: true,
			timeout: 15000,
		},
	);
	let atBarrier = false;
	child.once("message", (message) => {
		atBarrier = message === "checking";
		child.kill("SIGKILL");
	});
	const [, signal] = await once(child, "exit");
	assert.equal(atBarrier, true);
	assert.equal(signal, "SIGKILL");
	const journal = openJournal(dir, "offline-regression");
	try {
		const restored = await journal.step("repair-1", async () =>
			assert.fail("replayed repair"),
		);
		assert.deepEqual(restored, { fixture: true });
		await journal.step("test-1", async () => true);
		assert.deepEqual(
			journal.events().map((e) => e.status),
			["started", "completed", "started", "restored", "started", "completed"],
		);
	} finally {
		journal.close();
	}
});
