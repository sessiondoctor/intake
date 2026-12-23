import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { goodSite, localSite } from "./test-support/site";
import type { LocalSite } from "./test-support/site";
import { startServer } from "./server";
import type { MailOptions } from "./server";
import { fileMailer } from "./src/mail";
import { DAY_MS } from "./src/shaman/limits";
import { CONSENT_LINE, REQUESTS_FILE, readRows } from "./src/shaman/store";

const T0 = Date.UTC(2026, 11, 20, 9, 0, 0);
let dir: string;
let clock: number;
let site: LocalSite;
let server: ReturnType<typeof startServer>;
const outbox = (): string => join(dir, "outbox");
const mails = (): string[] => (existsSync(outbox()) ? readdirSync(outbox()).sort().map((f) => readFileSync(join(outbox(), f), "utf8")) : []);
const boot = (mail: Partial<MailOptions> = {}) => (server = startServer({ port: 0, dataDir: dir, now: () => clock, auditScan: { allowLoopback: true }, mail: { mailer: fileMailer(outbox()), stopFile: join(dir, "unsubscribes.txt"), answerMs: 0, ...mail } }));
const post = (over: Record<string, unknown> = {}) => fetch(`http://localhost:${server.port}/audit`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: `http://${site.host}/`, ...over }) });
const full = (email = "Owner@Person.example") => post({ email, want: "full" });

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "intake-funnel-"));
	clock = T0;
	const { "/llms.txt": _llms, "/": home, ...rest } = goodSite();
	site = localSite({ ...rest, "/": { ...home, body: home.body.replace(/<link[^>]*canonical[^>]*>/, "") } });
	boot();
});
afterEach(() => {
	server.stop();
	site.stop();
	rmSync(dir, { recursive: true, force: true });
});

describe("the funnel through the route", () => {
	test("the first answer shows what passed and one failed item, and counts the other; the email holds both", async () => {
		const text = await (await post()).text();
		const first = JSON.parse(text);
		expect(first.report.findings.filter((f: { status: string }) => f.status !== "pass").map((f: { id: string }) => f.id)).toEqual(["canonical"]);
		expect([first.counts.failed, first.counts.passed, first.hidden.found.failed]).toEqual([2, 19, 1]);
		expect(text).not.toContain("llms.txt");
		const res = await full();
		expect([res.status, await res.json()]).toEqual([200, { sent: true }]);
		expect(site.hits.filter((h) => h === "/").length).toBe(1);
		const [report, note] = mails();
		expect(report).toStartWith("To: owner@person.example\n");
		expect(report).toContain("The site has no llms.txt file.");
		expect(note).toContain("Failed items: 2");
		expect(readRows(dir, REQUESTS_FILE)).toEqual([{ email: "owner@person.example", consent: true, consentVersion: CONSENT_LINE, site: site.host, at: T0 }]);
	});
	test("a repeat gives the same answer and no second mail", async () => {
		const answers = [await (await full()).text(), await (await full()).text()];
		expect(answers[0]).toBe(answers[1]);
		expect(mails().length).toBe(2);
	});
	test("mail that is off says so, and the request is kept", async () => {
		server.stop();
		boot({ mailer: null });
		expect(await (await full()).json()).toEqual({ sent: false });
		expect(readRows(dir, REQUESTS_FILE).length).toBe(1);
	});
	test("a server without mail settings has mail off", async () => {
		server.stop();
		server = startServer({ port: 0, dataDir: dir, now: () => clock, auditScan: { allowLoopback: true } });
		expect(await (await full()).json()).toEqual({ sent: false });
	});
	test("the answer waits its full time, also when the mail was held back", async () => {
		server.stop();
		boot({ answerMs: 200 });
		for (let i = 0; i < 2; i++) {
			const t = performance.now();
			await full();
			expect(performance.now() - t).toBeGreaterThanOrEqual(190);
		}
	});
	test("a website that cannot be reached is 422, and nothing is kept or sent", async () => {
		site.stop();
		expect((await full()).status).toBe(422);
		expect([mails(), readRows(dir, REQUESTS_FILE)]).toEqual([[], []]);
	});
	test("the timer sends the follow-up after 7 days, once, also after a restart", async () => {
		await full();
		server.stop();
		clock = T0 + 7 * DAY_MS;
		boot({ checkMs: 20 });
		await Bun.sleep(150);
		server.stop();
		boot({ checkMs: 20 });
		await Bun.sleep(100);
		expect(mails().filter((m) => m.includes("Subject: How did your agent do with")).length).toBe(1);
	});
});
