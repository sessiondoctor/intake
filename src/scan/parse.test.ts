import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MAX_DEPTH, MAX_TAGS, findEmails, hidingStyle, parsePage } from "./parse";
import { parseRobots } from "./robots";

const fixture = (name: string): string => readFileSync(join(import.meta.dir, "fixtures", name), "utf8");

const AGENT = "SessionDoctorSiteScan/0.1";

describe("parseRobots", () => {
	test("parseRobots honors disallow and allow for the agent and for *", () => {
		const text = [
			"# comment",
			"User-agent: *",
			"Disallow: /private/",
			"Disallow: /tmp",
			"Allow: /private/open/",
			"",
			"User-agent: SessionDoctorSiteScan",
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
		const many = Array.from({ length: 10000 }, (_, i) => `<a href="/p${i}">p${i}</a>`).join("");
		expect(parsePage(many, "https://e.example/").links.length).toBeLessThanOrEqual(500);
		const dups = "<a href='/same'>x</a>".repeat(5000);
		expect(parsePage(dups, "https://e.example/").links.length).toBe(1);
	});
});


describe("parser cost on hostile input", () => {
	const MIB = 1024 * 1024;
	const fit = (unit: string, size = MIB) => unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
	const timed = (html: string) => {
		const started = performance.now();
		const facts = parsePage(html, "https://e.example/");
		return { ms: performance.now() - started, facts };
	};

	test("1 MiB of nesting tricks parses in under a second (mismatched closers, stray closers, long li, p, td chains, tag floods)", () => {
		const worst: Record<string, string> = {
			div: fit("<div>"),
			span: fit("<span>"),
			divSpanCloser: fit("<div><span></div>"),
			strayCloser: fit("<div></x>"),
			strayCloserSpan: fit("<span></div>"),
			li: fit("<li>x"),
			p: fit("<p>"),
			td: fit("<td>x"),
			th: fit("<th>x"),
			tr: fit("<tr>"),
			option: fit("<option>x"),
			dd: fit("<dd>x"),
			mixed: fit("<div><p><li><td></b>"),
			nestedLists: fit("<ul><li>"),
			tagFlood: fit("<b></b>"),
			voidFlood: fit("<br>"),
			noGt: fit("<a "),
			lts: fit("<"),
			ltPairs: fit("<1 <div>"),
			closersOnly: fit("</div>"),
			attrs: "<a " + fit('x="<div><div>" ', MIB - 10) + ">",
			manyAttrs: "<a " + fit("x1 ", MIB - 10) + ">",
			unclosedComment: "<!--" + fit("<div>", MIB - 10),
			unclosedScript: "<script>" + fit("<div>", MIB - 10),
			deepThenMany: "<div>".repeat(399) + fit("<b></b>", MIB - 5000),
			deepThenInputs: "<div>".repeat(399) + fit("<input name=a>", MIB - 5000),
			manyForms: "<form>".repeat(300) + fit("<input name=a>", MIB - 5000),
			nestedLinks: "<a href='/x'>".repeat(399) + fit("word ", MIB - 5000),
			nestedHeadings: "<h1>".repeat(399) + fit("word ", MIB - 5000),
		};
		for (const [name, html] of Object.entries(worst)) {
			const { ms } = timed(html);
			expect([name, ms < 1000]).toEqual([name, true]);
		}
	});

	test("more than the tag cap parse quickly and keep the facts before the cut", () => {
		const html = "<title>Kept</title><a href='/kept'>k</a>" + "<b>x</b>".repeat(MAX_TAGS + 10000) + "<a href='/later'>l</a>";
		const { ms, facts } = timed(html);
		expect(ms).toBeLessThan(500);
		expect(facts.title).toBe("Kept");
		expect(facts.links.map((l) => l.href)).toEqual(["https://e.example/kept"]);
		const below = "<a href='/kept'>k</a>" + "<b>x</b>".repeat(MAX_TAGS - 100) + "<a href='/later'>l</a>";
		expect(parsePage(below, "https://e.example/").links.length).toBe(2);
	});

	test("markup nested deeper than the depth limit is cut, and what came before is kept", () => {
		const html = "<title>Kept</title><a href='/kept'>k</a>" + "<div>".repeat(MAX_DEPTH + 10) + "<a href='/lost'>l</a>";
		expect(parsePage(html, "https://e.example/").links.map((l) => l.href)).toEqual(["https://e.example/kept"]);
		const ok = "<title>Kept</title>" + "<div>".repeat(MAX_DEPTH - 20) + "<a href='/found'>l</a>";
		expect(parsePage(ok, "https://e.example/").links.map((l) => l.href)).toEqual(["https://e.example/found"]);
	});

	test("a mismatched closer cannot hide depth: repeated div-span-closer chains are cut at the limit", () => {
		const html = "<a href='/first'>f</a>" + "<div><span></div>".repeat(5000) + "<a href='/last'>l</a>";
		const facts = parsePage(html, "https://e.example/").links.map((l) => l.href);
		expect(facts[0]).toBe("https://e.example/first");
	});

	test("unclosed li, p, and td runs are handled without losing later links", () => {
		const html = "<ul>" + "<li>a".repeat(3000) + "</ul><a href='/after'>x</a>" + "<table><tr>" + "<td>c".repeat(3000) + "</table><p>one<p>two<a href='/p'>p</a>";
		const facts = parsePage(html, "https://e.example/").links.map((l) => l.href);
		expect(facts).toEqual(["https://e.example/after", "https://e.example/p"]);
	});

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
			entities: "<p>" + fit("&amp;&lt;&#x200B;") + "</p>",
		};
		for (const [name, html] of Object.entries(cases)) expect([name, timed(html).ms < 1000]).toEqual([name, true]);
	});

	test("an over-long style attribute counts as hidden", () => {
		const p = parsePage('<p style="' + "color:red;".repeat(300) + '">secret $9.99</p><p>shown $1.00</p>', "https://e.example/");
		expect(p.prices).toEqual(["$1.00"]);
	});

	test("facts from the static fixture are pinned", () => {
		expect(parsePage(fixture("static.html"), "https://bakery.example/")).toMatchObject({
			url: "https://bakery.example/",
			title: "Maple Street Bakery - fresh bread daily",
			headings: ["Fresh bread, baked every morning", "Today's specials", "Catering"],
			links: [
				{ href: "https://bakery.example/", text: "Maple Street Bakery" },
				{ href: "https://bakery.example/menu.html", text: "Menu" },
				{ href: "https://bakery.example/about/", text: "About us" },
				{ href: "https://bakery.example/contact.html", text: "Contact" },
				{ href: "https://www.instagram.com/maplestreetbakery", text: "Instagram" },
			],
			forms: [{ action: "https://bakery.example/subscribe", method: "post", fields: ["email", "first_name"] }],
			phones: ["(555) 010-2030"],
			emails: ["orders@maplestreetbakery.example", "hello@maplestreetbakery.example"],
			prices: ["$6.50", "$3.25", "$18.00"],
			stackHints: [],
			headerText: "Maple Street Bakery Home Menu About us Contact Instagram Email us",
			footerText: "Copyright 2026 Maple Street Bakery. All rights reserved. 12 Maple Street. Open 7am to 3pm, Tuesday to Sunday.",
		});
	});
});

describe("C5: hiding styles and parse cost", () => {
	const MIB = 1024 * 1024;
	const fit = (unit: string, size = MIB) => unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
	// Best of three after a warm-up run, in CPU time: waiting for a busy machine does not count, the work of a slow parser does.
	const best = (html: string) => {
		parsePage(html, "https://e.example/");
		let fastest = Infinity;
		for (let i = 0; i < 3; i++) {
			const started = process.cpuUsage();
			parsePage(html, "https://e.example/");
			const used = process.cpuUsage(started);
			fastest = Math.min(fastest, (used.user + used.system) / 1000);
		}
		return fastest;
	};

	test("hidingStyle catches the known hiding styles, including comments inside a property name", () => {
		for (const hidden of ["display:none", "DISPLAY : NONE !important", "display/**/:none", "visibility:hidden", "opacity:0", "opacity:0.01", "font-size:0", "font-size:1px", "font-size:.0px", "max-height:0;overflow:hidden", "overflow:hidden;height:0px", "width:0;height:0", "left:-9999px", "position:absolute;text-indent:-9999px", "clip-path:inset(50%)", "clip:rect(0,0,0,0)", "clip:rect(0px, 0px, 0px, 0px)", "transform:scale(0)", "color:transparent", "color:red;display:block;display:none"]) expect([hidden, hidingStyle(hidden)]).toEqual([hidden, true]);
		for (const shown of ["", "color:red", "font-size:16px", "font-size:1.2em", "opacity:1", "opacity:.9", "margin-left:-10px", "left:-20px", "height:0", "overflow:hidden", "width:0", "background:url(data:image/png;base64,AAAA)"]) expect([shown, hidingStyle(shown)]).toEqual([shown, false]);
	});

	test("the style patterns hide text in a real page", () => {
		const html = "<footer>shown" + ["color:transparent", "font-size:1px", "opacity:0.01", "transform:scale(0)", "clip:rect(0,0,0,0)", "left:-999px;position:absolute", "display/**/:none"].map((s, i) => `<p style="${s}">secret${i}</p>`).join("") + "</footer>";
		const p = parsePage(html, "https://e.example/");
		expect(p.footerText).toBe("shown");
	});

	describe("1 MiB worst cases for style and tiny tags each parse in well under 200 ms", () => {
		const style = fit("height:0;", 990);
		const worst: Record<string, string> = {
			styleOn500: Array.from({ length: 500 }, () => `<p style="${style}">x</p>`).join(""),
			styleEverywhere: fit(`<p style="${style}">x</p>`),
			tinyAnchors: fit("<a href=/x>"),
			tinyClosedAnchors: fit("<a>x</a>"),
			openComments: fit("<p style='/*'>"),
			plainColorStyles: fit('<p style="color:red;margin:0">'),
			emailSpam: fit("a@b.c "),
			phones: "<p>" + fit("555-123-4567 ") + "</p>",
			prices: "<p>" + fit("$1 ") + "</p>",
			manyLinks: Array.from({ length: 600 }, (_, i) => `<a href="/p${i}">x</a>`).join("") + fit("<a href=/x>"),
		};
		// One test for each case: together they can pass the 5 s test timeout on a busy machine.
		test.each(Object.entries(worst))("%s", (_name, html) => {
			expect(best(html)).toBeLessThan(200);
		});
	});
});

describe("hiding styles: any hiding declaration counts, in any order", () => {
	test("hidingStyle treats the element as hidden when any declaration hides it, whatever comes after or !important", () => {
		for (const hidden of [
			"display:none !important;display:block",
			"display:none!important; display:block",
			"display:block;display:none",
			"display:none;display:block",
			"visibility:hidden;visibility:visible",
			"visibility:visible;visibility:collapse",
			"DISPLAY:None;Display:BLOCK",
			"Display : NONE ; display : block !IMPORTANT",
			"display/* shown */:none;display:block",
			"display:block;/* hide it */display:none",
			"display:none;/* undo */display:block /* really */",
			"opacity:0;opacity:1",
			"font-size:0;font-size:16px",
			"color:transparent;color:red",
			"height:0;overflow:hidden;height:auto",
			"width:0;height:0;width:100px",
			"left:-9999px;left:0",
		])
			expect([hidden, hidingStyle(hidden)]).toEqual([hidden, true]);
	});

	test("hidingStyle keeps ordinary visible styles visible", () => {
		for (const shown of ["display:block", "display:block !important", "display:inline-block;visibility:visible", "visibility:visible", "opacity:1;font-size:16px;color:red", "overflow:hidden;height:20px", "width:0", "height:0", "margin-left:-10px;left:-20px", "display:none-ish"]) expect([shown, hidingStyle(shown)]).toEqual([shown, false]);
	});

	test("in a real page, text with a hiding declaration followed by a visible one never reaches the findings", () => {
		const styles = ["display:none !important;display:block", "display:block;display:none", "visibility:hidden;visibility:visible", "DISPLAY:NONE;Display:Block", "display/**/:none;display:block"];
		const html = "<footer>shown" + styles.map((s, i) => `<p style="${s}">secret${i}</p>`).join("") + '<p style="display:block">also shown</p></footer>';
		expect(parsePage(html, "https://e.example/").footerText).toBe("shown also shown");
	});
});
