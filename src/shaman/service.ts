import type { AuditReport } from "../audit";
import type { RunResult } from "./fetch";
import { DAY_MS, RULES, checkLimits, checksLeft } from "./limits";
import type { Rule } from "./limits";
import type { Site } from "./site";
import { CONSENT_LINE, LIMIT_HITS_FILE, REPORTS_FILE, REQUESTS_FILE, purgeFile, readRows, retain } from "./store";
import type { LimitHitRow, ReportRow, RequestRow } from "./store";

export type Outcome =
	| { kind: "report"; report: AuditReport; cached: boolean; ageSeconds: number; nextAllowedAt?: string }
	| { kind: "limited"; message: string; nextAllowedAt: string; limit: string }
	| { kind: "busy" }
	| { kind: "error"; error: string };

// Wraps the work of one fresh run. The server's guard takes a scan slot (and the global cap), runs the work, and gives the
// slot back in finally; it answers "busy" without running the work when there is no room.
export type Guard = <T>(work: () => Promise<T>) => Promise<T | "busy">;

export type ServiceOptions = {
	dataDir: string;
	now: () => number;
	cacheMs: number;
	run: (site: Site, takenAt: string) => Promise<RunResult>;
	// The server's size-checked append to a file in the data folder.
	append: (name: string, row: unknown) => void;
	rules?: readonly Rule[];
};

export type FullOutcome = { kind: "report"; report: AuditReport } | { kind: "busy" } | { kind: "error"; error: string };

// The email carries the report the person saw while it is younger than this.
export const SEEN_MS = DAY_MS;

type Fresh = { kind: "report"; row: ReportRow } | { kind: "busy" } | { kind: "error"; error: string };

export const limitMessage = (site: string, nextAllowedAt: string): string => `${site} was audited recently. The next audit of this site can start after ${nextAllowedAt} (UTC).`;

export const createAuditService = (o: ServiceOptions) => {
	const rules = o.rules ?? RULES;
	let rows: ReportRow[] = retain(readRows<ReportRow>(o.dataDir, REPORTS_FILE), o.now());
	const inflight = new Map<string, Promise<Fresh>>();

	const mine = (site: string): ReportRow[] => rows.filter((r) => r.site === site);
	const latest = (site: string): ReportRow | undefined => mine(site).reduce<ReportRow | undefined>((best, r) => (best === undefined || r.at > best.at ? r : best), undefined);
	const nextAfter = (site: string, now: number): string | undefined => {
		const v = checkLimits(mine(site).map((r) => r.at), now, rules);
		return v.allowed ? undefined : new Date(v.nextAllowedAt).toISOString();
	};
	// A cached or shared answer: nobody ran anything for this requester, so no limit is used.
	const served = (row: ReportRow, now: number): Outcome => {
		const next = nextAfter(row.site, now);
		return { kind: "report", report: row.report, cached: true, ageSeconds: Math.max(0, Math.floor((now - row.at) / 1000)), ...(next === undefined ? {} : { nextAllowedAt: next }) };
	};

	const fresh = async (site: Site, at: number): Promise<Fresh> => {
		const result = await o.run(site, new Date(at).toISOString());
		if (!result.ok) return { kind: "error", error: result.error };
		const row: ReportRow = { site: site.site, at, report: result.report };
		o.append(REPORTS_FILE, row);
		rows.push(row);
		return { kind: "report", row };
	};

	const service = {
		request: async (site: Site, guard: Guard): Promise<Outcome> => {
			const now = o.now();
			const hit = latest(site.site);
			if (hit !== undefined && now - hit.at < o.cacheMs) return served(hit, now);
			const shared = inflight.get(site.site);
			if (shared !== undefined) {
				const r = await shared;
				return r.kind === "report" ? served(r.row, o.now()) : r;
			}
			const verdict = checkLimits(mine(site.site).map((r) => r.at), now, rules);
			if (!verdict.allowed) {
				const nextAllowedAt = new Date(verdict.nextAllowedAt).toISOString();
				return { kind: "limited", message: limitMessage(site.site, nextAllowedAt), nextAllowedAt, limit: verdict.limit };
			}
			// Registered before anything is awaited, so a second request for the same site joins this run.
			const flight = guard(() => fresh(site, now)).then((r): Fresh => (r === "busy" ? { kind: "busy" } : r));
			inflight.set(site.site, flight);
			try {
				const r = await flight;
				if (r.kind !== "report") return r;
				const next = nextAfter(site.site, o.now());
				return { kind: "report", report: r.row.report, cached: false, ageSeconds: 0, ...(next === undefined ? {} : { nextAllowedAt: next }) };
			} finally {
				inflight.delete(site.site);
			}
		},
		checks: (site: string): { left: number; max: number } => checksLeft(mine(site).map((r) => r.at), o.now(), rules),
		// Never refused by a site limit: when no new check is allowed, the latest report is used.
		full: async (site: Site, guard: Guard): Promise<FullOutcome> => {
			const seen = latest(site.site);
			if (seen !== undefined && o.now() - seen.at < SEEN_MS) return { kind: "report", report: seen.report };
			const out = await service.request(site, guard);
			if (out.kind !== "limited") return out;
			const last = latest(site.site);
			return last === undefined ? { kind: "busy" } : { kind: "report", report: last.report };
		},
		// Only for a request for the full report.
		record: (email: string, site: string): void => {
			const row: RequestRow = { email, consent: true, consentVersion: CONSENT_LINE, site, at: o.now() };
			o.append(REQUESTS_FILE, row);
		},
		// Only for a request that was refused by a site limit.
		recordLimitHit: (site: string, limit: string): void => {
			const row: LimitHitRow = { site, at: o.now(), outcome: "limit-hit", limit };
			o.append(LIMIT_HITS_FILE, row);
		},
		purge: (): { reports: number; requests: number; limitHits: number } => {
			const now = o.now();
			rows = retain(rows, now);
			return { reports: purgeFile(o.dataDir, REPORTS_FILE, now), requests: purgeFile(o.dataDir, REQUESTS_FILE, now), limitHits: purgeFile(o.dataDir, LIMIT_HITS_FILE, now) };
		},
	};
	return service;
};
