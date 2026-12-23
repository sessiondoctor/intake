// Prints the Site Shaman counts: checks, full reports, follow-ups and stops. Counts only, never an address. Reads DATA_DIR; changes nothing.
// Usage: bun run shaman:week [--data <dir>] [--days <n>]
import { MAIL_FILE } from "../src/shaman/funnel";
import type { ClaimRow, FreeRow } from "../src/shaman/funnel";
import { DAY_MS } from "../src/shaman/limits";
import { STOPPED_FILE } from "../src/shaman/stops";
import type { StoppedRow } from "../src/shaman/stops";
import { REPORTS_FILE, readRows } from "../src/shaman/store";
import type { ReportRow } from "../src/shaman/store";
import { renderWeek, summarizeWeek } from "../src/shaman/week";

const argv = process.argv.slice(2);
const option = (flag: string): string | undefined => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
const dataDir = option("--data") ?? process.env.DATA_DIR ?? "data";
const days = Number(option("--days") ?? "7");
if (!Number.isFinite(days) || days <= 0) {
	console.error("--days must be a number above 0");
	process.exit(1);
}
const read = <T>(name: string): T[] => readRows<T>(dataDir, name);
console.log(renderWeek(summarizeWeek(read<ReportRow>(REPORTS_FILE), read<ClaimRow | FreeRow>(MAIL_FILE), read<StoppedRow>(STOPPED_FILE), Date.now(), days * DAY_MS), days));
