// Prints how often each site hit a Site Shaman limit: counts only, never an email. Reads DATA_DIR; changes nothing.
// Usage: bun run shaman:demand [--data <dir>] [--days <n>]
import { renderDemand, summarizeDemand } from "../src/shaman/demand";
import { DAY_MS } from "../src/shaman/limits";
import { LIMIT_HITS_FILE, readRows } from "../src/shaman/store";

const argv = process.argv.slice(2);
const option = (flag: string): string | undefined => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
const dataDir = option("--data") ?? process.env.DATA_DIR ?? "data";
const days = Number(option("--days") ?? "30");
if (!Number.isFinite(days) || days <= 0) {
	console.error("--days must be a number above 0");
	process.exit(1);
}
console.log(renderDemand(summarizeDemand(readRows(dataDir, LIMIT_HITS_FILE), Date.now(), days * DAY_MS), days));
