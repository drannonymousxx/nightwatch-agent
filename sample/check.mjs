import { readFileSync } from "node:fs";

function fail(message) {
	console.error(`Retry policy: ${message}`);
	process.exit(1);
}

let config;
try {
	const raw = readFileSync(new URL("./backoff.json", import.meta.url), "utf8");
	if (raw.length > 1024 || raw.split(":").length !== 4) {
		fail("expected exactly baseMs, capMs and attempts without duplicates.");
	}
	config = JSON.parse(raw);
} catch {
	fail("backoff.json is unreadable or invalid JSON.");
}

if (!config || typeof config !== "object" || Array.isArray(config) ||
	Object.keys(config).length !== 3) {
	fail("expected exactly baseMs, capMs and attempts.");
}

const { baseMs, capMs, attempts } = config;
if (baseMs !== 1000) fail("baseMs must equal 1000.");
if (attempts !== 4) fail("attempts must equal 4.");
if (capMs !== 8000) fail("capMs must equal 8000 for deployment retries.");

const delays = Array.from({ length: attempts }, (_, i) =>
	Math.min(capMs, baseMs * 2 ** i),
);
console.log(`Retry policy passed. Exponential backoff (ms): ${delays.join(", ")}`);
