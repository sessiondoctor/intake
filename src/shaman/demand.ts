import { DAY_MS } from "./limits";
import { isFresh } from "./store";

export type Demand = { site: string; hits: number; emails: number };

// Hits from before the page stopped asking for an email carry one.
type Hit = { site: string; email?: string };

const asHit = (row: unknown): Hit | null => {
	const r = row as { outcome?: unknown; site?: unknown; email?: unknown } | null;
	return r !== null && typeof r === "object" && r.outcome === "limit-hit" && typeof r.site === "string" && (r.email === undefined || typeof r.email === "string") ? { site: r.site, ...(typeof r.email === "string" ? { email: r.email.trim().toLowerCase() } : {}) } : null;
};

// Limit hits per site inside the window: how many, and how many different people. Most hits first, then by name. Pure.
export const summarizeDemand = (rows: readonly unknown[], now: number, windowMs: number = 30 * DAY_MS): Demand[] => {
	const bySite = new Map<string, { hits: number; emails: Set<string> }>();
	for (const row of rows) {
		const hit = isFresh(row, now, windowMs) ? asHit(row) : null;
		if (hit === null) continue;
		const entry = bySite.get(hit.site) ?? { hits: 0, emails: new Set<string>() };
		entry.hits++;
		if (hit.email !== undefined) entry.emails.add(hit.email);
		bySite.set(hit.site, entry);
	}
	return [...bySite].map(([site, e]) => ({ site, hits: e.hits, emails: e.emails.size })).sort((a, b) => b.hits - a.hits || (a.site < b.site ? -1 : a.site > b.site ? 1 : 0));
};

// Counts only: no email is ever printed.
export const renderDemand = (demand: readonly Demand[], days: number): string =>
	demand.length === 0 ? `no limit hits in the last ${days} days` : [`limit hits in the last ${days} days (site, hits, distinct emails)`, ...demand.map((d) => `${d.site}\t${d.hits}\t${d.emails}`)].join("\n");
