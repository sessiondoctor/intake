import { afterEach, describe, expect, test } from "bun:test";
import { goodSite, localSite } from "../../test-support/site";
import type { LocalSite } from "../../test-support/site";
import type { AuditReport } from "../audit";
import { USER_AGENT } from "../scan";
import { AUDIT_PATHS, asFile, asPage, runAudit } from "./fetch";
import { normalizeSite } from "./site";
import type { Site } from "./site";

const sites: LocalSite[] = [];
const start = (answers: Parameters<typeof localSite>[0]): LocalSite => {
	const s = localSite(answers);
	sites.push(s);
	return s;
};
afterEach(() => sites.splice(0).forEach((s) => s.stop()));

const siteOf = (s: LocalSite): Site => {
	const n = normalizeSite(`http://${s.host}/`, true);
	if (!n.ok) throw new Error(n.reason);
	return n;
};
const TAKEN = "2026-12-20T09:00:00.000Z";
const LOCAL = { allowLoopback: true };
const status = (r: AuditReport, id: string) => r.findings.find((f) => f.id === id)?.status;

describe("runAudit", () => {
	test("fetches the home page and each named file once, with the scanner agent, and the good site passes everything", async () => {
		const s = start(goodSite());
		const r = await runAudit(siteOf(s), TAKEN, LOCAL);
		if (!r.ok) throw new Error(r.error);
		expect(r.report.site).toBe(s.host);
		expect(r.report.takenAt).toBe(TAKEN);
		expect(r.report.findings.filter((f) => f.status !== "pass").map((f) => `${f.id}:${f.status}`)).toEqual([]);
		expect([...s.hits].sort()).toEqual(["/", ...Object.values(AUDIT_PATHS)].sort());
		expect(new Set(s.agents)).toEqual(new Set([USER_AGENT]));
		expect(USER_AGENT).toMatch(/^SessionDoctor\w+\/\d/);
	});
	test("a bare site reports missing files as fail, and the optional extras as optional", async () => {
		const s = start({ "/": { body: "<html><title>x</title><body><p>hello</p></body></html>", type: "text/html" } });
		const r = await runAudit(siteOf(s), TAKEN, LOCAL);
		if (!r.ok) throw new Error(r.error);
		expect(status(r.report, "robots-file")).toBe("fail");
		expect(status(r.report, "sitemap")).toBe("fail");
		for (const id of ["ard-file", "ard-pointer", "mcp-card"]) expect([id, status(r.report, id)]).toEqual([id, "optional"]);
	});
	test("a file that cannot be fetched in time is could-not-check, never fail, and the run stays inside its time budget", async () => {
		const slow = Object.fromEntries(Object.values(AUDIT_PATHS).map((p) => [p, { body: "x", delayMs: 5000 }]));
		const s = start({ ...goodSite(), ...slow });
		const t0 = Date.now();
		const r = await runAudit(siteOf(s), TAKEN, { ...LOCAL, totalMs: 600 });
		expect(Date.now() - t0).toBeLessThan(3000);
		if (!r.ok) throw new Error(r.error);
		for (const id of ["robots-file", "ai-crawlers", "sitemap", "llms-txt", "ard-file", "mcp-card"]) expect([id, status(r.report, id)]).toEqual([id, "could-not-check"]);
		expect(status(r.report, "structured-data")).toBe("pass");
	});
	test("a site that never answers the home page is an error, not a report", async () => {
		const s = start({ "/": { body: "x", delayMs: 5000 } });
		const r = await runAudit(siteOf(s), TAKEN, { ...LOCAL, totalMs: 400 });
		expect(r).toEqual({ ok: false, error: "The site took too long to answer." });
	});
	test("a closed port is an error", async () => {
		const s = localSite({});
		const site = siteOf(s);
		s.stop();
		expect(await runAudit(site, TAKEN, LOCAL)).toEqual({ ok: false, error: "Could not reach that site." });
	});
	test("without the loopback option a private address is refused before any connection", async () => {
		const s = start(goodSite());
		const r = await runAudit(siteOf(s), TAKEN, { allowLoopback: false });
		expect(r.ok).toBe(false);
		expect(s.hits).toEqual([]);
	});
	test("a home page that redirects to another site is not read as this site's page", async () => {
		const other = start(goodSite());
		const s = start({ ...goodSite(), "/": { body: "", status: 302, headers: { location: `http://${other.host}/` } } });
		const r = await runAudit(siteOf(s), TAKEN, LOCAL);
		if (!r.ok) throw new Error(r.error);
		expect(status(r.report, "structured-data")).toBe("could-not-check");
		expect(status(r.report, "robots-file")).toBe("pass");
	});
	test("a non-HTML home page gives could-not-check page findings", async () => {
		const s = start({ ...goodSite(), "/": { body: '{"a":1}', type: "application/json" } });
		const r = await runAudit(siteOf(s), TAKEN, LOCAL);
		if (!r.ok) throw new Error(r.error);
		expect(status(r.report, "structured-data")).toBe("could-not-check");
	});
});

describe("adapters", () => {
	test("asFile and asPage carry status, body and type; headers are plain lowercase pairs", () => {
		const f = { url: new URL("https://x.example/"), status: 200, contentType: "text/html", headers: new Headers({ Link: "</a>; rel=ard" }), text: "hi", truncated: false };
		expect(asFile(f)).toEqual({ status: 200, body: "hi", contentType: "text/html" });
		expect(asPage(f)).toEqual({ url: "https://x.example/", status: 200, headers: { link: "</a>; rel=ard" }, body: "hi", contentType: "text/html" });
	});
});
