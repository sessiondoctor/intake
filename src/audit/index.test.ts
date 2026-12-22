import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { auditSite } from "./index";
import { COPY, NOT_CHECKED } from "./copy";
import { AI_CRAWLERS, crawlerFinding, ardFinding, llmsFinding, mcpFinding, pointerFinding, robotsFinding, sitemapFinding, stanceOf, view } from "./files";
import { clip, finding, notApplicable } from "./finding";
import { contactFinding, factFindings, findAddress, findHours, headingFinding, pageView, readJsonLd, siteKind, UNCLEAR, usableForm } from "./page";
import type { AuditFiles, AuditInput, AuditReport, FetchedFile, FetchedPage } from "./types";
import { parsePage } from "../scan/parse";

const fixture = (name: string): string => readFileSync(join(import.meta.dir, "fixtures", name), "utf8");

const TAKEN = "2026-12-19T10:00:00.000Z";
const file = (body: string, contentType = "text/plain", status = 200): FetchedFile => ({ status, body, contentType });
const gone: FetchedFile = { status: 404, body: "Not found", contentType: "text/html" };
const page = (body: string, over: Partial<FetchedPage> = {}): FetchedPage => ({ url: "https://harbordental.example/", status: 200, headers: {}, body, contentType: "text/html; charset=utf-8", ...over });
const noFiles: AuditFiles = { robots: gone, sitemap: gone, llms: gone, ard: gone, mcpCard: gone, mcpJson: gone };
const input = (home: FetchedPage | null, files: Partial<AuditFiles> = {}): AuditInput => ({ site: "harbordental.example", takenAt: TAKEN, home, files: { ...noFiles, ...files } });
const by = (r: AuditReport, id: string) => r.findings.find((f) => f.id === id)!;
const statuses = (r: AuditReport) => Object.fromEntries(r.findings.map((f) => [f.id, f.status]));

const GOOD_FILES: Partial<AuditFiles> = {
	robots: file("User-agent: *\nAllow: /\nAgentmap: https://harbordental.example/.well-known/ard.json\nSitemap: https://harbordental.example/sitemap.xml\n"),
	sitemap: file(fixture("sitemap.xml"), "application/xml"),
	llms: file("# Harbor Dental\n> Family dentist in Portland\n"),
	ard: file('{"version":"1.0","resources":[{"type":"llms"}]}', "application/json"),
	mcpCard: file('{"name":"Harbor Dental tools","url":"https://harbordental.example/mcp"}', "application/json"),
};

describe("good site", () => {
	const r = auditSite(input(page(fixture("good.html")), GOOD_FILES));
	test("every finding passes with evidence", () => {
		const fails = r.findings.filter((f) => f.status !== "pass").map((f) => `${f.id}:${f.status}:${f.evidence}`);
		expect(fails).toEqual([]);
		for (const f of r.findings) expect(f.evidence).not.toBe("");
	});
	test("site and time are carried, not read from a clock", () => {
		expect(r.site).toBe("harbordental.example");
		expect(r.takenAt).toBe(TAKEN);
	});
	test("evidence names what was seen", () => {
		expect(by(r, "structured-data").evidence).toContain("Dentist");
		expect(by(r, "structured-data").evidence).toContain("WebSite");
		expect(by(r, "business-type").evidence).toContain("Dentist");
		expect(by(r, "fact-phone").evidence).toContain("555");
		expect(by(r, "fact-address").evidence).toContain("42 Harbor Road");
		expect(by(r, "sitemap").evidence).toContain("2 addresses");
		expect(by(r, "alt-text").evidence).toContain("1 marked as decoration");
		expect(by(r, "ard-pointer").evidence).toContain("Agentmap");
	});
	test("groups come out in order found, read, acted-on", () => {
		const order = r.findings.map((f) => f.group);
		expect(order).toEqual([...order].sort((a, b) => ["found", "read", "acted-on"].indexOf(a) - ["found", "read", "acted-on"].indexOf(b)));
		expect(by(r, "contact-route").group).toBe("acted-on");
		expect(by(r, "robots-file").group).toBe("found");
		expect(by(r, "headings").group).toBe("read");
	});
	test("notChecked lists what version 1 does not do", () => {
		expect(r.notChecked).toEqual(NOT_CHECKED);
		expect(r.notChecked.join(" ")).toMatch(/JavaScript/);
		expect(r.notChecked.join(" ")).toMatch(/Page speed/);
		expect(r.notChecked.join(" ")).toMatch(/login/);
	});
});

describe("bare site", () => {
	const r = auditSite(input(page(fixture("bare.html")), { robots: gone, sitemap: gone, llms: gone, ard: gone, mcpCard: gone, mcpJson: gone }));
	test("missing things fail, not could-not-check", () => {
		const s = statuses(r);
		for (const id of ["robots-file", "sitemap", "llms-txt", "canonical", "open-graph", "structured-data", "business-type", "fact-name", "fact-services", "fact-hours", "fact-phone", "fact-email", "fact-address", "headings", "no-js-text", "alt-text", "contact-route"]) expect([id, s[id]]).toEqual([id, "fail"]);
		for (const id of ["ard-file", "ard-pointer", "mcp-card"]) expect([id, s[id]]).toEqual([id, "optional"]);
	});
	test("no robots.txt turns no crawler away", () => {
		expect(by(r, "ai-crawlers").status).toBe("pass");
		expect(by(r, "ai-crawlers").evidence).toContain("no crawler is turned away");
	});
	test("alt text counts the missing attribute", () => {
		expect(by(r, "alt-text").evidence).toBe("1 of 1 pictures have no alt attribute");
	});
});

describe("site blocking AI crawlers", () => {
	const robots = file(fixture("blocking-robots.txt"));
	test("own groups, shared groups and the wildcard are read correctly", () => {
		const s = (bot: string) => stanceOf(robots.body, bot);
		expect(s("GPTBot")).toBe("blocked");
		expect(s("ClaudeBot")).toBe("blocked");
		expect(s("CCBot")).toBe("blocked");
		expect(s("Google-Extended")).toBe("blocked");
		expect(s("PerplexityBot")).toBe("allowed");
		expect(s("Bytespider")).toBe("allowed");
	});
	test("finding fails and lists the blocked bots", () => {
		const f = crawlerFinding(robots);
		expect(f.status).toBe("fail");
		expect(f.evidence).toContain("blocked: GPTBot, ClaudeBot, Google-Extended, CCBot");
		expect(f.evidence).toContain("GPTBot");
		expect(f.evidence).toMatch(/allowed: .*PerplexityBot/);
	});
	test("a wildcard block turns every crawler away unless it has its own group", () => {
		const text = "User-agent: *\nDisallow: /\n\nUser-agent: GPTBot\nAllow: /\n";
		expect(stanceOf(text, "GPTBot")).toBe("allowed");
		expect(stanceOf(text, "CCBot")).toBe("blocked");
		expect(crawlerFinding(file(text)).status).toBe("fail");
	});
	test("a file with no groups is silent for every bot", () => {
		expect(stanceOf("Sitemap: https://x.example/s.xml\n", "GPTBot")).toBe("silent");
		const f = crawlerFinding(file("Sitemap: https://x.example/s.xml\n"));
		expect(f.status).toBe("pass");
		expect(f.evidence).toContain("silent: GPTBot");
	});
	test("the list covers the named bots", () => {
		for (const b of ["GPTBot", "ClaudeBot", "Google-Extended", "PerplexityBot", "CCBot"]) expect(AI_CRAWLERS).toContain(b);
	});
});

describe("JavaScript-only shell", () => {
	const r = auditSite(input(page(fixture("shell.html")), GOOD_FILES));
	test("text fails and the facts cannot be judged", () => {
		expect(by(r, "no-js-text").status).toBe("fail");
		for (const id of ["fact-name", "fact-services", "fact-hours", "fact-phone", "fact-email", "fact-address", "contact-route"]) expect([id, by(r, id).status]).toEqual([id, "could-not-check"]);
	});
});

describe("captcha-only contact", () => {
	const r = auditSite(input(page(fixture("captcha.html")), GOOD_FILES));
	test("the form behind a captcha fails", () => {
		expect(by(r, "contact-route").status).toBe("fail");
		expect(by(r, "contact-route").evidence).toMatch(/recaptcha/i);
	});
	test("a phone link still passes beside a captcha", () => {
		const f = contactFinding(parsePage('<a href="tel:+15550102030">Call</a><div class="g-recaptcha"></div>', "https://x.example/"), '<a href="tel:+15550102030">Call</a><div class="g-recaptcha"></div>');
		expect(f.status).toBe("pass");
		expect(f.evidence).toContain("also on the page");
	});
	test("a plain form passes; search, login and newsletter forms do not count", () => {
		const html = '<form action="/send"><input name="email"><textarea name="message"></textarea></form>';
		expect(contactFinding(parsePage(html, "https://x.example/"), html).status).toBe("pass");
		const forms = (h: string) => parsePage(h, "https://x.example/").forms[0];
		expect(usableForm(forms('<form><input name="q"></form>'))).toBe(false);
		expect(usableForm(forms('<form action="/login"><input name="user"><input name="password"></form>'))).toBe(false);
		expect(usableForm(forms('<form action="/x"><input name="user"><input name="pwd"></form>'))).toBe(false);
		expect(usableForm(forms('<form action="/subscribe"><input name="email"></form>'))).toBe(false);
		expect(usableForm(forms("<form></form>"))).toBe(false);
	});
	test("no route at all fails, with and without a captcha marker", () => {
		expect(contactFinding(parsePage("<p>Hi there, this is a page with no way in at all.</p>", "https://x.example/"), "<p>x</p>").evidence).toBe("no phone link, email link or form found");
		expect(contactFinding(parsePage("<p>Hi</p>", "https://x.example/"), "<p>hcaptcha</p>").evidence).toContain("hcaptcha");
	});
});

describe("could-not-check versus fail", () => {
	test("home not fetched: every page finding is could-not-check, file findings still run", () => {
		const r = auditSite(input(null, GOOD_FILES));
		expect(by(r, "robots-file").status).toBe("pass");
		for (const id of ["canonical", "open-graph", "structured-data", "fact-phone", "headings", "no-js-text", "alt-text", "contact-route"]) expect([id, by(r, id).status]).toEqual([id, "could-not-check"]);
		expect(by(r, "alt-text").evidence).toBe("the home page was not fetched");
	});
	test("empty body, error status and non-html home are could-not-check", () => {
		expect(pageView(page("")).kind).toBe("unreadable");
		expect(pageView(page("   \n")).kind).toBe("unreadable");
		expect(pageView(page("<p>x</p>", { status: 503 }))).toEqual({ kind: "unreadable", reason: "the home page answered with status 503" });
		expect(pageView(page("{}", { contentType: "application/json" })).kind).toBe("unreadable");
		expect(pageView(page("<p>x</p>", { contentType: "" })).kind).toBe("ok");
		const r = auditSite(input(page("")));
		expect(statuses(r)["fact-name"]).toBe("could-not-check");
	});
	test("files not fetched are could-not-check", () => {
		const r = auditSite(input(page(fixture("good.html")), { robots: null, sitemap: null, llms: null, ard: null, mcpCard: null, mcpJson: null }));
		for (const id of ["robots-file", "ai-crawlers", "sitemap", "llms-txt", "ard-file", "mcp-card"]) expect([id, by(r, id).status]).toEqual([id, "could-not-check"]);
		expect(by(r, "robots-file").evidence).toBe("the file was not fetched");
		expect(by(r, "ard-pointer").status).toBe("could-not-check");
	});
	test("a server error is could-not-check, a 404 is fail", () => {
		expect(robotsFinding(file("", "text/plain", 503)).status).toBe("could-not-check");
		expect(robotsFinding(file("", "text/plain", 503)).evidence).toContain("503");
		expect(robotsFinding(gone).status).toBe("fail");
		expect(robotsFinding(file("", "text/plain", 410)).status).toBe("fail");
		expect(crawlerFinding(file("", "text/plain", 500)).status).toBe("could-not-check");
		expect(crawlerFinding(null).status).toBe("could-not-check");
	});
	test("a web page answering for a text file is a fail", () => {
		const soft = file("<!doctype html><html><body>Home</body></html>", "text/html");
		expect(llmsFinding(soft).status).toBe("fail");
		expect(llmsFinding(soft).evidence).toContain("web page");
		expect(robotsFinding(file("<html>", "text/plain")).status).toBe("fail");
		expect(crawlerFinding(soft).status).toBe("pass");
	});
	test("view classifies files", () => {
		expect(view(null).kind).toBe("unsupplied");
		expect(view(file("x", "text/plain", 301)).kind).toBe("unreadable");
		expect(view(file("x", "text/plain", 199)).kind).toBe("unreadable");
		expect(view(file("x")).kind).toBe("ok");
	});
});

describe("file checks", () => {
	test("robots with no rule lines fails", () => {
		expect(robotsFinding(file("hello")).status).toBe("fail");
		expect(robotsFinding(file("User-agent: *\nDisallow:\n")).status).toBe("pass");
	});
	test("sitemap: urlset, index, junk, empty, and a robots-named sitemap that was not supplied", () => {
		expect(sitemapFinding(file(fixture("sitemap.xml"), "application/xml"), null).status).toBe("pass");
		const idx = "<sitemapindex><sitemap><loc>https://x.example/a.xml</loc></sitemap></sitemapindex>";
		expect(sitemapFinding(file(idx, "application/xml"), null).evidence).toBe("list of sitemaps with 1 addresses");
		expect(sitemapFinding(file("<urlset></urlset>", "application/xml"), null).status).toBe("fail");
		expect(sitemapFinding(file("<loc>https://x.example/</loc>", "application/xml"), null).status).toBe("fail");
		expect(sitemapFinding(file("<urlset><url><loc>", "application/xml"), null).status).toBe("fail");
		const named = sitemapFinding(gone, file("Sitemap: https://x.example/map.xml\n"));
		expect(named.status).toBe("could-not-check");
		expect(named.evidence).toContain("https://x.example/map.xml");
		expect(sitemapFinding(gone, file("User-agent: *\n")).status).toBe("fail");
	});
	test("llms.txt: first line is the evidence, empty fails", () => {
		expect(llmsFinding(file("\n# Name\nmore")).evidence).toBe("first line: # Name");
		expect(llmsFinding(file("  \n\n")).status).toBe("fail");
	});
	test("ard.json: object, array, junk", () => {
		expect(ardFinding(file('{"a":1}', "application/json")).evidence).toContain("keys: a");
		expect(ardFinding(file("[1,2]", "application/json")).evidence).toContain("2 entries");
		expect(ardFinding(file("nope", "application/json")).status).toBe("optional");
		expect(ardFinding(file("3", "application/json")).status).toBe("optional");
	});
	test("mcp card: either path may carry it; prefers a pass, then an unknown", () => {
		const ok = file('{"name":"Tools"}', "application/json");
		const urlOnly = file('{"url":"https://x.example/mcp"}', "application/json");
		expect(mcpFinding(gone, ok).status).toBe("pass");
		expect(mcpFinding(ok, gone).evidence).toBe("card name: Tools");
		expect(mcpFinding(urlOnly, gone).evidence).toContain("https://x.example/mcp");
		expect(mcpFinding(gone, null).status).toBe("could-not-check");
		expect(mcpFinding(gone, gone).status).toBe("optional");
		expect(mcpFinding(file("{}", "application/json"), gone).status).toBe("optional");
		expect(mcpFinding(file("[]", "application/json"), gone).status).toBe("optional");
	});
	test("ard pointer: robots line, Link header, neither, unknown", () => {
		const robots = file("User-agent: *\nAgentmap: https://x.example/.well-known/ard.json\n");
		expect(pointerFinding(robots, {}).status).toBe("pass");
		expect(pointerFinding(gone, { Link: '</.well-known/ard.json>; rel="ard"' }).evidence).toContain("Link header");
		expect(pointerFinding(null, { link: "</a>; rel=ard" }).status).toBe("pass");
		expect(pointerFinding(file("User-agent: *\n"), { Link: "</x>; rel=preload" }).status).toBe("optional");
		expect(pointerFinding(file("User-agent: *\n"), null).status).toBe("could-not-check");
		expect(pointerFinding(null, {}).status).toBe("could-not-check");
	});
});

describe("page checks", () => {
	const facts = (html: string) => parsePage(html, "https://x.example/");
	test("headings: none, two h1, skipped level, wrong first level, fine", () => {
		expect(headingFinding(facts("<p>x</p>")).status).toBe("fail");
		expect(headingFinding(facts("<h1>a</h1><h1>b</h1>")).status).toBe("fail");
		expect(headingFinding(facts("<h1>a</h1><h3>b</h3>")).evidence).toContain("skipped at heading 2");
		expect(headingFinding(facts("<h1>a</h1><h2>b</h2><h3>c</h3><h2>d</h2><h4>e</h4>")).status).toBe("fail");
		expect(headingFinding(facts("<h1>a</h1><h2>b</h2><h3>c</h3><h2>d</h2>")).status).toBe("pass");
	});
	test("hidden headings and images do not count", () => {
		const f = facts('<h1>a</h1><h1 hidden>b</h1><div style="display:none"><img src="x.png"></div>');
		expect(f.headingLevels).toEqual([1]);
		expect(f.images.total).toBe(0);
	});
	test("JSON-LD: malformed, empty, no types, nested, arrays, huge", () => {
		const html = (blocks: string[]) => facts(blocks.map((b) => `<script type="application/ld+json">${b}</script>`).join(""));
		expect(readJsonLd(html(["{not json"]).jsonLd)).toEqual({ types: [], blocks: 1, malformed: 1 });
		expect(readJsonLd(html(['{"@type":["LocalBusiness","Store"]}', "[]", '[{"@type":"Person"}]', '{"name":"x"}', "5"]).jsonLd).types).toEqual(["LocalBusiness", "Store", "Person"]);
		expect(readJsonLd(html(['{"@type":3}']).jsonLd).types).toEqual([]);
		const deep = '{"@graph":'.repeat(20) + '{"@type":"Deep"}' + "}".repeat(20);
		expect(readJsonLd(html([deep]).jsonLd).types).toEqual([]);
		const wide = "[" + '{"@type":"A"},'.repeat(3000) + '{"@type":"Z"}]';
		expect(readJsonLd(html([wide]).jsonLd).types).toEqual(["A"]);
		const r = auditSite(input(page('<h1>x</h1><script type="application/ld+json">{oops</script>' + "<p>text </p>".repeat(40))));
		expect(by(r, "structured-data").status).toBe("fail");
		expect(by(r, "structured-data").evidence).toContain("1 of 1 blocks could not be parsed");
		const mixed = auditSite(input(page(`<h1>x</h1><script type="application/ld+json">{oops</script><script type="application/ld+json">{"@type":"Person"}</script>`)));
		expect(by(mixed, "structured-data").status).toBe("pass");
		expect(by(mixed, "structured-data").evidence).toContain("1 of 2 blocks");
		expect(by(mixed, "business-type").status).toBe("fail");
		expect(by(mixed, "business-type").evidence).toBe("types found: Person");
		const none = auditSite(input(page('<h1>x</h1><script type="application/ld+json">{"name":"a"}</script>')));
		expect(by(none, "structured-data").evidence).toBe("no types read");
		expect(by(none, "business-type").evidence).toBe("types found: none");
	});
	test("open graph needs title and description", () => {
		const r = auditSite(input(page('<meta property="og:title" content="T"><p>x</p>')));
		expect(by(r, "open-graph").status).toBe("fail");
		expect(by(r, "open-graph").evidence).toBe("found: og:title");
		expect(by(auditSite(input(page('<meta property="og:title" content=""><p>x</p>'))), "open-graph").evidence).toBe("no og tags found");
	});
	test("canonical is read from a rel list", () => {
		const f = facts('<link rel="Alternate CANONICAL" href="/home"><link rel="canonical" href="/two">');
		expect(f.canonical).toBe("https://x.example/home");
		expect(facts('<link rel="canonical">').canonical).toBe("");
	});
	test("hours and address patterns", () => {
		expect(findHours("We are open Mon-Fri 9am to 5pm")).toContain("Mon");
		expect(findHours("Hours: 09:00 to 17:00")).toContain("Hours");
		expect(findHours("Open 7am to 3pm")).toBe("7am to 3pm");
		expect(findHours("We are open 24 hours")).toContain("open 24 hours");
		expect(findHours("Open daily")).toBe("Open daily");
		expect(findHours("Sunday service starts when the bell rings")).toBe("");
		expect(findHours("nothing here")).toBe("");
		expect(findAddress("Visit 12 Maple Street today")).toBe("12 Maple Street");
		expect(findAddress("write to PO Box 77")).toBe("PO Box 77");
		expect(findAddress("12 maple street")).toBe("");
		expect(findAddress("10 percent off the road")).toBe("");
	});
	test("facts only in a picture fail; the name falls back to the first heading", () => {
		const html = '<h1>Joes</h1><img src="hours.png" alt="Open 9 to 5"><p>' + "word ".repeat(60) + "</p>";
		const r = auditSite(input(page(html)));
		expect(by(r, "fact-hours").status).toBe("fail");
		expect(by(r, "fact-name").evidence).toBe('found "Joes"');
	});
	test("services are found from a link or a heading", () => {
		expect(by(auditSite(input(page('<h1>x</h1><a href="/svc">What we do</a><p>' + "w ".repeat(120) + "</p>"))), "fact-services").status).toBe("pass");
	});
});

describe("kind of site", () => {
	const run = (name: string) => auditSite(input(page(fixture(name))));
	const ld = (types: string[]) => readJsonLd([JSON.stringify(types.map((t) => ({ "@type": t })))]);
	const NOT_EXPECTED = ["fact-hours", "fact-phone", "fact-address"];
	test("a software site is not failed for hours, phone and address", () => {
		const r = run("software.html");
		for (const id of NOT_EXPECTED) {
			expect([id, by(r, id).status]).toEqual([id, "not-applicable"]);
			expect(by(r, id).text).toContain("software site");
			expect(by(r, id).evidence).toBe("site kind: software (SoftwareApplication in structured data)");
		}
		expect(by(r, "business-type").status).toBe("pass");
		expect(by(r, "fact-email").status).toBe("pass");
		expect(by(r, "fact-name").status).toBe("pass");
	});
	test("a software site keeps failing what it should still carry", () => {
		const r = auditSite(input(page(fixture("software.html").replace("mailto:hello@notebooklab.example", "x").replace("hello@notebooklab.example", "write to us"))));
		expect(by(r, "fact-email").status).toBe("fail");
	});
	test("a software site that does show a phone number still passes with evidence", () => {
		const html = fixture("software.html").replace("Start free", "Call (555) 010-9999. Start free");
		const r = auditSite(input(page(html)));
		expect(by(r, "fact-phone").status).toBe("pass");
		expect(by(r, "fact-phone").evidence).toContain("555");
		expect(by(r, "fact-hours").status).toBe("not-applicable");
	});
	test("a local shop and a restaurant still fail the facts they lack", () => {
		for (const name of ["shop.html", "restaurant.html"]) {
			const r = run(name);
			for (const id of NOT_EXPECTED) expect([name, id, by(r, id).status]).toEqual([name, id, "fail"]);
		}
		expect(by(run("shop.html"), "business-type").status).toBe("pass");
		expect(by(run("restaurant.html"), "business-type").evidence).toContain("Restaurant");
	});
	test("a consultant with a phone number passes the phone and is not called a software site", () => {
		const r = run("consultant.html");
		expect(by(r, "fact-phone").status).toBe("pass");
		expect(by(r, "fact-hours").status).toBe("fail");
		expect(by(r, "fact-address").status).toBe("fail");
	});
	test("an unclear kind is never reported as not applicable", () => {
		for (const name of ["bare.html", "shop.html", "restaurant.html", "consultant.html", "good.html", "shell.html"]) {
			const r = run(name);
			expect([name, r.findings.filter((f) => f.status === "not-applicable").length]).toEqual([name, 0]);
		}
	});
	test("kind is read from structured data only", () => {
		expect(siteKind(ld(["SoftwareApplication"]))).toEqual({ kind: "software", seen: "SoftwareApplication" });
		expect(siteKind(ld(["WebApplication", "Organization", "WebSite"])).kind).toBe("software");
		expect(siteKind(ld(["mobileapplication", "SoftwareSourceCode"]))).toEqual({ kind: "software", seen: "mobileapplication, SoftwareSourceCode" });
		expect(siteKind(ld(["SoftwareApplication", "LocalBusiness"]))).toEqual(UNCLEAR);
		expect(siteKind(ld(["Organization"]))).toEqual(UNCLEAR);
		expect(siteKind(ld([]))).toEqual(UNCLEAR);
		const text = parsePage("<h1>Our app</h1><p>" + "A software product for teams. ".repeat(20) + "</p>", "https://x.example/");
		expect(factFindings(text).filter((f) => f.status === "not-applicable")).toEqual([]);
	});
	test("a software shell page stays could-not-check", () => {
		const html = '<script type="application/ld+json">{"@type":"SoftwareApplication"}</script><script src="/a.js"></script><div id="root"></div>';
		const r = auditSite(input(page(html)));
		for (const id of NOT_EXPECTED) expect([id, by(r, id).status]).toEqual([id, "could-not-check"]);
	});
	test("only ids with a sentence can be not applicable", () => {
		expect(notApplicable("fact-hours", "why").status).toBe("not-applicable");
		expect(() => notApplicable("sitemap", "why")).toThrow("not-applicable has no sentence");
		expect(Object.entries(COPY).filter(([, c]) => "not-applicable" in c).map(([id]) => id)).toEqual(NOT_EXPECTED);
	});
});

describe("edge cases", () => {
	test("huge input finishes quickly and stays bounded", () => {
		const big = "<p>Open Monday 9am " + "x".repeat(5_000) + "</p>";
		const body = "<h1>Big</h1>" + big.repeat(Math.ceil(3_000_000 / big.length)) + '<a href="tel:+15550102030">c</a>';
		const t = Date.now();
		const r = auditSite(input(page(body), { robots: file("User-agent: *\n".repeat(200_000)), sitemap: file("<urlset>" + "<url><loc>https://x.example/a</loc></url>".repeat(50_000) + "</urlset>", "application/xml") }));
		expect(Date.now() - t).toBeLessThan(5000);
		expect(by(r, "contact-route").status).toBe("fail");
		for (const f of r.findings) expect(f.evidence.length).toBeLessThanOrEqual(240);
	});
	test("pathological text does not stall the pattern checks", () => {
		const t = Date.now();
		findHours("mon ".repeat(25_000));
		findAddress("1 ".repeat(50_000));
		findAddress("1 A ".repeat(25_000));
		expect(Date.now() - t).toBeLessThan(2000);
	});
	test("odd input: unicode, nul bytes, unclosed tags", () => {
		const r = auditSite(input(page("<h1>\u00e9\u0000</h1><p><b>unclosed <script>")));
		expect(r.findings.length).toBe(Object.keys(COPY).length);
	});
	test("evidence is required for a pass", () => {
		expect(() => finding("sitemap", "pass", "  ")).toThrow("pass without evidence");
		expect(clip("a   b\n c")).toBe("a b c");
		expect(clip("x".repeat(300)).length).toBe(240);
	});
	test("the same input gives the same report", () => {
		const i = input(page(fixture("good.html")), GOOD_FILES);
		expect(auditSite(i)).toEqual(auditSite(i));
	});
	test("input is not changed", () => {
		const i = input(page(fixture("good.html")), GOOD_FILES);
		const before = JSON.stringify(i);
		auditSite(i);
		expect(JSON.stringify(i)).toBe(before);
	});
});

describe("owner wording", () => {
	const sentences = Object.values(COPY).flatMap((c) => [c.pass, "fail" in c ? c.fail : c.optional, c["could-not-check"], ...("not-applicable" in c ? [c["not-applicable"]] : [])]).concat(NOT_CHECKED);
	test("no contractions, no apostrophes, no questions", () => {
		for (const s of sentences) {
			expect([s, /['\u2019?]/.test(s)]).toEqual([s, false]);
			expect(s.endsWith(".")).toBe(true);
		}
	});
	test("no claims of rank, safety, compliance, score or guarantee", () => {
		for (const s of sentences) expect([s, /\b(rank\w*|safe\w*|secur\w*|complian\w*|complies|score\w*|guarantee\w*|legal|certified)\b/i.test(s)]).toEqual([s, false]);
	});
	test("no jargon words in sentences", () => {
		for (const s of sentences) expect([s, /\b(JSON-LD|schema\.org|OpenGraph|canonical|DOM|SEO|MCP)\b/.test(s)]).toEqual([s, false]);
	});
	test("optional extras read as optional, never as a failure", () => {
		const optional = Object.entries(COPY).filter(([, c]) => "optional" in c).map(([id]) => id);
		expect(optional).toEqual(["ard-file", "ard-pointer", "mcp-card"]);
		for (const id of optional) expect([id, finding(id as keyof typeof COPY, "fail", "nothing").status]).toEqual([id, "optional"]);
		expect(finding("robots-file", "fail", "nothing").status).toBe("fail");
	});
	test("every id has a sentence for every status and a group", () => {
		for (const [id, c] of Object.entries(COPY)) expect([id, Boolean(c.pass && ("fail" in c ? c.fail : c.optional) && c["could-not-check"] && c.group)]).toEqual([id, true]);
	});
});
