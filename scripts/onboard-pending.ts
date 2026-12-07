// Replays submissions that have no recorded outcome. Dry run is the default: it only counts.
// Usage: bun scripts/onboard-pending.ts --data <dir> [--api-url <url>] [--key-file <file>] [--apply]
// --api-url and --key-file default to SESSIONDOCTOR_API_URL and SESSIONDOCTOR_SERVICE_KEY_FILE. Output holds submission ids and counts only.
import { handOff, handoffConfig, pendingRows, readServiceKey } from "../src/onboard";

const argv = process.argv.slice(2);
const option = (flag: string): string | undefined => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
const dataDir = option("--data") ?? process.env.DATA_DIR ?? "data";
const apply = argv.includes("--apply");
const fromEnv = handoffConfig(process.env);
const apiUrl = option("--api-url") ?? fromEnv?.apiUrl;
const keyFile = option("--key-file") ?? fromEnv?.keyFile;

const pending = pendingRows(dataDir);
console.log(`pending ${pending.length}${apply ? "" : " (dry run: nothing sent, nothing written; add --apply)"}`);
if (!apply) {
	for (const { id } of pending) console.log(`  ${id}`);
	process.exit(0);
}
const serviceKey = keyFile === undefined ? null : readServiceKey(keyFile);
if (apiUrl === undefined || serviceKey === null) {
	console.error("need --api-url and a readable --key-file (or SESSIONDOCTOR_API_URL and SESSIONDOCTOR_SERVICE_KEY_FILE)");
	process.exit(1);
}
const counts = { done: 0, skipped: 0, failed: 0, left: 0 };
for (const { id, row } of pending) {
	const status = await handOff({ apiUrl, serviceKey }, dataDir, row).catch(() => null);
	counts[status ?? "left"]++;
	console.log(`  ${id} ${status ?? "left"}`);
}
console.log(`done ${counts.done} skipped ${counts.skipped} failed ${counts.failed} left ${counts.left}`);
