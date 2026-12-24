import { afterEach, describe, expect, test } from "bun:test";
import { goodSite, localSite } from "../../test-support/site";
import type { LocalSite } from "../../test-support/site";
import type { AuditReport } from "../audit";
import { USER_AGENT } from "../scan";
import { AUDIT_PATHS, ROBOTS_REFUSED, SHAMAN_AGENT, asFile, asPage, runAudit } from "./fetch";
import type { RunResult } from "./fetch";
import { normalizeSite } from "./site";
import type { Site } from "./site";

const sites: LocalSite[] = [];
const start = (...args: Parameters<typeof localSite>): LocalSite => {
	const s = localSite(...args);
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
	test("fetches the home page and each named file once, with the Site Shaman agent, and the good site passes everything", async () => {
		const s = start(goodSite());
		const r = await runAudit(siteOf(s), TAKEN, LOCAL);
		if (!r.ok) throw new Error(r.error);
		expect(r.report.site).toBe(s.host);
		expect(r.report.takenAt).toBe(TAKEN);
		expect(r.report.findings.filter((f) => f.status !== "pass").map((f) => `${f.id}:${f.status}`)).toEqual([]);
		expect([...s.hits].sort()).toEqual(["/", ...Object.values(AUDIT_PATHS)].sort());
		expect(new Set(s.agents)).toEqual(new Set([SHAMAN_AGENT]));
		expect(SHAMAN_AGENT).toBe("SessionDoctorSiteShaman/0.1 (+https://sessiondoctor.com/shaman/)");
		expect(USER_AGENT).toBe("SessionDoctorSiteScan/0.1");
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
		const r = await runAudit(siteOf(s), TAKEN, { ...LOCAL, requestMs: 300, totalMs: 3000 });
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

const robotsOnly = (robots: string) => ({ ...goodSite(), "/robots.txt": { body: robots, type: "text/plain" } });

describe("robots.txt and the Site Shaman agent", () => {
	const refused: RunResult = { ok: false, error: ROBOTS_REFUSED };
	test("a site that blocks the scanner but allows Site Shaman is audited", async () => {
		const s = start(robotsOnly("User-agent: SessionDoctorSiteScan\nDisallow: /\n\nUser-agent: SessionDoctorSiteShaman\nAllow: /\n"));
		const r = await runAudit(siteOf(s), TAKEN, LOCAL);
		expect(r.ok).toBe(true);
		expect(s.hits).toContain("/");
	});
	test("a site that blocks Site Shaman but allows the scanner is not audited, and nothing but robots.txt is fetched", async () => {
		const s = start(robotsOnly("User-agent: SessionDoctorSiteShaman\nDisallow: /\n\nUser-agent: SessionDoctorSiteScan\nAllow: /\n"));
		expect(await runAudit(siteOf(s), TAKEN, LOCAL)).toEqual(refused);
		expect(s.hits).toEqual(["/robots.txt"]);
		expect(ROBOTS_REFUSED).toContain("asks Site Shaman not to audit it");
	});
	test("the * group applies when Site Shaman has no group of its own, and its own group wins over *", async () => {
		const all = start(robotsOnly("User-agent: *\nDisallow: /\n"));
		expect(await runAudit(siteOf(all), TAKEN, LOCAL)).toEqual(refused);
		expect(all.hits).toEqual(["/robots.txt"]);
		const own = start(robotsOnly("User-agent: *\nDisallow: /\n\nUser-agent: SessionDoctorSiteShaman\nAllow: /\n"));
		expect((await runAudit(siteOf(own), TAKEN, LOCAL)).ok).toBe(true);
	});
	test("a missing, broken or unreadable robots.txt asks for nothing", async () => {
		for (const robots of [{ body: "no", status: 404 }, { body: "User-agent: *\nDisallow: /\n", status: 500 }]) {
			const s = start({ ...goodSite(), "/robots.txt": robots });
			expect([robots.status, (await runAudit(siteOf(s), TAKEN, LOCAL)).ok]).toEqual([robots.status, true]);
		}
	});
	test("a path that robots.txt closes to Site Shaman is not fetched, and is could-not-check", async () => {
		const s = start(robotsOnly("User-agent: SessionDoctorSiteShaman\nDisallow: /llms.txt\nDisallow: /.well-known/\n"));
		const r = await runAudit(siteOf(s), TAKEN, LOCAL);
		if (!r.ok) throw new Error(r.error);
		expect(s.hits).not.toContain("/llms.txt");
		expect(s.hits.filter((h) => h.startsWith("/.well-known"))).toEqual([]);
		for (const id of ["llms-txt", "ard-file", "mcp-card"]) expect([id, status(r.report, id)]).toEqual([id, "could-not-check"]);
		expect(status(r.report, "sitemap")).toBe("pass");
	});
});

describe("www and the plain name", () => {
	const NAME = "example.test";
	// Names resolve to the local machine, except the ones listed, which do not resolve.
	const dns = (missing: string[] = []) => async (host: string) => (missing.includes(host) ? [] : [{ address: "127.0.0.1", family: 4 }]);
	const siteAt = (port: number): Site => ({ site: `${NAME}:${port}`, origin: `http://${NAME}:${port}`, alternate: `http://www.${NAME}:${port}` });
	const run = (s: LocalSite, missing: string[] = []) => runAudit(siteAt(s.port), TAKEN, { ...LOCAL, resolve: dns(missing) });
	const down = { "/": { body: "down", type: "text/html", status: 503 } };

	test("the plain name is fetched first and, when it answers well, the www name is never touched", async () => {
		const s = start(goodSite());
		const r = await run(s);
		if (!r.ok) throw new Error(r.error);
		expect(new Set(s.hosts)).toEqual(new Set([NAME]));
		expect(r.report).toMatchObject({ site: `${NAME}:${s.port}`, fetchedAs: `${NAME}:${s.port}` });
	});
	test("a plain name that does not resolve falls back to the www name, which the report names", async () => {
		const s = start(goodSite());
		const r = await run(s, [NAME]);
		if (!r.ok) throw new Error(r.error);
		expect(new Set(s.hosts)).toEqual(new Set([`www.${NAME}`]));
		expect(r.report).toMatchObject({ site: `${NAME}:${s.port}`, fetchedAs: `www.${NAME}:${s.port}` });
		expect(status(r.report, "structured-data")).toBe("pass");
	});
	test("a plain name that answers with an error falls back to the www name, once", async () => {
		const s = start({}, { [NAME]: down, [`www.${NAME}`]: goodSite() });
		const r = await run(s);
		if (!r.ok) throw new Error(r.error);
		expect(r.report.fetchedAs).toBe(`www.${NAME}:${s.port}`);
		expect(s.hosts.filter((h) => h === NAME)).toEqual([NAME, NAME]);
		expect(s.hits.filter((h) => h === "/")).toHaveLength(2);
	});
	test("when both names answer badly, the answer that came back is reported, not an error", async () => {
		const s = start({}, { [NAME]: down, [`www.${NAME}`]: { "/": { body: "gone", type: "text/html", status: 404 } } });
		const r = await run(s);
		if (!r.ok) throw new Error(r.error);
		expect(r.report.fetchedAs).toBe(NAME + ":" + s.port);
	});
	test("when neither name can be reached the error is the plain name's", async () => {
		const s = start(goodSite());
		expect(await run(s, [NAME, `www.${NAME}`])).toEqual({ ok: false, error: "That address could not be scanned. Check the spelling; it may not be a public website." });
	});
	test("a plain name that robots.txt closes to Site Shaman is refused with no fallback", async () => {
		const s = start({}, { [NAME]: robotsOnly("User-agent: SessionDoctorSiteShaman\nDisallow: /\n"), [`www.${NAME}`]: goodSite() });
		expect(await run(s)).toEqual({ ok: false, error: ROBOTS_REFUSED });
		expect(s.hosts).toEqual([NAME]);
	});
	test("a www name that robots.txt closes to Site Shaman is refused when the plain name is down", async () => {
		const s = start({}, { [NAME]: down, [`www.${NAME}`]: robotsOnly("User-agent: *\nDisallow: /\n") });
		expect(await run(s)).toEqual({ ok: false, error: ROBOTS_REFUSED });
	});
});

describe("adapters", () => {
	test("asFile and asPage carry status, body and type; headers are plain lowercase pairs", () => {
		const f = { url: new URL("https://x.example/"), status: 200, contentType: "text/html", headers: new Headers({ Link: "</a>; rel=ard" }), text: "hi", truncated: false };
		expect(asFile(f)).toEqual({ status: 200, body: "hi", contentType: "text/html" });
		expect(asPage(f)).toEqual({ url: "https://x.example/", status: 200, headers: { link: "</a>; rel=ard" }, body: "hi", contentType: "text/html" });
	});
});
