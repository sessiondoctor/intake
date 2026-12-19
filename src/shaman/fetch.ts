import { auditSite } from "../audit";
import type { AuditReport } from "../audit";
import type { AuditFiles, FetchedFile, FetchedPage } from "../audit/types";
import { budgetOf, explain, fetchChecked, isHtml, sameSite } from "../scan";
import type { Budget, Fetched, ScanOptions } from "../scan";
import type { Site } from "./site";

// The files the audit reads, at the site root. Fetched with the scanner agent (SessionDoctorSiteScan/0.1) through the same
// pinned, checked fetch engine and the same limits and total time budget as a scan.
export const AUDIT_PATHS = {
	robots: "/robots.txt",
	sitemap: "/sitemap.xml",
	llms: "/llms.txt",
	ard: "/.well-known/ard.json",
	mcpCard: "/.well-known/mcp/server-card.json",
	mcpJson: "/.well-known/mcp.json",
} as const satisfies Record<keyof AuditFiles, string>;

export type RunResult = { ok: true; report: AuditReport } | { ok: false; error: string };

export const asFile = (f: Fetched): FetchedFile => ({ status: f.status, body: f.text, contentType: f.contentType });

export const asPage = (f: Fetched): FetchedPage => ({ url: f.url.href, status: f.status, headers: Object.fromEntries(f.headers.entries()), body: f.text, contentType: f.contentType });

// A file that cannot be fetched is null, which the audit reports as could-not-check, never as missing.
const fetchFile = async (origin: string, path: string, budget: Budget): Promise<FetchedFile | null> => {
	try {
		return asFile(await fetchChecked(origin + path, budget, () => true, budget.maxBytes));
	} catch {
		return null;
	}
};

export const runAudit = async (site: Site, takenAt: string, opts: ScanOptions = {}): Promise<RunResult> => {
	const budget = budgetOf(opts);
	let home: Fetched;
	try {
		home = await fetchChecked(`${site.origin}/`, budget, isHtml, budget.maxBytes);
	} catch (e) {
		return { ok: false, error: explain(e) };
	}
	const names = Object.keys(AUDIT_PATHS) as (keyof AuditFiles)[];
	const got = await Promise.all(names.map((n) => fetchFile(site.origin, AUDIT_PATHS[n], budget)));
	const files = Object.fromEntries(names.map((n, i) => [n, got[i]])) as AuditFiles;
	// A home page that redirected to another site is not this site's page.
	const onSite = sameSite(home.url, new URL(site.origin));
	return { ok: true, report: auditSite({ site: site.site, takenAt, home: onSite ? asPage(home) : null, files }) };
};
