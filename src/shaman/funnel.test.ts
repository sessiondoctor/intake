import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fail, pass } from "../audit/finding";
import type { AuditReport } from "../audit/types";
import type { Mail } from "../mail";
import { DEFAULT_DAILY_MAX, MAIL_FILE, createFunnel, dailyMaxFrom } from "./funnel";
import type { ClaimRow, FreeRow, FunnelOptions } from "./funnel";
import { DAY_MS, checksLeft } from "./limits";
import { CODES_FILE, STOPPED_FILE, stopCodes, whoIs } from "./stops";
import { readRows } from "./store";
import { renderWeek, summarizeWeek } from "./week";

const T0 = Date.UTC(2026, 11, 20, 9, 0, 0);
const A = "a@person.example";
const OWNER = "hello@sessiondoctor.com";
let dir: string;
let clock: number;
let sent: Mail[];
let logs: string[];
let broken: boolean;
const stopFile = (): string => join(dir, "app", "unsubscribes.txt");

const report = (site = "one.example", failed = true): AuditReport => ({ site, takenAt: new Date(clock).toISOString(), findings: [failed ? fail("sitemap", "x") : pass("sitemap", "x")], notChecked: [] });
const make = (over: Partial<FunnelOptions> = {}) =>
	createFunnel({
		dataDir: dir,
		now: () => clock,
		append: (name, row) => appendFileSync(join(dir, name), JSON.stringify(row) + "\n"),
		mailer: async (mail) => {
			await Bun.sleep(1);
			if (broken) throw new Error("mail send failed: HTTP 500");
			sent.push(mail);
		},
		stopFile: stopFile(),
		log: (line) => void logs.push(line),
		...over,
	});
const visitors = (): string[] => sent.filter((m) => m.to !== OWNER).map((m) => `${m.to} ${m.subject}`);
const codeOf = (m: Mail): string => /\?ref=([a-f0-9]{32})/.exec(m.text)![1];
const stop = (code: string): void => appendFileSync(stopFile(), `${code},${new Date(clock).toISOString()}\n`);

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "shaman-funnel-"));
	mkdirSync(join(dir, "app"));
	clock = T0;
	sent = [];
	logs = [];
	broken = false;
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("the report mail", () => {
	test("goes to the address and a note goes to the owner", async () => {
		expect(await make().sendReport(A, report())).toBe(true);
		expect(sent.map((m) => [m.to, m.subject])).toEqual([[A, "Your Site Shaman report for one.example"], [OWNER, "Site Shaman lead: one.example"]]);
		expect(logs).toEqual([]);
	});
	test("one for each address and website in 24 hours, also after a restart; the answer stays the same", async () => {
		const f = make();
		await f.sendReport(A, report());
		expect([await f.sendReport(A, report()), await make().sendReport(A, report())]).toEqual([true, true]);
		expect(visitors().length).toBe(1);
		await f.sendReport("b@person.example", report());
		expect(visitors().length).toBe(2);
		clock = T0 + DAY_MS;
		await f.sendReport(A, report());
		expect(visitors().length).toBe(3);
	});
	test("two requests at the same moment send one mail", async () => {
		const f = make();
		expect(await Promise.all([f.sendReport(A, report()), f.sendReport(A, report())])).toEqual([true, true]);
		expect(visitors().length).toBe(1);
	});
	test("three for each address in 24 hours", async () => {
		const f = make();
		for (const s of ["1.example", "2.example", "3.example", "4.example"]) expect(await f.sendReport(A, report(s))).toBe(true);
		expect(visitors().length).toBe(3);
	});
	test("the daily total counts every mail and then says that nothing was sent", async () => {
		const f = make({ dailyMax: 5 });
		expect(await f.sendReport("a@p.example", report())).toBe(true);
		expect(await f.sendReport("b@p.example", report())).toBe(true);
		expect(await f.sendReport("c@p.example", report())).toBe(false);
		expect(sent.length).toBe(4);
		clock = T0 + DAY_MS;
		expect(await f.sendReport("c@p.example", report())).toBe(true);
	});
	test("a failed send is false, names no address in the log, and can be tried again", async () => {
		const f = make();
		broken = true;
		expect(await f.sendReport(A, report())).toBe(false);
		expect(logs).toEqual(["report mail failed: mail send failed: HTTP 500"]);
		broken = false;
		expect(await f.sendReport(A, report())).toBe(true);
		expect(visitors().length).toBe(1);
	});
	test("a note that fails does not change the answer", async () => {
		const f = make({
			mailer: async (m) => {
				if (m.to === OWNER) throw "down";
				sent.push(m);
			},
		});
		expect(await f.sendReport(A, report())).toBe(true);
		expect(logs).toEqual(["note mail failed: unknown error"]);
	});
	test("mail off is false and writes nothing", async () => {
		const f = make({ mailer: null });
		expect([await f.sendReport(A, report()), await f.followUp()]).toEqual([false, 0]);
		expect(readRows(dir, MAIL_FILE)).toEqual([]);
	});
});

describe("the stop list", () => {
	test("a stopped address gets no more mail, also for another website and under a later code; the answer stays the same", async () => {
		const f = make();
		await f.sendReport(A, report());
		stop(codeOf(sent[0]));
		clock = T0 + 2 * DAY_MS;
		expect(await f.sendReport(A.toUpperCase().toLowerCase(), report("two.example"))).toBe(true);
		clock = T0 + 8 * DAY_MS;
		expect(await f.followUp()).toBe(0);
		expect(visitors().length).toBe(1);
	});
	test("the stop outlives the 30 days of the request, kept as a hash only", async () => {
		const f = make();
		await f.sendReport(A, report());
		clock = T0 + 40 * DAY_MS;
		stop(codeOf(sent[0]));
		f.purge();
		expect(readRows(dir, MAIL_FILE)).toEqual([]);
		clock = T0 + 200 * DAY_MS;
		make().purge();
		expect(readRows(dir, CODES_FILE)).toEqual([]);
		expect(readRows(dir, STOPPED_FILE)).toEqual([{ who: whoIs(A), at: T0 + 40 * DAY_MS }]);
		expect(readFileSync(join(dir, STOPPED_FILE), "utf8") + readFileSync(join(dir, CODES_FILE), "utf8")).not.toContain("person.example");
		expect(await make().sendReport(A, report())).toBe(true);
		expect(visitors().length).toBe(1);
	});
	test("a list that cannot be read stops all mail", async () => {
		for (const file of [undefined, join(dir, "missing", "unsubscribes.txt")]) expect(await make({ stopFile: file }).sendReport(A, report())).toBe(false);
		expect(sent).toEqual([]);
		expect(logs).toEqual(Array(2).fill("no mail sent: the unsubscribe list cannot be read"));
	});
	test("reads the lines of the unsubscribe page and skips others", () => {
		expect(stopCodes("abcdefgh,2026-12-20T09:00:00.000Z\nbad\nshort,x\nijklmnop,2026-12-20T09:00:00.000Z\n")).toEqual(["abcdefgh", "ijklmnop"]);
	});
});

describe("the follow-up", () => {
	const subject = "How did your agent do with one.example?";
	test("goes once, 7 days after the report, with the same stop code", async () => {
		const f = make();
		await f.sendReport(A, report());
		clock = T0 + 7 * DAY_MS - 1;
		expect(await f.followUp()).toBe(0);
		clock = T0 + 7 * DAY_MS;
		expect(await f.followUp()).toBe(1);
		expect([await f.followUp(), await make().followUp()]).toEqual([0, 0]);
		expect(visitors()).toEqual([`${A} Your Site Shaman report for one.example`, `${A} ${subject}`]);
		expect(codeOf(sent[2])).toBe(codeOf(sent[0]));
	});
	test("two reports for one website get one follow-up", async () => {
		const f = make();
		await f.sendReport(A, report());
		clock = T0 + DAY_MS;
		await f.sendReport(A, report());
		for (const day of [7, 8, 9]) {
			clock = T0 + day * DAY_MS;
			await f.followUp();
		}
		expect(visitors().filter((v) => v.endsWith(subject)).length).toBe(1);
	});
	test("not when nothing had failed, and not when it is a week late", async () => {
		const f = make();
		await f.sendReport(A, report("good.example", false));
		clock = T0 + 7 * DAY_MS;
		expect(await f.followUp()).toBe(0);
		await f.sendReport(A, report());
		clock += 14 * DAY_MS;
		expect(await f.followUp()).toBe(0);
	});
	test("a failed one is tried again, one at the daily total waits, and two runs at once do not double it", async () => {
		const f = make({ dailyMax: 2 });
		await f.sendReport(A, report());
		clock = T0 + 7 * DAY_MS;
		broken = true;
		expect(await f.followUp()).toBe(0);
		broken = false;
		await f.sendReport("b@person.example", report());
		expect(await f.followUp()).toBe(0);
		clock += DAY_MS;
		expect(await Promise.all([f.followUp(), f.followUp()])).toEqual([1, 0]);
	});
	test("a crash after the claim never leads to a second mail", async () => {
		const f = make();
		await f.sendReport(A, report());
		clock = T0 + 7 * DAY_MS;
		const row = readRows<ClaimRow>(dir, MAIL_FILE)[0];
		appendFileSync(join(dir, MAIL_FILE), JSON.stringify({ ...row, id: "crashed", at: clock, kind: "follow-up" }) + "\n");
		expect(await make().followUp()).toBe(0);
	});
	test("a list that breaks holds it back", async () => {
		const f = make();
		await f.sendReport(A, report());
		clock = T0 + 7 * DAY_MS;
		expect(await make({ stopFile: undefined }).followUp()).toBe(0);
	});
});

describe("counts and settings", () => {
	test("checks left in the week, never below zero", () => {
		const day = (n: number): number => T0 - n * DAY_MS;
		expect(checksLeft([], T0)).toEqual({ left: 7, max: 7 });
		expect(checksLeft([day(1), day(6), day(7)], T0)).toEqual({ left: 5, max: 7 });
		expect(checksLeft(Array(9).fill(day(1)), T0)).toEqual({ left: 0, max: 7 });
	});
	test("the week has checks, reports, follow-ups and stops, without failed sends", async () => {
		const f = make();
		await f.sendReport(A, report());
		broken = true;
		await f.sendReport("b@person.example", report());
		const mail = readRows<ClaimRow | FreeRow>(dir, MAIL_FILE);
		const week = summarizeWeek([{ site: "x", at: T0, report: report() }, { site: "x", at: T0 - 8 * DAY_MS, report: report() }], mail, [{ who: "h", at: T0 }], T0);
		expect(week).toEqual({ checks: 1, fullReports: 1, followUps: 0, stops: 1 });
		expect(renderWeek(week, 7)).toBe("Site Shaman, last 7 days\nchecks\t1\nfull reports sent\t1\nfollow-ups sent\t0\nstops\t1");
	});
	test("the script prints counts only and refuses a bad --days", async () => {
		await make().sendReport(A, report());
		const run = async (...args: string[]) => {
			const p = Bun.spawn([process.execPath, join(import.meta.dir, "..", "..", "scripts", "shaman-week.ts"), "--data", dir, ...args], { stdout: "pipe", stderr: "pipe" });
			const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
			return { out, err, code: await p.exited };
		};
		const good = await run("--days", "100000");
		expect(good.code).toBe(0);
		expect(good.out).toContain("full reports sent\t1");
		expect(good.out + good.err).not.toContain("@");
		expect((await run("--days", "0")).code).toBe(1);
	});
	test("the daily total from the environment", () => {
		expect(["20", "0", "", undefined, "x", "-1", "1.5"].map(dailyMaxFrom)).toEqual([20, 0, ...Array(5).fill(DEFAULT_DAILY_MAX)]);
	});
});
