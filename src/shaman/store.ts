import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AuditReport } from "../audit";
import { DAY_MS } from "./limits";

export const RETENTION_MS = 30 * DAY_MS;

export const REPORTS_FILE = "audit-reports.jsonl";
export const REQUESTS_FILE = "audit-requests.jsonl";
export const LIMIT_HITS_FILE = "audit-limit-hits.jsonl";

// One line per fresh run. Public data only: the site, the start time and the report. Never an email.
export type ReportRow = { site: string; at: number; report: AuditReport };

// The line beside the button that the person agreed to. A new wording gets a new version.
export const CONSENT_LINE = "shaman-2026-12-23";

// One line per request for the full report. An email lives here, in the mail file and in the submissions file only.
export type RequestRow = { email: string; consent: true; consentVersion: string; site: string; at: number };

// One line per request refused by a per-site limit (429): the demand signal for a possible larger tier. Same retention.
export type LimitHitRow = { site: string; at: number; outcome: "limit-hit"; limit: string };

export const isFresh = (row: unknown, now: number, maxAgeMs: number = RETENTION_MS): boolean => {
	const at = (row as { at?: unknown } | null)?.at;
	return typeof at === "number" && now - at < maxAgeMs;
};

export const retain = <T>(rows: readonly T[], now: number, maxAgeMs: number = RETENTION_MS): T[] => rows.filter((r) => isFresh(r, now, maxAgeMs));

const parse = (line: string): unknown => {
	try {
		return JSON.parse(line);
	} catch {
		return undefined;
	}
};

const linesOf = (file: string): string[] => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((l) => l.trim() !== "") : []);

// A damaged line is skipped.
export const readRows = <T>(dataDir: string, name: string): T[] =>
	linesOf(join(dataDir, name))
		.map(parse)
		.filter((r) => typeof r === "object" && r !== null) as T[];

// Rewrites the file without rows older than the retention (and without damaged lines); returns how many lines went.
// The new file is written beside the old one and renamed over it, so a crash leaves one whole file.
export const purgeFile = (dataDir: string, name: string, now: number, maxAgeMs: number = RETENTION_MS): number => {
	const file = join(dataDir, name);
	const lines = linesOf(file);
	const kept = lines.filter((l) => isFresh(parse(l), now, maxAgeMs));
	if (kept.length === lines.length) return 0;
	const tmp = `${file}.tmp`;
	writeFileSync(tmp, kept.map((l) => l + "\n").join(""), { mode: 0o600 });
	renameSync(tmp, file);
	return lines.length - kept.length;
};
