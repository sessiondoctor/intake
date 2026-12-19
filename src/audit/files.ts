import { parseRobots, robotsCoverage } from "../scan/robots";
import { clip, fail, pass, unknown, verdict } from "./finding";
import type { FindingId } from "./copy";
import type { AuditFiles, FetchedFile, Finding } from "./types";

export const MAX_FILE = 1_000_000;

export const AI_CRAWLERS = ["GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "anthropic-ai", "Google-Extended", "PerplexityBot", "CCBot", "Applebot-Extended", "Bytespider", "Meta-ExternalAgent"];

export type FileView =
	| { kind: "unsupplied" }
	| { kind: "unreadable"; status: number }
	| { kind: "missing"; status: number }
	| { kind: "wrong"; status: number }
	| { kind: "ok"; status: number; body: string };

const looksLikeHtml = (f: FetchedFile): boolean => /html/i.test(f.contentType) || /^\s*<(?:!doctype|html|head|body)\b/i.test(f.body.slice(0, 200));

export const view = (f: FetchedFile | null): FileView => {
	if (f === null) return { kind: "unsupplied" };
	if (f.status === 404 || f.status === 410) return { kind: "missing", status: f.status };
	if (f.status < 200 || f.status > 299) return { kind: "unreadable", status: f.status };
	if (looksLikeHtml(f)) return { kind: "wrong", status: f.status };
	return { kind: "ok", status: f.status, body: f.body.slice(0, MAX_FILE) };
};

// The shared shape of every file check: not fetched or odd status is could-not-check, a clear 404 or a web page is fail.
const fileFinding = (id: FindingId, f: FetchedFile | null, judge: (body: string) => { ok: boolean; evidence: string }): Finding => {
	const v = view(f);
	switch (v.kind) {
		case "unsupplied":
			return unknown(id, "the file was not fetched");
		case "unreadable":
			return unknown(id, `the site answered with status ${v.status}`);
		case "missing":
			return fail(id, `the site answered with status ${v.status}, not found`);
		case "wrong":
			return fail(id, "the site answered with a web page, not the file");
		case "ok": {
			const j = judge(v.body);
			return verdict(id, j.ok, j.evidence);
		}
	}
};

export const robotsFinding = (f: FetchedFile | null): Finding =>
	fileFinding("robots-file", f, (body) => {
		const lines = body.split(/\r\n|\r|\n/).filter((l) => /^\s*(user-agent|allow|disallow|sitemap)\s*:/i.test(l));
		return { ok: lines.length > 0, evidence: lines.length > 0 ? `${lines.length} rule lines found` : "the file has no rule lines" };
	});

export type CrawlerStance = "allowed" | "blocked" | "silent";

export const stanceOf = (robots: string, bot: string): CrawlerStance => {
	if (robotsCoverage(robots, bot) === "none") return "silent";
	return parseRobots(robots, bot)("/") ? "allowed" : "blocked";
};

export const crawlerFinding = (f: FetchedFile | null): Finding => {
	const v = view(f);
	if (v.kind === "unsupplied") return unknown("ai-crawlers", "robots.txt was not fetched");
	if (v.kind === "unreadable") return unknown("ai-crawlers", `robots.txt answered with status ${v.status}`);
	const body = v.kind === "ok" ? v.body : "";
	const stances = AI_CRAWLERS.map((bot) => ({ bot, stance: stanceOf(body, bot) }));
	const blocked = stances.filter((s) => s.stance === "blocked");
	const listed = (stance: CrawlerStance) => stances.filter((s) => s.stance === stance).map((s) => s.bot).join(", ");
	const note = v.kind === "ok" ? `allowed: ${listed("allowed") || "none"}; silent: ${listed("silent") || "none"}` : "no robots.txt rules, so no crawler is turned away";
	return blocked.length > 0 ? fail("ai-crawlers", `blocked: ${blocked.map((s) => s.bot).join(", ")}; ${note}`) : pass("ai-crawlers", note);
};

const LOC = /<loc>\s*([^<]{1,2048}?)\s*<\/loc>/g;

export const sitemapFinding = (f: FetchedFile | null, robots: FetchedFile | null): Finding => {
	const r = view(robots);
	const named = /^\s*sitemap\s*:\s*(\S+)/im.exec(r.kind === "ok" ? r.body : "");
	const v = view(f);
	if (v.kind === "missing" && named) return unknown("sitemap", `robots.txt names a sitemap at ${named[1]}, which was not supplied`);
	return fileFinding("sitemap", f, (body) => {
		const kind = /<urlset\b/i.test(body) ? "page list" : /<sitemapindex\b/i.test(body) ? "list of sitemaps" : "";
		const count = kind === "" ? 0 : [...body.matchAll(LOC)].length;
		return { ok: count > 0, evidence: count > 0 ? `${kind} with ${count} addresses` : "the file is not a readable sitemap" };
	});
};

export const llmsFinding = (f: FetchedFile | null): Finding =>
	fileFinding("llms-txt", f, (body) => {
		const first = body.split(/\r\n|\r|\n/).find((l) => l.trim() !== "");
		return { ok: first !== undefined, evidence: first === undefined ? "the file is empty" : `first line: ${clip(first, 80)}` };
	});

const jsonOf = (body: string): unknown => {
	try {
		return JSON.parse(body);
	} catch {
		return undefined;
	}
};

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

export const ardFinding = (f: FetchedFile | null): Finding =>
	fileFinding("ard-file", f, (body) => {
		const data = jsonOf(body);
		const ok = isObject(data) || Array.isArray(data);
		return { ok, evidence: ok ? `valid JSON, ${isObject(data) ? `keys: ${Object.keys(data).slice(0, 6).join(", ")}` : `${(data as unknown[]).length} entries`}` : "the file is not valid JSON" };
	});

export const mcpFinding = (card: FetchedFile | null, alt: FetchedFile | null): Finding => {
	const judge = (body: string) => {
		const data = jsonOf(body);
		const ok = isObject(data) && (typeof data.name === "string" || typeof data.url === "string");
		return { ok, evidence: ok ? `card name: ${String((data as Record<string, unknown>).name ?? (data as Record<string, unknown>).url)}` : "the file is not a readable card" };
	};
	const results = [fileFinding("mcp-card", card, judge), fileFinding("mcp-card", alt, judge)];
	return results.find((r) => r.status === "pass") ?? results.find((r) => r.status === "could-not-check") ?? results[0];
};

export const pointerFinding = (robots: FetchedFile | null, headers: Record<string, string> | null): Finding => {
	const r = view(robots);
	const line = r.kind === "ok" ? /^\s*agentmap\s*:\s*(\S+)/im.exec(r.body) : null;
	const link = headers === null ? undefined : Object.entries(headers).find(([k, v]) => k.toLowerCase() === "link" && /rel\s*=\s*"?ard\b/i.test(v));
	if (line) return pass("ard-pointer", `robots.txt Agentmap line: ${clip(line[1], 100)}`);
	if (link) return pass("ard-pointer", `Link header: ${clip(link[1], 100)}`);
	const known = (r.kind === "ok" || r.kind === "missing" || r.kind === "wrong") && headers !== null;
	return known ? fail("ard-pointer", "no Agentmap line in robots.txt and no ard Link header on the home page") : unknown("ard-pointer", "robots.txt or the home page headers were not available");
};

export const fileFindings = (files: AuditFiles, homeHeaders: Record<string, string> | null): Finding[] => [
	robotsFinding(files.robots),
	crawlerFinding(files.robots),
	sitemapFinding(files.sitemap, files.robots),
	llmsFinding(files.llms),
	ardFinding(files.ard),
	pointerFinding(files.robots, homeHeaders),
	mcpFinding(files.mcpCard, files.mcpJson),
];
