import { auditSite } from "../audit";
import type { AuditReport } from "../audit";
import type { AuditFiles, FetchedFile, FetchedPage } from "../audit/types";
import { budgetOf, explain, fetchChecked, isHtml, sameSite } from "../scan";
import type { Budget, Fetched, ScanOptions } from "../scan";
import { parseRobots } from "../scan/robots";
import type { Site } from "./site";

// Site Shaman has its own agent, so a site owner can allow or block it in robots.txt apart from the scanner (SessionDoctorSiteScan).
// robots.txt rules are read for the token before the slash; a group for another agent does not apply, the * group does.
export const SHAMAN_TOKEN = "SessionDoctorSiteShaman";
export const SHAMAN_AGENT = `${SHAMAN_TOKEN}/0.1 (+https://sessiondoctor.com/shaman/)`;

export const ROBOTS_REFUSED = "This site's robots.txt asks Site Shaman not to audit it, so nothing was read beyond robots.txt.";

// The files the audit reads, at the site root. Fetched with the Site Shaman agent through the same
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

// What robots.txt allows for Site Shaman. A file that is missing, an error answer or unreadable asks for nothing.
export const allowedBy = (robots: FetchedFile | null): ((path: string) => boolean) => (robots !== null && robots.status < 400 ? parseRobots(robots.body, SHAMAN_AGENT) : () => true);

// One name tried: robots.txt first, and the home page only when robots.txt allows it.
type Attempt = { kind: "page"; origin: string; robots: FetchedFile | null; home: Fetched } | { kind: "blocked" } | { kind: "error"; error: string };

const attempt = async (origin: string, budget: Budget): Promise<Attempt> => {
	const robots = await fetchFile(origin, AUDIT_PATHS.robots, budget);
	if (!allowedBy(robots)("/")) return { kind: "blocked" };
	try {
		return { kind: "page", origin, robots, home: await fetchChecked(`${origin}/`, budget, isHtml, budget.maxBytes) };
	} catch (e) {
		return { kind: "error", error: explain(e) };
	}
};

const bad = (a: Attempt): boolean => a.kind === "error" || (a.kind === "page" && a.home.status >= 400);

// The www name wins when it is allowed and answers well. When both answer badly, a page that answered beats an error.
export const choose = (first: Attempt, second: Attempt): Attempt => (second.kind === "blocked" || !bad(second) ? second : first.kind === "page" || second.kind !== "page" ? first : second);

export const runAudit = async (site: Site, takenAt: string, opts: ScanOptions = {}): Promise<RunResult> => {
	const budget = { ...budgetOf(opts), agent: SHAMAN_AGENT };
	const first = await attempt(site.origin, budget);
	// The site name has no www. The www name is tried once, only when the first answered badly (not when robots.txt said no).
	const got = first.kind !== "blocked" && bad(first) && site.alternate !== undefined ? choose(first, await attempt(site.alternate, budget)) : first;
	if (got.kind === "blocked") return { ok: false, error: ROBOTS_REFUSED };
	if (got.kind === "error") return { ok: false, error: got.error };
	const { origin, home, robots } = got;
	const allowed = allowedBy(robots);
	const names = (Object.keys(AUDIT_PATHS) as (keyof AuditFiles)[]).filter((n) => n !== "robots");
	const fetched = await Promise.all(names.map((n) => (allowed(AUDIT_PATHS[n]) ? fetchFile(origin, AUDIT_PATHS[n], budget) : null)));
	const files = { robots, ...Object.fromEntries(names.map((n, i) => [n, fetched[i]])) } as AuditFiles;
	// A home page that redirected to another site is not this site's page.
	const onSite = sameSite(home.url, new URL(origin));
	const report = auditSite({ site: site.site, takenAt, home: onSite ? asPage(home) : null, files });
	return { ok: true, report: { ...report, fetchedAs: new URL(origin).host } };
};
