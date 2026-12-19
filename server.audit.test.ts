import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { goodSite, localSite } from "./test-support/site";
import type { LocalSite } from "./test-support/site";
import { startServer } from "./server";
import { DAY_MS, HOUR_MS } from "./src/shaman/limits";
import { LIMIT_HITS_FILE, REPORTS_FILE, REQUESTS_FILE } from "./src/shaman/store";

const T0 = Date.UTC(2026, 11, 20, 9, 0, 0);
let dir: string;
let clock: number;
let server: ReturnType<typeof startServer>;
const sites: LocalSite[] = [];
const servers: ReturnType<typeof startServer>[] = [];

const bootWith = (over: Partial<Parameters<typeof startServer>[0]> = {}) => {
	const s = startServer({ port: 0, dataDir: dir, now: () => clock, ...over });
	servers.push(s);
	return s;
};
const audit = (body: unknown, srv = server, headers: Record<string, string> = { "content-type": "application/json" }) =>
	fetch(`http://localhost:${srv.port}/audit`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers });
const start = (answers: Parameters<typeof localSite>[0] = goodSite()): LocalSite => {
	const s = localSite(answers);
	sites.push(s);
	return s;
};
const ask = (s: LocalSite, over: Record<string, unknown> = {}) => ({ url: `http://${s.host}/`, email: "Owner@Person.example", consent: true, ...over });
const read = (name: string): string => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : "");
const rows = (name: string) => read(name).split("\n").filter((l) => l !== "").map((l) => JSON.parse(l));

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "intake-audit-"));
	clock = T0;
	process.env.SCAN_ALLOW_LOOPBACK = "1";
	server = bootWith();
});
afterEach(() => {
	servers.splice(0).forEach((s) => s.stop());
	sites.splice(0).forEach((s) => s.stop());
	delete process.env.SCAN_ALLOW_LOOPBACK;
	delete process.env.AUDIT_CACHE_SECONDS;
	rmSync(dir, { recursive: true, force: true });
});

describe("POST /audit", () => {
	test("returns the report, then the same report from the cache with its age", async () => {
		const s = start();
		const first = await audit(ask(s));
		expect(first.status).toBe(200);
		const a = await first.json();
		expect(Object.keys(a).sort()).toEqual(["ageSeconds", "cached", "nextAllowedAt", "report"]);
		expect(a).toMatchObject({ cached: false, ageSeconds: 0, nextAllowedAt: new Date(T0 + 3 * HOUR_MS).toISOString() });
		expect(a.report.site).toBe(s.host);
		expect(a.report.takenAt).toBe(new Date(T0).toISOString());
		expect(a.report.findings.every((f: { status: string }) => f.status === "pass")).toBe(true);
		clock = T0 + 90 * 1000;
		const b = await (await audit(ask(s, { email: "other@person.example" }))).json();
		expect(b).toMatchObject({ cached: true, ageSeconds: 90 });
		expect(b.report).toEqual(a.report);
		expect(s.hits.filter((h) => h === "/").length).toBe(1);
	});
	test("the email goes to the requests file only, lowercased, with consent, site and time; never into the cache or the answer", async () => {
		const s = start();
		const text = await (await audit(ask(s))).text();
		await audit(ask(s, { email: "second@person.example" }));
		expect(text.toLowerCase()).not.toContain("person.example");
		expect(read(REPORTS_FILE).toLowerCase()).not.toContain("person.example");
		expect(rows(REPORTS_FILE).length).toBe(1);
		expect(rows(REQUESTS_FILE)).toEqual([
			{ email: "owner@person.example", consent: true, site: s.host, at: T0 },
			{ email: "second@person.example", consent: true, site: s.host, at: T0 },
		]);
	});
	test("a plain site name is accepted and only its host is used", async () => {
		const s = start();
		const res = await audit(ask(s, { url: `HTTP://${s.host.toUpperCase()}/some/page?x=1#y` }));
		expect((await res.json()).report.site).toBe(s.host);
		expect(s.hits).not.toContain("/some/page");
	});
	test("bad input is 400 and nothing is fetched or stored", async () => {
		const s = start();
		const bad: Record<string, unknown>[] = [
			ask(s, { consent: false }),
			ask(s, { consent: "true" }),
			ask(s, { consent: undefined }),
			ask(s, { email: "nope" }),
			ask(s, { email: "" }),
			ask(s, { email: undefined }),
			ask(s, { email: 5 }),
			ask(s, { url: "" }),
			ask(s, { url: 5 }),
			ask(s, { url: "ftp://example.com/" }),
			ask(s, { url: "http://169.254.169.254/" }),
			ask(s, { url: "http://10.0.0.1/" }),
			ask(s, { url: "http://example.com:8080/" }),
			{},
		];
		for (const body of bad) {
			const label = JSON.stringify(body).slice(0, 60);
			expect([label, (await audit(body, bootWith())).status]).toEqual([label, 400]);
		}
		expect((await audit("not json")).status).toBe(400);
		expect(s.hits).toEqual([]);
		expect(read(REPORTS_FILE) + read(REQUESTS_FILE)).toBe("");
	});
	test("without the test option, address literals, dotless names, loopback and ports are 400 and nothing is fetched", async () => {
		delete process.env.SCAN_ALLOW_LOOPBACK;
		const s = start();
		for (const url of ["intranet", "http://8.8.8.8/", "http://[2606:4700::1111]/", `http://${s.host}/`, "localhost", "http://2130706433/"]) {
			const res = await audit(ask(s, { url }), bootWith());
			expect([url, res.status]).toEqual([url, 400]);
		}
		expect(s.hits).toEqual([]);
	});
	test("the request cannot switch loopback on", async () => {
		delete process.env.SCAN_ALLOW_LOOPBACK;
		const s = start();
		const res = await audit({ ...ask(s), allowLoopback: true, opts: { allowLoopback: true } });
		expect(res.status).toBe(400);
		expect(s.hits).toEqual([]);
	});
	test("a site that cannot be reached is 422 with a plain message, and is not stored", async () => {
		const gone = localSite({});
		const body = ask(gone);
		gone.stop();
		const res = await audit(body);
		expect(res.status).toBe(422);
		expect(await res.json()).toEqual({ error: "Could not reach that site." });
		expect(read(REPORTS_FILE) + read(REQUESTS_FILE)).toBe("");
	});
	test("content type, method, origin and body size are checked", async () => {
		const s = start();
		const good = JSON.stringify(ask(s));
		expect((await audit(good, server, { "content-type": "text/plain" })).status).toBe(415);
		expect((await audit(good, server, { "content-type": "application/json", origin: "http://evil.example" })).status).toBe(403);
		expect((await fetch(`http://localhost:${server.port}/audit`)).status).toBe(405);
		expect((await audit(JSON.stringify({ ...ask(s), pad: "x".repeat(25000) }))).status).toBe(413);
	});
	test("the client limiter answers 429 after 10 requests in a minute", async () => {
		const statuses: number[] = [];
		for (let i = 0; i < 12; i++) statuses.push((await audit({})).status);
		expect(statuses).toEqual([400, 400, 400, 400, 400, 400, 400, 400, 400, 400, 429, 429]);
		expect((await audit({})).headers.get("retry-after")).toBe("60");
	});
});

describe("per-site limits through the route", () => {
	test("inside 3 hours after the cache ran out: 429 with the next allowed time, no fetch, no request record", async () => {
		const s = start();
		server = bootWith({ auditCacheMs: 60 * 1000 });
		await audit(ask(s), server);
		clock = T0 + 10 * 60 * 1000;
		const res = await audit(ask(s, { email: "late@person.example" }), server);
		expect(res.status).toBe(429);
		const body = await res.json();
		expect(body.nextAllowedAt).toBe(new Date(T0 + 3 * HOUR_MS).toISOString());
		expect(body.error).toContain(body.nextAllowedAt);
		expect(res.headers.get("retry-after")).toBe(String((3 * HOUR_MS - 10 * 60 * 1000) / 1000));
		expect(s.hits.filter((h) => h === "/").length).toBe(1);
		expect(rows(REQUESTS_FILE).length).toBe(1);
		clock = T0 + 3 * HOUR_MS;
		expect((await (await audit(ask(s), server)).json()).cached).toBe(false);
	});
	test("a refused request is recorded as a limit hit with the email, consent, site, time and the limit; a served or cached one is not", async () => {
		const s = start();
		server = bootWith({ auditCacheMs: 60 * 1000 });
		await audit(ask(s), server);
		clock = T0 + 30 * 1000;
		await audit(ask(s), server);
		expect(read(LIMIT_HITS_FILE)).toBe("");
		clock = T0 + 10 * 60 * 1000;
		expect((await audit(ask(s, { email: "Late@Person.example" }), server)).status).toBe(429);
		expect(rows(LIMIT_HITS_FILE)).toEqual([{ email: "late@person.example", consent: true, site: s.host, at: clock, outcome: "limit-hit", limit: "3h" }]);
		expect(rows(REQUESTS_FILE).length).toBe(2);
	});
	test("a limit hit is recorded only when the email and consent were valid, and not for the client limiter", async () => {
		const s = start();
		server = bootWith({ auditCacheMs: 60 * 1000 });
		await audit(ask(s), server);
		clock = T0 + 10 * 60 * 1000;
		for (const over of [{ consent: false }, { consent: "true" }, { email: "nope" }, { email: undefined }]) expect([JSON.stringify(over), (await audit(ask(s, over), server)).status]).toEqual([JSON.stringify(over), 400]);
		expect(read(LIMIT_HITS_FILE)).toBe("");
		const limited = bootWith();
		for (let i = 0; i < 10; i++) await audit({}, limited);
		expect((await audit(ask(s), limited)).status).toBe(429);
		expect(read(LIMIT_HITS_FILE)).toBe("");
	});
	test("the week limit is named 7d", async () => {
		const s = start();
		for (let i = 0; i < 7; i++) {
			clock = T0 + i * 3 * HOUR_MS;
			await audit(ask(s), bootWith({ auditCacheMs: 1000 }));
		}
		clock = T0 + 7 * 3 * HOUR_MS;
		expect((await audit(ask(s), bootWith({ auditCacheMs: 1000 }))).status).toBe(429);
		expect(rows(LIMIT_HITS_FILE).map((r) => r.limit)).toEqual(["7d"]);
	});
	test("seven fresh runs a week, the eighth is 429 until the first is 7 days old", async () => {
		const s = start();
		server = bootWith({ auditCacheMs: 1000 });
		for (let i = 0; i < 7; i++) {
			clock = T0 + i * 3 * HOUR_MS;
			expect([i, (await audit(ask(s), bootWith({ auditCacheMs: 1000 }))).status]).toEqual([i, 200]);
		}
		clock = T0 + 7 * 3 * HOUR_MS;
		const res = await audit(ask(s), bootWith({ auditCacheMs: 1000 }));
		expect(res.status).toBe(429);
		expect((await res.json()).nextAllowedAt).toBe(new Date(T0 + 7 * DAY_MS).toISOString());
	});
	test("AUDIT_CACHE_SECONDS sets the cache lifetime", async () => {
		process.env.AUDIT_CACHE_SECONDS = "0";
		const s = start();
		const srv = bootWith();
		await audit(ask(s), srv);
		expect((await audit(ask(s), srv)).status).toBe(429);
	});
});

describe("robots.txt for Site Shaman", () => {
	test("a site that asks Site Shaman to stay away gets a plain 422, only robots.txt is fetched, and nothing is stored or counted", async () => {
		const s = start({ ...goodSite(), "/robots.txt": { body: "User-agent: SessionDoctorSiteShaman\nDisallow: /\n", type: "text/plain" } });
		const res = await audit(ask(s));
		expect(res.status).toBe(422);
		expect((await res.json()).error).toContain("asks Site Shaman not to audit it");
		expect(s.hits).toEqual(["/robots.txt"]);
		expect(read(REPORTS_FILE) + read(REQUESTS_FILE) + read(LIMIT_HITS_FILE)).toBe("");
	});
});

describe("scan slots", () => {
	test("a failure after the fetch (the data file is full) gives the slot back every time", async () => {
		const many = Array.from({ length: 7 }, () => start());
		const srv = bootWith({ maxFileBytes: 10 });
		const statuses: number[] = [];
		for (const s of many) statuses.push((await audit(ask(s), srv)).status);
		// a leaked slot would turn the fifth failure into a 503
		expect(statuses).toEqual([200, 507, 507, 507, 507, 507, 507]);
	});
	test("failed fetches give the slot back too", async () => {
		const ok = start();
		const dead = Array.from({ length: 6 }, () => localSite({}));
		const bodies = dead.map((d) => ask(d));
		dead.forEach((d) => d.stop());
		const srv = bootWith();
		const statuses: number[] = [];
		for (const b of bodies) statuses.push((await audit(b, srv)).status);
		expect(statuses).toEqual([422, 422, 422, 422, 422, 422]);
		expect((await audit(ask(ok), srv)).status).toBe(200);
	});
	test("at most 4 runs at once, the extra audit gets 503, and the count returns to zero", async () => {
		const slow = Array.from({ length: 5 }, () => start({ ...goodSite(), "/": { ...goodSite()["/"], delayMs: 500 } }));
		const srv = bootWith();
		const statuses = (await Promise.all(slow.map((s) => audit(ask(s), srv)))).map((r) => r.status).sort();
		expect(statuses).toEqual([200, 200, 200, 200, 503]);
		const retry = slow.find((s) => rows(REPORTS_FILE).every((r) => r.site !== s.host));
		expect((await audit(ask(retry!), srv)).status).toBe(200);
	});
	test("a cache hit or a shared run needs no slot, even when the scanner is full", async () => {
		const s = start({ ...goodSite(), "/": { ...goodSite()["/"], delayMs: 400 } });
		const others = Array.from({ length: 3 }, () => start({ ...goodSite(), "/": { ...goodSite()["/"], delayMs: 400 } }));
		const srv = bootWith();
		const all = await Promise.all([s, ...others, s, s].map((x) => audit(ask(x), srv)));
		expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
		expect(s.hits.filter((h) => h === "/").length).toBe(1);
	});
});

describe("retention", () => {
	const old = (n: number) => JSON.stringify({ at: T0 - n * DAY_MS, email: "old@person.example", site: "x.example", consent: true, report: {} }) + "\n";
	test("old rows go when the server starts", () => {
		writeFileSync(join(dir, REQUESTS_FILE), old(40) + old(1));
		writeFileSync(join(dir, REPORTS_FILE), old(31) + old(2));
		bootWith();
		expect([rows(REQUESTS_FILE).length, rows(REPORTS_FILE).length]).toEqual([1, 1]);
	});
	test("limit hits older than 30 days go at start and on the timer", async () => {
		writeFileSync(join(dir, LIMIT_HITS_FILE), old(40) + old(1));
		bootWith();
		expect(rows(LIMIT_HITS_FILE).length).toBe(1);
		bootWith({ auditPurgeMs: 40 });
		writeFileSync(join(dir, LIMIT_HITS_FILE), old(45) + old(2));
		await Bun.sleep(300);
		expect(rows(LIMIT_HITS_FILE).length).toBe(1);
	});
	test("and again on the timer", async () => {
		bootWith({ auditPurgeMs: 40 });
		writeFileSync(join(dir, REQUESTS_FILE), old(40) + old(1));
		await Bun.sleep(300);
		expect(rows(REQUESTS_FILE).length).toBe(1);
	});
});
