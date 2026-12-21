import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Step } from "./pipeline.js";

type JournalEvent = {
	time: string;
	pid: number;
	stage: string;
	status: string;
};

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code !== "ESRCH";
	}
}

export function openJournal(dir: string, identity: string) {
	let db: DatabaseSync;
	try {
		mkdirSync(dir, { recursive: true, mode: 0o700 });
		db = new DatabaseSync(join(dir, "journal.sqlite"));
	} catch {
		throw new Error("Journal unavailable");
	}

	function transaction<T>(work: () => T): T {
		db.exec("BEGIN IMMEDIATE");
		try {
			const result = work();
			db.exec("COMMIT");
			return result;
		} catch (error) {
			db.exec("ROLLBACK");
			throw error;
		}
	}

	try {
		db.exec(`
			PRAGMA busy_timeout=5000;
			PRAGMA journal_mode=WAL;
			PRAGMA synchronous=FULL;
			CREATE TABLE IF NOT EXISTS owner (
				id INTEGER PRIMARY KEY CHECK(id=1), identity TEXT NOT NULL, pid INTEGER);
			CREATE TABLE IF NOT EXISTS steps (
				stage TEXT PRIMARY KEY, status TEXT NOT NULL, result TEXT);
			CREATE TABLE IF NOT EXISTS events (
				id INTEGER PRIMARY KEY, time TEXT NOT NULL, pid INTEGER NOT NULL,
				stage TEXT NOT NULL, status TEXT NOT NULL);
		`);
		transaction(() => {
			const row = db.prepare("SELECT identity,pid FROM owner WHERE id=1").get();
			if (!identity || (row && row.identity !== identity))
				throw new Error("Identity mismatch");
			if (row?.pid != null && alive(Number(row.pid)))
				throw new Error("Active owner");
			db.prepare(
				"INSERT INTO owner VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET pid=excluded.pid",
			).run(identity, process.pid);
		});
	} catch {
		db.close();
		throw new Error("Journal unavailable, active, or identity mismatch");
	}

	const active = new Set<string>();
	let closed = false;
	function log(stage: string, status: string) {
		db.prepare(
			"INSERT INTO events(time,pid,stage,status) VALUES(?,?,?,?)",
		).run(new Date().toISOString(), process.pid, stage, status);
	}

	const step: Step = async <T>(key: string, work: () => Promise<T>) => {
		if (closed || active.has(key)) throw new Error("Step unavailable");
		active.add(key);
		let started = false;
		let review = false;
		try {
			const previous = transaction(() => {
				const row = db.prepare("SELECT * FROM steps WHERE stage=?").get(key);
				if (row?.status === "completed") {
					const value = JSON.parse(String(row.result)) as T;
					log(key, "restored");
					return { value };
				}
				if (row && !/^(scout|test-\d+|sonar-\d+)$/.test(key)) {
					review = true;
					log(key, "review");
					return;
				}
				db.prepare(
					"INSERT INTO steps VALUES(?,'running',NULL) ON CONFLICT(stage) DO UPDATE SET status='running'",
				).run(key);
				log(key, "started");
			});
			if (previous) return previous.value;
			if (review) throw new Error("Review required");
			started = true;
			const value = await work();
			const result = JSON.stringify(value);
			if (result === undefined) throw new Error("Invalid result");
			transaction(() => {
				db.prepare(
					"UPDATE steps SET status='completed',result=? WHERE stage=?",
				).run(result, key);
				log(key, "completed");
			});
			return value;
		} catch {
			if (started) {
				try {
					transaction(() => {
						db.prepare("UPDATE steps SET status='failed' WHERE stage=?").run(key);
						log(key, "failed");
					});
				} catch {
					throw new Error("Journal failure; review required");
				}
			}
			throw new Error(review ? "Manual review required" : "Step failed");
		} finally {
			active.delete(key);
		}
	};

	function events(): JournalEvent[] {
		try {
			return db.prepare("SELECT time,pid,stage,status FROM events ORDER BY id")
				.all().map(({ time, pid, stage, status }) => ({
					time: String(time), pid: Number(pid), stage: String(stage), status: String(status),
				}));
		} catch {
			throw new Error("Journal unavailable");
		}
	}

	function close() {
		if (closed) return;
		if (active.size) throw new Error("Steps still active");
		try {
			db.prepare("UPDATE owner SET pid=NULL WHERE id=1 AND pid=?").run(process.pid);
			db.close();
			closed = true;
		} catch {
			throw new Error("Journal close failed");
		}
	}

	return { step, close, events };
}
