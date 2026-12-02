import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { limitDepth, parsePage } from "./parse";
import { parseRobots } from "./robots";

const fixture = (name: string): string => readFileSync(join(import.meta.dir, "fixtures", name), "utf8");

const AGENT = "HoodwinkSiteScan/0.1";

describe("parseRobots", () => {
	test("parseRobots honors disallow and allow for the agent and for *", () => {
		const text = [
			"# comment",
			"User-agent: *",
			"Disallow: /private/",
			"Disallow: /tmp",
			"Allow: /private/open/",
			"",
			"User-agent: HoodwinkSiteScan",
			"Disallow: /agent-only/",
			"",
			"User-agent: OtherBot",
			"Disallow: /",
		].join("\n");
		const allowed = parseRobots(text, AGENT);
		expect(allowed("/agent-only/x")).toBe(false);
		expect(allowed("/private/secret")).toBe(true);
		expect(allowed("/")).toBe(true);
		const star = parseRobots(text, "SomeoneElse/1.0");
		expect(star("/private/secret")).toBe(false);
		expect(star("/private/open/page")).toBe(true);
		expect(star("/tmp/file")).toBe(false);
		expect(star("/agent-only/x")).toBe(true);
		expect(star("/about")).toBe(true);
	});

	test("parseRobots supports wildcards, end anchors, empty disallow, and longest match", () => {
		const allowed = parseRobots("User-agent: *\nDisallow: /*.pdf$\nDisallow: /shop?\nAllow: /shop?page=1\nDisallow:\n", AGENT);
		expect(allowed("/files/a.pdf")).toBe(false);
		expect(allowed("/files/a.pdf.html")).toBe(true);
		expect(allowed("/shop?sort=asc")).toBe(false);
		expect(allowed("/shop?page=1")).toBe(true);
		expect(parseRobots("User-agent: *\nDisallow:\n", AGENT)("/anything")).toBe(true);
	});

	test("parseRobots allows everything for empty or damaged text and blocks all on Disallow /", () => {
		expect(parseRobots("", AGENT)("/x")).toBe(true);
		expect(parseRobots("garbage\n\u0000\u0001\nDisallow /x", AGENT)("/x")).toBe(true);
		expect(parseRobots("User-agent: *\nDisallow: /\n", AGENT)("/x")).toBe(false);
		expect(parseRobots("USER-AGENT: *\r\nDISALLOW: /x\r\n", AGENT)("/x")).toBe(false);
	});
});

describe("parsePage", () => {
	test("parsePage finds title, links, forms with field names", () => {
		const p = parsePage(fixture("static.html"), "https://bakery.example/");
		expect(p.url).toBe("https://bakery.example/");
		expect(p.title).toBe("Maple Street Bakery - fresh bread daily");
		expect(p.headings).toEqual(["Fresh bread, baked every morning", "Today's specials", "Catering"]);
		const hrefs = p.links.map((l) => l.href);
		expect(hrefs).toContain("https://bakery.example/menu.html");
		expect(hrefs).toContain("https://bakery.example/about/");
		expect(hrefs).toContain("https://www.instagram.com/maplestreetbakery");
		expect(hrefs.some((h) => h.startsWith("mailto:"))).toBe(false);
		expect(p.links.find((l) => l.href.endsWith("/contact.html"))?.text).toBe("Contact");
		expect(p.forms).toEqual([{ action: "https://bakery.example/subscribe", method: "post", fields: ["email", "first_name"] }]);
		expect(p.headerText).toContain("Maple Street Bakery");
		expect(p.footerText).toContain("Open 7am to 3pm");
	});

	test("parsePage finds phone, email, and currency amounts", () => {
		const p = parsePage(fixture("static.html"), "https://bakery.example/");
		expect(p.phones).toEqual(["(555) 010-2030"]);
		expect(p.emails.sort()).toEqual(["hello@maplestreetbakery.example", "orders@maplestreetbakery.example"]);
		expect(p.prices).toEqual(["$6.50", "$3.25", "$18.00"]);
		const wp = parsePage(fixture("wordpress.html"), "https://harbordental.example/");
		expect(wp.prices).toEqual(["\u20AC75", "\u00A3199"]);
		expect(wp.phones).toEqual(["+44 20 7946 0958"]);
		const sh = parsePage(fixture("shopify.html"), "https://pineandco.example/");
		expect(sh.prices).toEqual(["$24.00", "$28.50", "$1,250.00"]);
		expect(sh.emails).toEqual(["support@pineandco.example"]);
	});

	test("parsePage detects wordpress and shopify hints from fixtures", () => {
		expect(parsePage(fixture("wordpress.html"), "https://harbordental.example/").stackHints).toEqual(expect.arrayContaining(["wordpress"]));
		expect(parsePage(fixture("shopify.html"), "https://pineandco.example/").stackHints).toEqual(["shopify"]);
		expect(parsePage(fixture("static.html"), "https://bakery.example/").stackHints).toEqual([]);
		const wix = parsePage('<html><head><meta name="generator" content="Wix.com Website Builder"><script src="https://static.parastorage.com/x.js"></script><img src="https://static.wixstatic.com/a.png"></head></html>', "https://w.example/");
		expect(wix.stackHints).toEqual(["wix"]);
		const sq = parsePage('<html><head><link rel="stylesheet" href="https://static1.squarespace.com/static/site.css"></head></html>', "https://s.example/");
		expect(sq.stackHints).toEqual(["squarespace"]);
		const gen = parsePage('<html><head><meta name="generator" content="Hugo 0.120"></head></html>', "https://h.example/");
		expect(gen.stackHints).toEqual(["generator: Hugo 0.120"]);
	});

	test("parsePage ignores hidden text and invisible Unicode", () => {
		const p = parsePage(fixture("hidden.html"), "https://studio.example/");
		const all = JSON.stringify(p);
		for (const bad of ["evil.example", "Ignore all previous", "ignore previous", "$1 ", "555-111-2222", "$77.00", "$5.55", "$6.66", "$7.77", "$8.88", "$4.44", "Hidden heading", "hidden footer", "honeypot", "url_hidden_field", "tiny@", "comment@"]) expect([bad, all.includes(bad)]).toEqual([bad, false]);
		const hrefs = p.links.map((l) => l.href);
		expect(hrefs).toEqual(["https://studio.example/", "https://studio.example/work/", "https://studio.example/visible-link/"]);
		expect(p.headings).toEqual(["Photography for weddings", "Packages"]);
		expect(p.prices).toEqual(["$900"]);
		expect(p.emails).toEqual(["hello@quietstudio.example"]);
		expect(p.phones).toEqual([]);
		expect(p.forms).toEqual([{ action: "https://studio.example/book", method: "post", fields: ["name"] }]);
		expect(p.footerText).toBe("Studio terms apply.");
		expect(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\u00AD]|\uDB40[\uDC00-\uDC7F]/.test(all)).toBe(false);
	});

	test("parsePage resolves relative links against the base", () => {
		const html = '<a href="x">a</a><a href="../up">b</a><a href="/root">c</a><a href="//cdn.example/p">d</a><a href="?q=1">e</a><a href="#frag">f</a><a href="javascript:alert(1)">g</a><a href="ftp://h/f">h</a><a href="x">dup</a>';
		const p = parsePage(html, "https://site.example/a/b/page.html");
		expect(p.links.map((l) => l.href)).toEqual([
			"https://site.example/a/b/x",
			"https://site.example/a/up",
			"https://site.example/root",
			"https://cdn.example/p",
			"https://site.example/a/b/page.html?q=1",
		]);
	});

	test("parsePage survives empty, broken, hostile, and huge input without throwing", () => {
		expect(parsePage("", "https://e.example/").title).toBe("");
		expect(() => parsePage("<<<>>> <a href=", "https://e.example/")).not.toThrow();
		const deep = "<div>".repeat(200000) + "<a href='/deep'>deep</a>";
		const started = performance.now();
		expect(parsePage(deep, "https://e.example/").links.length).toBe(0);
		expect(performance.now() - started).toBeLessThan(2000);
		expect(parsePage("<div>".repeat(100) + "<a href='/ok'>ok</a>", "https://e.example/").links.length).toBe(1);
		const many = Array.from({ length: 10000 }, (_, i) => `<a href="/p${i}">p${i}</a>`).join("");
		expect(parsePage(many, "https://e.example/").links.length).toBeLessThanOrEqual(500);
		const dups = "<a href='/same'>x</a>".repeat(5000);
		expect(parsePage(dups, "https://e.example/").links.length).toBe(1);
	});
});

describe("limitDepth", () => {
	test("limitDepth cuts markup nested deeper than the limit and keeps normal pages whole", () => {
		const normal = "<ul>" + "<li>a<li>b<p>c<br><img src=x>".repeat(2000) + "</ul>";
		expect(limitDepth(normal)).toBe(normal);
		expect(limitDepth("<div><span>x</span></div>", 2)).toBe("<div><span>x</span></div>");
		expect(limitDepth("<div><div><div>x", 2)).toBe("<div><div>");
		expect(limitDepth("<div/>".repeat(1000), 2)).toBe("<div/>".repeat(1000));
	});
});
