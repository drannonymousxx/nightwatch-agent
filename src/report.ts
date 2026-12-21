import type { ShiftEvent } from "./shift.js";

export type Stage = {
	time: string;
	pid: number;
	stage: string;
	status: string;
	ok?: boolean;
	revision?: string;
};

function utc(value?: string): string {
	if (!value || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value))
		return "unknown";
	const ms = Date.parse(value);
	if (!Number.isFinite(ms)) return "unknown";
	const iso = new Date(ms).toISOString();
	if (iso !== value && iso.replace(".000Z", "Z") !== value) return "unknown";
	return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}

function sha(value?: string): string {
	return value && /^[a-f0-9]{7,40}$/i.test(value) ? value : "unknown";
}

function result(ok?: boolean): string {
	return ok === true ? "PASS" : ok === false ? "FAIL" : "unknown";
}

function count(n: number): number {
	return Number.isSafeInteger(n) && n >= 0 ? n : 0;
}

export function morningReport(
	events: readonly ShiftEvent[],
	stages: readonly Stage[],
): string {
	const start = events.find((e) => e.type === "RUN_STARTED");
	const end = events.find((e) => e.type === "RUN_COMPLETED");
	const repair = events.find((e) => e.type === "REPAIR_RESULT");
	const inspections = events.filter((e) => e.type === "INSPECTION");
	const assessments = events.filter((e) => e.type === "ASSESSMENT");
	const failures = events.filter((e) =>
		/^(REPAIR|INSPECTION|ASSESSMENT|SCHEDULER)_FAILED$/.test(e.type),
	);
	const allowed =
		/^(pipeline|scout|investigate|repair-[12]|apply-[12]|test-[12]|review|reproduce|sonar-[12]|final|recovery)$/;
	const status = /^(started|completed|verified|failed|skipped|restored)$/;
	const ledger = stages.filter(
		(s) => allowed.test(s.stage) && status.test(s.status),
	);
	const done = (name: string) =>
		ledger.find((s) => s.stage === name && s.status === "completed");
	const attempts = [1, 2].map((n) => ({
		n,
		applied: done(`apply-${n}`),
		test: done(`test-${n}`),
		sonar: done(`sonar-${n}`),
	}));
	const active = attempts.filter((a) =>
		ledger.some((s) => s.stage.endsWith(`-${a.n}`)),
	);
	const last = active[active.length - 1];
	const restored = ledger.filter((s) => s.status === "restored");
	const final = ledger.filter((s) => s.stage === "final").pop();
	const skipped = repair?.status === "skipped";
	const verified =
		repair?.status === "verified" &&
		repair.attempts === last?.n &&
		!!last?.applied &&
		last.applied.ok !== false &&
		last.test?.ok === true &&
		last.sonar?.ok === true &&
		final?.status === "verified";
	const failed =
		repair?.status === "failed" ||
		final?.status === "failed" ||
		failures.some((e) => e.type === "REPAIR_FAILED");
	const review = assessments.filter((e) => e.verdict === "REVIEW").length;
	const clear = assessments.filter((e) => e.verdict === "CLEAR").length;
	const healthy = inspections.every(
		(e) => e.healthy && e.local && e.review && e.open === 0 && e.gate === "OK",
	);
	const passed =
		!!start &&
		!!end &&
		end.elapsedMs >= start.durationMs &&
		end?.passed === true &&
		end.failures === 0 &&
		!failures.length &&
		!failed &&
		!review &&
		healthy &&
		inspections.length > 0 &&
		assessments.length > 0 &&
		end.inspections === inspections.length &&
		end.assessments === assessments.length &&
		(verified || skipped);
	const action = passed
		? verified
			? "Review the retry cap in PR #1. Leave the sample unmerged."
			: "No repair needed. Continue monitoring."
		: "Hold merge. Inspect failures and missing evidence before retrying.";
	const mode =
		start?.mode === "official"
			? "official"
			: start?.mode === "rehearsal"
				? "rehearsal"
				: "unknown";
	const duration =
		end && Number.isSafeInteger(end.elapsedMs) && end.elapsedMs >= 0
			? `${Math.floor(end.elapsedMs / 60000)}m ${Math.floor(end.elapsedMs / 1000) % 60}s`
			: "unknown";
	const pr = ledger.find((s) => s.stage === "review" && s.revision);
	const lines = [
		"# NightWatch · Morning report",
		`**${passed ? "READY" : "REVIEW"}** — ${action}`,
		"",
		`${utc(start?.at)} → ${utc(end?.at)} · ${duration} · ${mode}`,
		"",
		"## Repair totals",
		`Discovered ${Number(done("scout")?.ok === false)} · Investigated ${Number(!!done("investigate"))} · Applied ${Number(attempts.some((a) => a.applied && a.applied.ok !== false))}`,
		`Verified ${Number(verified)} · Failed ${Number(failed)} · Retried ${Number(active.some((a) => a.n === 2))} · Skipped ${Number(skipped)}`,
		"",
		"## Deployment retry policy",
		`[PR #1](https://github.com/drannonymousxx/nightwatch-agent/pull/1) · SHA \`${sha(pr?.revision)}\``,
		...active.map(
			(a) =>
				`- Attempt ${a.n}: local test ${result(a.test?.ok)} · Sonar ${result(a.sonar?.ok)}`,
		),
		...(active.length ? [] : ["- No attempt evidence."]),
		"",
		"## Repair timeline",
		...ledger
			.filter((s) => s.stage !== "reproduce" && s.stage !== "review")
			.map(
				(s) =>
					`- ${utc(s.time)} · ${s.stage} · ${s.status}${typeof s.ok === "boolean" ? ` · ${result(s.ok)}` : ""}`,
			),
		...(ledger.length ? [] : ["- No persisted stages."]),
		`Recovery · ${restored.length} restored${restored.length ? ` · ${restored.map((s) => s.stage).join(", ")}` : ""}`,
		"",
		"## Monitoring · main",
		...inspections.map((e) => {
			const gate = /^(OK|ERROR|WARN|NONE|PENDING|FAILED|PASSED)$/.test(e.gate)
				? e.gate
				: "unknown";
			return `- ${utc(e.at)} · \`${sha(e.head)}\` · gate ${gate} · issues ${count(e.open)} · local ${result(e.local)} · review ${result(e.review)}`;
		}),
		...(inspections.length ? [] : ["- No inspections."]),
		`Omega · CLEAR ${clear} · REVIEW ${review}`,
		"",
		`## Failures · ${Math.max(failures.length, count(end?.failures ?? 0), Number(failed))}`,
		...failures.map((e) => `- ${utc(e.at)} · ${e.type}`),
		...(!end || (!verified && !skipped && !failed)
			? ["- Incomplete run or repair evidence."]
			: []),
		`**Next step** ${action}`,
	];
	return `${lines.join("\n")}\n`;
}
