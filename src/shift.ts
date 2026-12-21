import { setTimeout as delay } from "node:timers/promises";

type Repair = {
	status: "verified" | "failed" | "skipped";
	summary: string;
	attempts: number;
};
type Observation = {
	head: string;
	gate: string;
	open: number;
	local: boolean;
	review: boolean;
};

export type ShiftDeps = {
	mode: "rehearsal" | "official";
	repair: () => Promise<Repair>;
	inspect: () => Promise<Observation>;
	assess: (snapshot: string) => Promise<string>;
	emit: (e: ShiftEvent) => void;
	now?: () => number;
	sleep?: (ms: number) => Promise<void>;
};

export type ShiftEvent = { at: string } & (
	| { type: "RUN_STARTED"; mode: ShiftDeps["mode"]; durationMs: number }
	| ({ type: "REPAIR_RESULT" } & Repair)
	| ({ type: "INSPECTION"; healthy: boolean } & Observation)
	| { type: "ASSESSMENT"; verdict: "REVIEW" | "CLEAR"; healthy: boolean }
	| {
			type:
				| "REPAIR_FAILED"
				| "INSPECTION_FAILED"
				| "ASSESSMENT_FAILED"
				| "SCHEDULER_FAILED";
			reason: string;
	  }
	| {
			type: "RUN_COMPLETED";
			passed: boolean;
			elapsedMs: number;
			inspections: number;
			assessments: number;
			failures: number;
			maxGapMs: number;
	  }
);

export async function runShift(deps: ShiftDeps): Promise<boolean> {
	const { now = Date.now, sleep = delay, emit } = deps;
	const official = deps.mode === "official";
	const minute = 60_000;
	const durationMs = (official ? 370 : 2) * minute;
	const interval = (official ? 20 : 1) * minute;
	const last = Math.ceil(durationMs / interval);
	const at = () => new Date(now()).toISOString();
	const began = now();
	let failures = 0;
	let inspections = 0;
	let assessments = 0;
	let maxGapMs = 0;
	const fail = (
		type: Extract<ShiftEvent, { reason: string }>["type"],
		reason: string,
	) => {
		failures++;
		emit({ type, at: at(), reason });
	};
	emit({ type: "RUN_STARTED", at: at(), mode: deps.mode, durationMs });
	try {
		const result = await deps.repair();
		emit({ type: "REPAIR_RESULT", at: at(), ...result });
		if (result.status !== "verified")
			fail("REPAIR_FAILED", "Repair not verified");
	} catch {
		fail("REPAIR_FAILED", "Repair threw an error");
	}
	const start = now();
	let previous = start;
	for (let i = 0; i <= last; i++) {
		const due = start + Math.min(i * interval, durationMs);
		const wait = due - now();
		if (wait > 0) {
			try {
				await sleep(wait);
			} catch {
				fail("SCHEDULER_FAILED", "Delay failed");
				break;
			}
		}
		const current = now();
		if (current < due || current < previous) {
			fail("SCHEDULER_FAILED", "Clock regressed or delay ended early");
			break;
		}
		maxGapMs = Math.max(maxGapMs, current - previous);
		previous = current;
		if (official && current - due > 2 * minute) {
			fail("SCHEDULER_FAILED", "Inspection overdue by more than two minutes");
		}
		if (
			i < last &&
			current >= start + Math.min((i + 1) * interval, durationMs)
		) {
			fail("SCHEDULER_FAILED", "Missed inspection");
			continue;
		}
		let snapshot: Observation;
		try {
			snapshot = await deps.inspect();
		} catch {
			fail("INSPECTION_FAILED", "Inspection threw an error");
			continue;
		}
		inspections++;
		const healthy =
			/^(?:[a-f0-9]{7,40}|[a-f0-9]{64})$/i.test(snapshot.head) &&
			!/^0+$/.test(snapshot.head) &&
			snapshot.gate === "OK" &&
			snapshot.open === 0 &&
			snapshot.local === true &&
			snapshot.review === true;
		emit({ type: "INSPECTION", at: at(), ...snapshot, healthy });
		if (!healthy) fail("INSPECTION_FAILED", "Unhealthy observation");
		if (i !== 0 && i !== last && (!official || i % 3 !== 0)) continue;
		try {
			const verdict = await deps.assess(JSON.stringify(snapshot));
			if (verdict !== "REVIEW" && verdict !== "CLEAR") {
				fail("ASSESSMENT_FAILED", "Invalid assessment");
				continue;
			}
			assessments++;
			emit({
				type: "ASSESSMENT",
				at: at(),
				verdict,
				healthy: healthy && verdict === "CLEAR",
			});
			if (verdict === "REVIEW") fail("ASSESSMENT_FAILED", "Review required");
		} catch {
			fail("ASSESSMENT_FAILED", "Assessment threw an error");
		}
	}
	const elapsedMs = now() - began;
	const passed =
		failures === 0 &&
		now() - start >= durationMs &&
		inspections === last + 1 &&
		assessments === (official ? 8 : 2);
	emit({
		type: "RUN_COMPLETED",
		at: at(),
		passed,
		elapsedMs,
		inspections,
		assessments,
		failures,
		maxGapMs,
	});
	return passed;
}
