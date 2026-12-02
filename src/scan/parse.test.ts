import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findEmails, limitDepth, parsePage } from "./parse";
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
	const MIB = 1024 * 1024;
	const fit = (unit: string, size = MIB) => unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
	const timed = (html: string) => {
		const started = performance.now();
		const facts = parsePage(html, "https://e.example/");
		return { ms: performance.now() - started, facts };
	};

	test("limitDepth keeps the fixtures and ordinary closed pages whole", () => {
		for (const name of ["static.html", "wordpress.html", "shopify.html", "hidden.html"]) expect(limitDepth(fixture(name))).toBe(fixture(name));
		const normal = "<ul>" + "<li>a</li><li>b</li><p>c</p><br><img src=x><input>".repeat(3000) + "</ul>";
		expect(limitDepth(normal, 400, 100000)).toBe(normal);
		expect(limitDepth("<div><span>x</span></div>", 2)).toBe("<div><span>x</span></div>");
		expect(limitDepth("<div/>".repeat(1000), 2)).toBe("<div/>".repeat(1000));
	});

	test("limitDepth cuts markup nested deeper than the limit", () => {
		expect(limitDepth("<div><div><div>x", 2)).toBe("<div><div>");
		expect(limitDepth("<div><span></div><div><span></div>x", 2)).toBe("<div><span></div><div><span></div>x");
	});

	test("limitDepth is not fooled by stray closers", () => {
		const cut = limitDepth("<div></x>".repeat(1000), 5);
		expect(cut.split("<div>").length - 1).toBe(5 + 0);
		expect(limitDepth("</div></div></div><div><div>x", 2)).toBe("</div></div></div><div><div>x");
		expect(limitDepth("<div></span></p></a>".repeat(600), 400).length).toBeLessThan("<div></span></p></a>".length * 600);
	});

	test("limitDepth cuts long chains of li, p, td, tr, option, and dd", () => {
		for (const tag of ["li", "p", "td", "th", "tr", "dt", "dd", "option", "thead", "tbody", "tfoot"]) {
			const cut = limitDepth("<" + tag + ">x").length;
			expect(cut).toBeGreaterThan(0);
			const chain = ("<" + tag + ">x").repeat(1000);
			expect([tag, limitDepth(chain, 400).length < chain.length]).toEqual([tag, true]);
		}
	});

	test("limitDepth truncates beyond the tag cap", () => {
		const many = "<b></b>".repeat(60000);
		expect(limitDepth(many)).toBe("<b></b>".repeat(25000));
		expect(limitDepth("<a>".repeat(10) + "</a>".repeat(10), 400, 15)).toBe("<a>".repeat(10) + "</a>".repeat(5));
	});

	test("limitDepth: 1 MiB worst-case pages parse in well under a second", () => {
		const worst: Record<string, string> = {
			div: fit("<div>"),
			span: fit("<span>"),
			li: fit("<li>x"),
			p: fit("<p>"),
			td: fit("<td>x"),
			strayCloser: fit("<div></x>"),
			mixed: fit("<div><p><li><td></b>"),
			noGt: fit("<a "),
			lts: fit("<"),
			ltPairs: fit("<1 <div>"),
			closersOnly: fit("</div>"),
			manyTags: fit("<b></b>"),
			attrs: "<a " + fit('x="<div><div>" ', MIB - 10) + ">",
			unclosedComment: "<!--" + fit("<div>", MIB - 10),
		};
		for (const [name, html] of Object.entries(worst)) {
			const { ms } = timed(html);
			expect([name, ms < 1000]).toEqual([name, true]);
		}
	});

	test("limitDepth: cut pages keep the content before the cut", () => {
		const html = "<title>Kept</title><a href='/kept'>k</a>" + "<li>".repeat(2000) + "<a href='/lost'>l</a>";
		const { facts } = timed(html);
		expect(facts.title).toBe("Kept");
		expect(facts.links.map((l) => l.href)).toEqual(["https://e.example/kept"]);
	});
});

describe("hostile text", () => {
	const MIB = 1024 * 1024;
	const fit = (unit: string, size = MIB) => unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
	const ms = (html: string) => {
		const started = performance.now();
		parsePage(html, "https://e.example/");
		return performance.now() - started;
	};

	test("findEmails finds addresses with punctuation around them and rejects broken ones", () => {
		expect(findEmails("write to a.b+c@sub.example.co.uk, or x@y.io.")).toEqual(["a.b+c@sub.example.co.uk", "x@y.io"]);
		expect(findEmails("no@tld @nolocal.com a@b a@-b.com a@b..com")).toEqual([]);
	});

	test("long single words, digits, symbols, and styles cannot make parsing slow", () => {
		const cases: Record<string, string> = {
			letters: "<p>" + fit("a") + "</p>",
			lettersAt: "<p>" + fit("a@") + "</p>",
			dots: "<p>" + fit("a.") + "</p>",
			digits: "<p>" + fit("1") + "</p>",
			digitsDash: "<p>" + fit("12-") + "</p>",
			dollars: "<p>" + fit("$1,") + "</p>",
			bigStyle: '<p style="' + fit(";height:0;") + '">x</p>',
			bigStyle2: '<p style="' + fit("height:0;width:0;font-size:1px;") + '">x</p>',
			nestedLinks: "<a href='/x'>".repeat(399) + fit("word ", MIB - 5000),
			nestedHeadings: "<h1>".repeat(399) + fit("word ", MIB - 5000),
			deepThenMany: "<div>".repeat(399) + fit("<b></b>", MIB - 5000),
			deepThenInputs: "<div>".repeat(399) + fit("<input name=a>", MIB - 5000),
			manyForms: "<form>".repeat(300) + fit("<input name=a>", MIB - 5000),
		};
		for (const [name, html] of Object.entries(cases)) expect([name, ms(html) < 1000]).toEqual([name, true]);
	});

	test("an over-long style attribute counts as hidden", () => {
		const p = parsePage('<p style="' + "color:red;".repeat(300) + '">secret $9.99</p><p>shown $1.00</p>', "https://e.example/");
		expect(p.prices).toEqual(["$1.00"]);
	});
});
