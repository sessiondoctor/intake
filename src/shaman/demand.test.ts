import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderDemand, summarizeDemand } from "./demand";
import { DAY_MS } from "./limits";
import { LIMIT_HITS_FILE } from "./store";

const NOW = Date.UTC(2026, 11, 20, 9, 0, 0);
const hit = (site: string, email: string, ageDays = 1, over: Record<string, unknown> = {}) => ({ email, consent: true, site, at: NOW - ageDays * DAY_MS, outcome: "limit-hit", limit: "3h", ...over });

describe("summarizeDemand", () => {
	test("counts hits and distinct emails per site, most hits first, then by name", () => {
		const rows = [hit("b.example", "x@p.example"), hit("a.example", "x@p.example"), hit("b.example", "x@p.example"), hit("b.example", "y@p.example"), hit("c.example", "z@p.example")];
		expect(summarizeDemand(rows, NOW)).toEqual([
			{ site: "b.example", hits: 3, emails: 2 },
			{ site: "a.example", hits: 1, emails: 1 },
			{ site: "c.example", hits: 1, emails: 1 },
		]);
	});
	test("an email counts once however it is written", () => {
		expect(summarizeDemand([hit("a.example", "Owner@P.example"), hit("a.example", " owner@p.example ")], NOW)).toEqual([{ site: "a.example", hits: 2, emails: 1 }]);
	});
	test("only hits inside the window count, and the window is a setting", () => {
		const rows = [hit("a.example", "x@p.example", 1), hit("a.example", "y@p.example", 8), hit("a.example", "z@p.example", 29)];
		expect(summarizeDemand(rows, NOW, 7 * DAY_MS)).toEqual([{ site: "a.example", hits: 1, emails: 1 }]);
		expect(summarizeDemand(rows, NOW)).toEqual([{ site: "a.example", hits: 3, emails: 3 }]);
		expect(summarizeDemand([hit("a.example", "x@p.example", 31)], NOW)).toEqual([]);
	});
	test("a hit without an email counts as a hit and as nobody", () => {
		const { email: _email, ...row } = hit("a.example", "x@p.example");
		expect(summarizeDemand([row, hit("a.example", "x@p.example")], NOW)).toEqual([{ site: "a.example", hits: 2, emails: 1 }]);
	});
	test("rows that are not limit hits, or are damaged, are ignored", () => {
		const rows = [hit("a.example", "x@p.example", 1, { outcome: "served" }), hit("a.example", "x@p.example", 1, { email: 5 }), hit("a.example", "x@p.example", 1, { site: null }), null, 4, "x", {}, hit("a.example", "x@p.example")];
		expect(summarizeDemand(rows, NOW)).toEqual([{ site: "a.example", hits: 1, emails: 1 }]);
		expect(summarizeDemand([], NOW)).toEqual([]);
	});
});

describe("renderDemand", () => {
	test("one tab separated line per site, and never an email", () => {
		const text = renderDemand(summarizeDemand([hit("a.example", "secret@p.example"), hit("a.example", "other@p.example")], NOW), 30);
		expect(text).toBe("limit hits in the last 30 days (site, hits, distinct emails)\na.example\t2\t2");
		expect(text).not.toContain("@");
	});
	test("an empty window says so", () => {
		expect(renderDemand([], 7)).toBe("no limit hits in the last 7 days");
	});
});

describe("bun run shaman:demand", () => {
	let dir: string;
	beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), "shaman-demand-"))));
	afterEach(() => rmSync(dir, { recursive: true, force: true }));
	const run = async (...args: string[]) => {
		const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "scripts", "shaman-demand.ts"), ...args], { stdout: "pipe", stderr: "pipe", env: { ...process.env, DATA_DIR: dir } });
		const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
		return { out, err, code: await proc.exited };
	};
	test("prints counts per site from DATA_DIR, no emails, and leaves the file as it was", async () => {
		const now = Date.now();
		const line = (site: string, email: string) => JSON.stringify({ email, consent: true, site, at: now - 1000, outcome: "limit-hit", limit: "7d" }) + "\n";
		appendFileSync(join(dir, LIMIT_HITS_FILE), line("a.example", "one@p.example") + line("a.example", "two@p.example") + line("b.example", "one@p.example"));
		const before = readFileSync(join(dir, LIMIT_HITS_FILE), "utf8");
		const r = await run();
		expect(r.code).toBe(0);
		expect(r.out.trim().split("\n")).toEqual(["limit hits in the last 30 days (site, hits, distinct emails)", "a.example\t2\t2", "b.example\t1\t1"]);
		expect(r.out + r.err).not.toContain("@");
		expect(readFileSync(join(dir, LIMIT_HITS_FILE), "utf8")).toBe(before);
	});
	test("a missing file is an empty summary, --days narrows it, and a bad --days is refused", async () => {
		expect((await run()).out.trim()).toBe("no limit hits in the last 30 days");
		appendFileSync(join(dir, LIMIT_HITS_FILE), JSON.stringify({ email: "a@p.example", consent: true, site: "a.example", at: Date.now() - 3 * DAY_MS, outcome: "limit-hit", limit: "3h" }) + "\n");
		expect((await run("--days", "2")).out.trim()).toBe("no limit hits in the last 2 days");
		expect((await run("--days", "5")).out).toContain("a.example\t1\t1");
		const bad = await run("--days", "abc");
		expect([bad.code, bad.err.trim()]).toEqual([1, "--days must be a number above 0"]);
	});
});
