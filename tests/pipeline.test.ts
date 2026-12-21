import assert from "node:assert/strict";
import { test } from "node:test";
import { normalize, type Operations, runPipeline, type Step } from "../src/pipeline.js";

const valid = '{"attempts":4,"capMs":8000,"baseMs":1000}';
const pass = { ok: true, detail: "passed" };
const fail = { ok: false, detail: "capMs must equal 8000" };

function fixture(overrides: Partial<Operations> = {}): Operations {
	let baseline = true;
	return {
		reproduce: async () => {
			if (!baseline) return pass;
			baseline = false;
			return fail;
		},
		investigate: async (task) => {
			assert.equal(task.diagnostic, fail.detail);
			return {
				taskId: task.id, triage: "configuration", handoff: "inspect cap",
				diagnosis: "cap too low", exchanges: [],
			};
		},
		repair: async () => valid,
		apply: async (candidate) => {
			assert.equal(candidate, normalize(valid));
		},
		sonar: async () => pass,
		...overrides,
	};
}

test("strict schema and canonical replacement", () => {
	assert.equal(normalize(valid), '{\n  "baseMs": 1000,\n  "capMs": 8000,\n  "attempts": 4\n}\n');
	for (const raw of [
		"null", "[]", "{}", "not JSON", valid.replace("4", "5"),
		valid.replace("1000", "999"), valid.replace("8000", "500"),
		valid.replace("8000", "8000.5"), valid.replace("8000", "1e100"),
		valid.replace("8000", '"8000"'), valid.replace("{", '{"extra":1,'),
		valid.replace("{", '{"capMs":8000,'),
	]) assert.equal(normalize(raw), null);
});

test("handoffs and replay preserve every named stage without repeated work", async () => {
	const cache = new Map<string, unknown>();
	const step: Step = async <T>(key: string, work: () => Promise<T>) => {
		if (!cache.has(key)) cache.set(key, JSON.parse(JSON.stringify(await work())));
		return cache.get(key) as T;
	};
	let writes = 0;
	const ops = fixture({
		step,
		repair: async (brief) => {
			for (const text of ["configuration", "inspect cap", "cap too low"]) {
				assert.ok(brief.includes(text));
			}
			return valid;
		},
		apply: async () => { writes++; },
	});
	const result = await runPipeline(ops);
	assert.equal(result.status, "verified");
	assert.deepEqual(await runPipeline(ops), result);
	assert.equal(writes, 1);
	assert.deepEqual([...cache.keys()], ["scout", "investigate", "repair-1", "apply-1", "test-1", "sonar-1"]);
});

for (const gate of ["test", "sonar"]) {
	test(`retry with sanitized ${gate} feedback`, async () => {
		const briefs: string[] = [];
		const rejected = { ok: false, detail: "retry limit token=private\ninvalid" };
		const checks = [fail, ...(gate === "test" ? [rejected] : []), pass, pass];
		let scans = 0;
		const result = await runPipeline(fixture({
			reproduce: async () => checks.shift() ?? fail,
			sonar: async () => (++scans === 1 && gate === "sonar" ? rejected : pass),
			repair: async (brief) => { briefs.push(brief); return valid; },
		}));
		assert.equal(result.status, "verified");
		assert.equal(result.attempts, 2);
		assert.match(briefs[1] ?? "", /retry limit/);
		assert.doesNotMatch(briefs[1] ?? "", /private/);
		assert.equal(scans, gate === "test" ? 1 : 2);
	});
}

test("passing baseline skips repair", async () => {
	const result = await runPipeline(fixture({ reproduce: async () => pass }));
	assert.equal(result.status, "skipped");
	assert.equal(result.attempts, 0);
});

test("invalid proposals never reach apply", async () => {
	let writes = 0;
	const result = await runPipeline(fixture({
		repair: async () => "process.exit(0)",
		apply: async () => { writes++; },
	}));
	assert.equal(result.status, "failed");
	assert.equal(result.attempts, 2);
	assert.equal(writes, 0);
});

test("failed gates and exceptions never verify", async () => {
	for (const ops of [
		fixture({ reproduce: async () => fail }),
		fixture({ sonar: async () => fail }),
		fixture({ apply: async () => { throw new Error("write failed"); } }),
		fixture({ sonar: async () => { throw new Error("offline"); } }),
	]) assert.equal((await runPipeline(ops)).status, "failed");
});
