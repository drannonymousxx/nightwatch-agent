import { openJournal } from "../../src/journal.js";

const dir = process.argv[2];
if (!dir || !process.send)
	throw new Error("This fixture must be forked by the test");
const journal = openJournal(dir, "offline-regression");
await journal.step("repair-1", async () => ({ fixture: true }));
await journal.step("test-1", async () => {
	process.send?.("checking");
	await new Promise((resolve) => setTimeout(resolve, 30000));
	throw new Error("Expected parent to stop process");
});
