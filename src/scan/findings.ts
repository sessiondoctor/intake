import type { RuleStatus } from "../logic/rules";
import type { ScanHeaders } from "./index";
import type { PageFacts } from "./parse";

export type SiteFinding = { id: string; label: string; value: string; source: string; status: RuleStatus };

const MAX_VALUE = 300;
const NAV_LINKS = 10;
const LISTED = 10;

const finding = (id: string, label: string, value: string, source: string): SiteFinding => ({ id, label, value: value.slice(0, MAX_VALUE), source, status: "proposed" });

const where = (url: string): string => {
	try {
		const u = new URL(url);
		return u.pathname + u.search;
	} catch {
		return url;
	}
};

const unique = (items: string[]): string[] => [...new Set(items)];

// First page that has the fact names the source; the value lists everything found across pages.
const gathered = (pages: PageFacts[], pick: (p: PageFacts) => string[]): { values: string[]; source: string } | null => {
	const source = pages.find((p) => pick(p).length > 0);
	return source ? { values: unique(pages.flatMap(pick)), source: source.url } : null;
};

export const buildFindings = (pages: PageFacts[], headers: ScanHeaders): SiteFinding[] => {
	if (pages.length === 0) return [];
	const home = pages[0];
	const out: SiteFinding[] = [];
	if (home.title !== "") out.push(finding("title", "Site title", home.title, home.url));
	out.push(finding("pages", "Pages read", `${pages.length} ${pages.length === 1 ? "page" : "pages"}: ${pages.map((p) => where(p.url)).join(", ")}`, home.url));
	const nav = unique(home.links.map((l) => l.text).filter((t) => t !== "")).slice(0, NAV_LINKS);
	if (nav.length > 0) out.push(finding("nav", "Navigation links", nav.join(", "), home.url));
	if (home.headerText !== "") out.push(finding("header", "Header text", home.headerText, home.url));
	if (home.footerText !== "") out.push(finding("footer", "Footer text", home.footerText, home.url));
	pages.forEach((p, pi) =>
		p.forms.forEach((f, fi) => {
			const target = f.action === "" ? "this page" : where(f.action);
			out.push(finding(`form-${pi}-${fi}`, "Form", `Sends (${f.method}) to ${target}. Fields: ${f.fields.length > 0 ? f.fields.join(", ") : "none found"}`, p.url));
		}),
	);
	for (const [id, label, pick] of [
		["phone", "Phone numbers", (p: PageFacts) => p.phones],
		["email", "Email addresses", (p: PageFacts) => p.emails],
		["price", "Prices found", (p: PageFacts) => p.prices],
	] as const) {
		const g = gathered(pages, pick);
		if (g) out.push(finding(id, label, g.values.slice(0, LISTED).join(", "), g.source));
	}
	const stack = gathered(pages, (p) => p.stackHints);
	out.push(finding("stack", "Platform hints", stack ? stack.values.join(", ") : "No platform detected. It may be a hand-built or static site.", stack ? stack.source : home.url));
	out.push(finding("https", "Secure connection", headers.https ? "The site was reached over https." : "The site was reached over plain http, not https.", home.url));
	if (headers.lastModified) out.push(finding("modified", "Last modified (server header)", headers.lastModified, home.url));
	return out;
};

export const setFindingStatus = (f: SiteFinding[], id: string, status: RuleStatus, value?: string): SiteFinding[] =>
	f.map((x) => (x.id === id ? { ...x, status, ...(value !== undefined ? { value: value.slice(0, MAX_VALUE) } : {}) } : x));
