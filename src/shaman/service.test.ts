import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { goodSite, localSite } from "../../test-support/site";
import type { LocalSite } from "../../test-support/site";
import { runAudit } from "./fetch";
import { DAY_MS, HOUR_MS } from "./limits";
import { createAuditService, limitMessage } from "./service";
import type { Guard, Outcome, ServiceOptions } from "./service";
import { normalizeSite } from "./site";
import type { Site } from "./site";
import { CONSENT_LINE, LIMIT_HITS_FILE, REPORTS_FILE, REQUESTS_FILE, readRows } from "./store";

const T0 = Date.UTC(2026, 11, 20, 9, 0, 0);
const sites: LocalSite[] = [];
let dir: string;
let clock: number;

const start = (answers: Parameters<typeof localSite>[0] = goodSite()): LocalSite => {
	const s = localSite(answers);
	sites.push(s);
	return s;
};
const siteOf = (s: LocalSite): Site => {
	const n = normalizeSite(`http://${s.host}/`, true);
	if (!n.ok) throw new Error(n.reason);
	return n;
};
const make = (over: Partial<ServiceOptions> = {}) =>
	createAuditService({
		dataDir: dir,
		now: () => clock,
		cacheMs: 15 * 60 * 1000,
		run: (site, takenAt) => runAudit(site, takenAt, { allowLoopback: true }),
		append: (name, row) => appendFileSync(join(dir, name), JSON.stringify(row) + "\n"),
		...over,
	});
const open: Guard = (work) => work();
const homeHits = (s: LocalSite): number => s.hits.filter((h) => h === "/").length;
const kind = (o: Outcome): string => o.kind;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "shaman-service-"));
	clock = T0;
});
afterEach(() => {
	sites.splice(0).forEach((s) => s.stop());
	rmSync(dir, { recursive: true, force: true });
});

describe("cache", () => {
	test("a second request inside 15 minutes is a cache hit with its age, and no fetch happens", async () => {
		const s = start();
		const svc = make();
		const first = await svc.request(siteOf(s), open);
		expect(first).toMatchObject({ kind: "report", cached: false, ageSeconds: 0 });
		const hits = s.hits.length;
		clock = T0 + 5 * 60 * 1000 + 400;
		const second = await svc.request(siteOf(s), open);
		expect(second).toMatchObject({ kind: "report", cached: true, ageSeconds: 300 });
		if (first.kind !== "report" || second.kind !== "report") throw new Error("no report");
		expect(second.report).toEqual(first.report);
		expect(s.hits.length).toBe(hits);
	});
	test("the cache runs out at its lifetime, and the cache lifetime is a setting", async () => {
		const s = start();
		const svc = make({ cacheMs: 1000 });
		await svc.request(siteOf(s), open);
		clock = T0 + 999;
		expect((await svc.request(siteOf(s), open)) as { cached: boolean }).toMatchObject({ cached: true });
		clock = T0 + 1000;
		expect(await svc.request(siteOf(s), open)).toMatchObject({ kind: "limited" });
	});
	test("a cache hit does not use a limit: any number of hits, then the first limit still stands", async () => {
		const s = start();
		const svc = make();
		await svc.request(siteOf(s), open);
		for (let i = 1; i <= 10; i++) {
			clock = T0 + i * 60 * 1000;
			expect(await svc.request(siteOf(s), open)).toMatchObject({ kind: "report", cached: true });
		}
		expect(homeHits(s)).toBe(1);
	});
	test("sites are separate", async () => {
		const a = start();
		const b = start();
		const svc = make();
		await svc.request(siteOf(a), open);
		expect(await svc.request(siteOf(b), open)).toMatchObject({ cached: false });
	});
	test("the stored report holds public data only", async () => {
		const s = start();
		const svc = make();
		await svc.request(siteOf(s), open);
		svc.record("owner@person.example", s.host);
		const reports = readFileSync(join(dir, REPORTS_FILE), "utf8");
		expect(reports).not.toContain("person.example");
		expect(Object.keys(JSON.parse(reports))).toEqual(["site", "at", "report"]);
	});
});

describe("limits", () => {
	test("after a fresh run and an expired cache, a new run waits 3 hours, with the time named", async () => {
		const s = start();
		const svc = make();
		const first = await svc.request(siteOf(s), open);
		expect(first).toMatchObject({ kind: "report", nextAllowedAt: new Date(T0 + 3 * HOUR_MS).toISOString() });
		clock = T0 + 20 * 60 * 1000;
		const second = await svc.request(siteOf(s), open);
		const next = new Date(T0 + 3 * HOUR_MS).toISOString();
		expect(second).toEqual({ kind: "limited", nextAllowedAt: next, message: limitMessage(s.host, next), limit: "3h" });
		expect(homeHits(s)).toBe(1);
		clock = T0 + 3 * HOUR_MS - 1;
		expect(kind(await svc.request(siteOf(s), open))).toBe("limited");
		clock = T0 + 3 * HOUR_MS;
		expect(await svc.request(siteOf(s), open)).toMatchObject({ kind: "report", cached: false });
		expect(homeHits(s)).toBe(2);
	});
	test("seven fresh runs in 7 days, the eighth waits until the first leaves the window", async () => {
		const s = start();
		const svc = make();
		for (let i = 0; i < 7; i++) {
			clock = T0 + i * 3 * HOUR_MS;
			expect(await svc.request(siteOf(s), open)).toMatchObject({ kind: "report", cached: false });
		}
		clock = T0 + 7 * 3 * HOUR_MS;
		const eighth = await svc.request(siteOf(s), open);
		expect(eighth).toMatchObject({ kind: "limited", nextAllowedAt: new Date(T0 + 7 * DAY_MS).toISOString() });
		clock = T0 + 7 * DAY_MS;
		expect(await svc.request(siteOf(s), open)).toMatchObject({ kind: "report", cached: false });
	});
	test("the limits survive a restart, and so does the cache", async () => {
		const s = start();
		await make().request(siteOf(s), open);
		clock = T0 + 60 * 1000;
		const again = make();
		expect(await again.request(siteOf(s), open)).toMatchObject({ kind: "report", cached: true, ageSeconds: 60 });
		clock = T0 + HOUR_MS;
		expect(kind(await again.request(siteOf(s), open))).toBe("limited");
		expect(homeHits(s)).toBe(1);
	});
	test("a run that failed does not use a limit", async () => {
		const gone = localSite({});
		const site = siteOf(gone);
		gone.stop();
		const svc = make();
		expect(await svc.request(site, open)).toEqual({ kind: "error", error: "Could not reach that site." });
		expect(await svc.request(site, open)).toMatchObject({ kind: "error" });
		expect(readRows(dir, REPORTS_FILE)).toEqual([]);
	});
});

describe("single flight", () => {
	test("requests for one site while a run is in flight share the one run", async () => {
		const s = start({ ...goodSite(), "/": { ...goodSite()["/"], delayMs: 300 } });
		const svc = make();
		const all = await Promise.all(Array.from({ length: 6 }, () => svc.request(siteOf(s), open)));
		expect(homeHits(s)).toBe(1);
		expect(all.filter((o) => o.kind === "report" && !o.cached).length).toBe(1);
		expect(all.filter((o) => o.kind === "report" && o.cached).length).toBe(5);
		expect(readRows(dir, REPORTS_FILE).length).toBe(1);
		const reports = all.map((o) => (o.kind === "report" ? JSON.stringify(o.report) : ""));
		expect(new Set(reports).size).toBe(1);
	});
	test("a failed shared run gives every waiter the same error, and the next request tries again", async () => {
		const s = start({ "/": { body: "x", delayMs: 5000 } });
		const svc = make({ run: (site, takenAt) => runAudit(site, takenAt, { allowLoopback: true, totalMs: 300 }) });
		const all = await Promise.all([svc.request(siteOf(s), open), svc.request(siteOf(s), open), svc.request(siteOf(s), open)]);
		expect(all.map(kind)).toEqual(["error", "error", "error"]);
		expect(homeHits(s)).toBe(1);
		expect(kind(await svc.request(siteOf(s), open))).toBe("error");
		expect(homeHits(s)).toBe(2);
	});
	test("a run shared by several different sites at once runs once per site", async () => {
		const a = start();
		const b = start();
		const svc = make();
		await Promise.all([svc.request(siteOf(a), open), svc.request(siteOf(b), open), svc.request(siteOf(a), open)]);
		expect([homeHits(a), homeHits(b)]).toEqual([1, 1]);
	});
});

describe("guard (slot) behaviour", () => {
	const counting = () => {
		const state = { taken: 0, released: 0 };
		const guard: Guard = async (work) => {
			state.taken++;
			try {
				return await work();
			} finally {
				state.released++;
			}
		};
		return { state, guard };
	};
	test("busy: nothing is fetched or stored, and the next request is not stuck", async () => {
		const s = start();
		const svc = make();
		expect(await svc.request(siteOf(s), async () => "busy")).toEqual({ kind: "busy" });
		expect(s.hits).toEqual([]);
		expect(readRows(dir, REPORTS_FILE)).toEqual([]);
		expect(await svc.request(siteOf(s), open)).toMatchObject({ kind: "report", cached: false });
	});
	test("a cache hit or a shared run never takes a slot", async () => {
		const s = start({ ...goodSite(), "/": { ...goodSite()["/"], delayMs: 200 } });
		const { state, guard } = counting();
		const svc = make();
		await Promise.all([svc.request(siteOf(s), guard), svc.request(siteOf(s), guard)]);
		await svc.request(siteOf(s), guard);
		expect(state).toEqual({ taken: 1, released: 1 });
	});
	test("when storing fails after the fetch, the slot is released, nothing is cached, and a later request works", async () => {
		const s = start();
		const { state, guard } = counting();
		let broken = true;
		const svc = make({
			append: (name, row) => {
				if (broken) throw new Error("disk full");
				appendFileSync(join(dir, name), JSON.stringify(row) + "\n");
			},
		});
		await expect(svc.request(siteOf(s), guard)).rejects.toThrow("disk full");
		expect(state).toEqual({ taken: 1, released: 1 });
		broken = false;
		expect(await svc.request(siteOf(s), guard)).toMatchObject({ kind: "report", cached: false });
		expect(state).toEqual({ taken: 2, released: 2 });
	});
	test("waiters of a run that fails to store also fail, and the flight is cleared", async () => {
		const s = start({ ...goodSite(), "/": { ...goodSite()["/"], delayMs: 150 } });
		const svc = make({ append: () => { throw new Error("disk full"); } });
		const settled = await Promise.allSettled([svc.request(siteOf(s), open), svc.request(siteOf(s), open)]);
		expect(settled.map((r) => r.status)).toEqual(["rejected", "rejected"]);
		expect(homeHits(s)).toBe(1);
	});
});

describe("the report for the email", () => {
	test("is the one the person saw for a day, uses no check, and is never refused by a limit", async () => {
		const s = start();
		const svc = make({ cacheMs: 1000 });
		const first = await svc.request(siteOf(s), open);
		if (first.kind !== "report") throw new Error("no report");
		clock = T0 + HOUR_MS;
		expect(kind(await svc.request(siteOf(s), open))).toBe("limited");
		expect(await svc.full(siteOf(s), open)).toEqual({ kind: "report", report: first.report });
		clock = T0 + DAY_MS - 1;
		await svc.full(siteOf(s), open);
		expect(homeHits(s)).toBe(1);
		expect(svc.checks(s.host)).toEqual({ left: 6, max: 7 });
	});
	test("an older report is replaced by a new check, and without any report one is made", async () => {
		const s = start();
		const svc = make({ cacheMs: 1000 });
		expect(await svc.full(siteOf(s), open)).toMatchObject({ kind: "report", report: { takenAt: new Date(T0).toISOString() } });
		clock = T0 + DAY_MS;
		expect(await svc.full(siteOf(s), open)).toMatchObject({ kind: "report", report: { takenAt: new Date(clock).toISOString() } });
		expect(homeHits(s)).toBe(2);
	});
	test("an old report is used when the limit allows no new check", async () => {
		const s = start();
		const svc = make({ cacheMs: 1000, rules: [{ max: 1, windowMs: 7 * DAY_MS, name: "7d" }] });
		await svc.request(siteOf(s), open);
		clock = T0 + 2 * DAY_MS;
		expect(await svc.full(siteOf(s), open)).toMatchObject({ kind: "report", report: { takenAt: new Date(T0).toISOString() } });
	});
	test("busy and errors pass through", async () => {
		const s = start();
		expect(await make().full(siteOf(s), async () => "busy")).toEqual({ kind: "busy" });
		const gone = localSite({});
		const site = siteOf(gone);
		gone.stop();
		expect(await make().full(site, open)).toEqual({ kind: "error", error: "Could not reach that site." });
	});
});

describe("requests record", () => {
	test("email, consent, site and time, in their own file", async () => {
		const svc = make();
		clock = T0 + 5;
		svc.record("owner@person.example", "harbor.example");
		expect(readRows(dir, REQUESTS_FILE)).toEqual([{ email: "owner@person.example", consent: true, consentVersion: CONSENT_LINE, site: "harbor.example", at: T0 + 5 }]);
		expect(readRows(dir, REPORTS_FILE)).toEqual([]);
	});
});

describe("limit hits record", () => {
	test("a refused request names the limit; site, time and outcome go to their own file, never an email", async () => {
		const svc = make();
		clock = T0 + 5;
		svc.recordLimitHit("harbor.example", "3h");
		expect(readRows(dir, LIMIT_HITS_FILE)).toEqual([{ site: "harbor.example", at: T0 + 5, outcome: "limit-hit", limit: "3h" }]);
		expect(readRows(dir, REQUESTS_FILE)).toEqual([]);
		expect(readRows(dir, REPORTS_FILE)).toEqual([]);
	});
	test("the outcome says which limit decided: 3h inside 3 hours, 7d when the week is full", async () => {
		const s = start();
		const svc = make({ cacheMs: 1000 });
		await svc.request(siteOf(s), open);
		clock = T0 + 60 * 1000;
		expect(await svc.request(siteOf(s), open)).toMatchObject({ kind: "limited", limit: "3h" });
		for (let i = 1; i < 7; i++) {
			clock = T0 + i * 3 * HOUR_MS;
			await svc.request(siteOf(s), open);
		}
		clock = T0 + 6 * 3 * HOUR_MS + 3 * HOUR_MS;
		expect(await svc.request(siteOf(s), open)).toMatchObject({ kind: "limited", limit: "7d" });
	});
});

describe("retention", () => {
	test("purge removes reports and requests older than 30 days, from the files and from the cache and limits", async () => {
		const s = start();
		const svc = make({ cacheMs: 40 * DAY_MS });
		await svc.request(siteOf(s), open);
		svc.record("old@person.example", s.host);
		clock = T0 + 29 * DAY_MS;
		expect(svc.purge()).toEqual({ reports: 0, requests: 0, limitHits: 0 });
		expect(await svc.request(siteOf(s), open)).toMatchObject({ kind: "report", cached: true });
		svc.record("new@person.example", s.host);
		clock = T0 + 31 * DAY_MS;
		expect(svc.purge()).toEqual({ reports: 1, requests: 1, limitHits: 0 });
		expect(readRows(dir, REPORTS_FILE)).toEqual([]);
		expect(readRows<{ email: string }>(dir, REQUESTS_FILE).map((r) => r.email)).toEqual(["new@person.example"]);
		expect(await svc.request(siteOf(s), open)).toMatchObject({ kind: "report", cached: false });
	});
	test("purge removes limit hits older than 30 days, and keeps the rest", () => {
		const svc = make();
		svc.recordLimitHit("old.example", "3h");
		clock = T0 + 29 * DAY_MS;
		svc.recordLimitHit("new.example", "7d");
		expect(svc.purge()).toEqual({ reports: 0, requests: 0, limitHits: 0 });
		clock = T0 + 31 * DAY_MS;
		expect(svc.purge()).toEqual({ reports: 0, requests: 0, limitHits: 1 });
		expect(readRows<{ site: string }>(dir, LIMIT_HITS_FILE).map((r) => r.site)).toEqual(["new.example"]);
	});
	test("a restart does not load rows past retention", async () => {
		const s = start();
		await make({ cacheMs: 40 * DAY_MS }).request(siteOf(s), open);
		clock = T0 + 35 * DAY_MS;
		expect(await make({ cacheMs: 40 * DAY_MS }).request(siteOf(s), open)).toMatchObject({ cached: false });
	});
});
