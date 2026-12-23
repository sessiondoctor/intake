import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { ThemeSwitch } from "./components/ThemeSwitch";
import { CHOICES, KEY, attributeFor, choiceFor } from "./theme";
import type { Choice } from "./theme";

const root = join(import.meta.dir, "..");
const read = (...parts: string[]): string => readFileSync(join(root, ...parts), "utf8").replace(/\r\n/g, "\n");

describe("theme choice", () => {
	test("uses the same storage key and choices as the website", () => {
		expect(KEY).toBe("sd-theme");
		expect([...CHOICES]).toEqual(["system", "light", "dark"]);
	});

	test("choiceFor: light and dark are kept, everything else is System", () => {
		expect(choiceFor("light")).toBe("light");
		expect(choiceFor("dark")).toBe("dark");
		for (const v of [null, undefined, "", "system", "Dark", "blue"]) expect(choiceFor(v)).toBe("system");
	});

	test("attributeFor: null for System, the choice otherwise", () => {
		expect(attributeFor("system")).toBeNull();
		expect(attributeFor("light")).toBe("light");
		expect(attributeFor("dark")).toBe("dark");
	});

	test("round trip: every choice survives attribute then choice", () => {
		for (const c of CHOICES) expect(choiceFor(attributeFor(c))).toBe(c);
	});
});

describe("ThemeSwitch", () => {
	test("renders a labelled group of three buttons", () => {
		const html = renderToString(<ThemeSwitch />);
		expect(html).toContain('role="group"');
		expect(html).toContain('aria-label="Colour theme"');
		expect(html.match(/<button type="button"/g)?.length).toBe(3);
		for (const name of ["System", "Light", "Dark"]) expect(html).toContain(`>${name}</button>`);
	});

	test.each(CHOICES.map((c) => [c] as [Choice]))("only %s is pressed when it is the choice", (choice) => {
		const html = renderToString(<ThemeSwitch initial={choice} />);
		expect(html.match(/aria-pressed="true"/g)?.length).toBe(1);
		const pressed = html.match(/aria-pressed="true"[^>]*>([^<]*)</)?.[1];
		expect(pressed?.toLowerCase()).toBe(choice);
	});

	test("System is pressed by default", () => {
		expect(renderToString(<ThemeSwitch />)).toMatch(/aria-pressed="true"[^>]*>System</);
	});
});

describe("index.html and theme.js", () => {
	const html = read("index.html");
	const script = read("public", "theme.js");

	test("theme.js is a classic external script in head before the stylesheet and the app", () => {
		const tag = '<script src="%BASE_URL%theme.js"></script>';
		expect(html).toContain(tag);
		const head = html.slice(0, html.indexOf("</head>"));
		expect(head).toContain(tag);
		expect(head.indexOf(tag)).toBeLessThan(head.indexOf("<title>"));
		expect(html.indexOf(tag)).toBeLessThan(html.indexOf("/src/main.tsx"));
	});

	test("no inline script, no inline style, no handler attributes", () => {
		for (const m of html.matchAll(/<script\b[^>]*>/g)) expect(m[0]).toContain("src=");
		for (const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) expect(m[1]).toBe("");
		expect(html).not.toMatch(/\sstyle=|\son[a-z]+=/);
	});

	test("theme.js reads sd-theme, sets only data-theme, and guards storage", () => {
		expect(script).toContain('"sd-theme"');
		expect(script).toContain('setAttribute("data-theme"');
		expect(script).toContain("try {");
		expect(script).not.toContain("classList");
		expect(script).not.toMatch(/localStorage\.(set|remove)Item/);
	});

	test("theme.js applies light and dark, leaves System alone", () => {
		const run = (stored: string | null): string | null => {
			let attr: string | null = null;
			const document = { documentElement: { setAttribute: (_: string, v: string) => (attr = v) } };
			const localStorage = { getItem: () => stored };
			new Function("document", "localStorage", script)(document, localStorage);
			return attr;
		};
		expect(run("light")).toBe("light");
		expect(run("dark")).toBe("dark");
		expect(run(null)).toBeNull();
		expect(run("blue")).toBeNull();
	});
});

describe("brand tokens", () => {
	const tokens = read("src", "brand-tokens.css");
	const block = (open: string): Record<string, string> => {
		const start = tokens.indexOf(open);
		const body = tokens.slice(tokens.indexOf("{", start) + 1, tokens.indexOf("}", start));
		return Object.fromEntries([...body.matchAll(/(--[a-z-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!]));
	};

	test("light values are pinned", () => {
		expect(block(":root {")).toEqual({ "--ink": "#1B2430", "--muted": "#475262", "--bg": "#FFFBF2", "--card": "#FFFFFF", "--line": "#E3D6BA", "--accent": "#B93A08", "--accent-ink": "#FFFFFF", "--ok": "#166534" });
	});

	const dark = { "--ink": "#F3F4F6", "--muted": "#B9C1CD", "--bg": "#14181F", "--card": "#1E242E", "--line": "#3A4352", "--accent": "#FF9A5C", "--accent-ink": "#1A1208", "--ok": "#6EE7A0" };

	test("dark values are pinned for the system preference and the explicit choice", () => {
		expect(block(':root:not([data-theme="light"])')).toEqual(dark);
		expect(block(':root[data-theme="dark"]')).toEqual(dark);
		expect(tokens).toContain("@media (prefers-color-scheme: dark)");
	});

	test("says it is generated and must not be edited by hand", () => {
		expect(tokens.split("\n")[0]).toMatch(/^\/\* Generated from the SessionDoctor brand kit\. Do not edit by hand/);
	});

	test("matches the website generated file when that checkout is next to this one", () => {
		const site = join(root, "..", "sessiondoctor-website", "brand", "generated", "intake-tokens.css");
		if (!existsSync(site)) return;
		const original = readFileSync(site, "utf8").replace(/\r\n/g, "\n");
		expect(tokens.split("\n").slice(1).join("\n")).toBe(original);
	});
});

describe("links", () => {
	const css = read("src", "index.css").replace(/\/\*[\s\S]*?\*\//g, "");
	const rule = (selector: string): string => css.slice(css.indexOf(selector + " {"), css.indexOf("}", css.indexOf(selector + " {")));

	test("links and visited links use the accent token, not the browser blue or purple", () => {
		expect(css).toContain("a,\na:visited {");
		expect(rule("a:visited")).toContain("color: var(--accent);");
		expect(rule("a:visited")).toContain("text-decoration: underline;");
	});

	test("hover keeps the underline and uses a theme token", () => {
		expect(rule("a:hover")).toContain("color: var(--ink);");
	});

	test("accent on card and accent-ink on accent are at least 4.5:1 in both schemes", () => {
		const lum = (h: string): number => {
			const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
			return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
		};
		const ratio = (a: string, b: string): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
		expect(ratio("#B93A08", "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
		expect(ratio("#FF9A5C", "#1E242E")).toBeGreaterThanOrEqual(4.5);
		expect(ratio("#FF9A5C", "#14181F")).toBeGreaterThanOrEqual(4.5);
		expect(ratio("#B93A08", "#FFFBF2")).toBeGreaterThanOrEqual(4.5);
	});
});

describe("index.css colours", () => {
	// Only a colour inside var() or one of these is allowed; the focus ring blue has no brand token. #fff and #000 are for the print block only (checked below).
	const allowed = ["#1c64f2", "#fff", "#000"];
	const named = "white|black|red|green|blue|gray|grey|orange|yellow|purple|silver|navy|teal|maroon|olive|lime|aqua|fuchsia";
	const colour = new RegExp(`#[0-9a-fA-F]{3,8}\\b|\\b(rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch)\\(|:\\s*(${named})\\b|\\b(${named})\\s*[;,]`, "g");
	const css = read("src", "index.css").replace(/\/\*[\s\S]*?\*\//g, "");
	const lines = css.split("\n").filter((l) => !/^\s*--danger:/.test(l));

	test("no hard-coded colour outside the allow-list and the --danger token", () => {
		const found = lines.flatMap((l) => (l.match(colour) ?? []).filter((c) => !allowed.includes(c.toLowerCase())));
		expect(found).toEqual([]);
	});

	test("white and black appear only inside the print block, which is always light", () => {
		const screen = css.slice(0, css.indexOf("@media print"));
		expect(screen).not.toMatch(/#fff\b|#000\b/);
		expect(css.slice(css.indexOf("@media print"))).toMatch(/#fff/);
	});

	test("the check sees a hard-coded colour", () => {
		for (const bad of ["color: #fff;", "background: rgb(1, 2, 3);", "color: white;", "border: 1px solid black;"]) expect(bad.match(colour)).not.toBeNull();
		for (const ok of ["color: var(--ink);", "background: color-mix(in srgb, var(--accent) 12%, var(--card));"]) expect(ok.match(colour)).toBeNull();
	});

	test("the defaults are not repeated: index.css defines no brand token", () => {
		for (const name of ["--ink", "--muted", "--bg", "--card", "--line", "--accent", "--accent-ink", "--ok"]) expect(css).not.toMatch(new RegExp(`^\\s*${name}:`, "m"));
	});

	test("--danger has a light and a dark value", () => {
		expect(css).toMatch(/^:root \{\n\t--danger: #B42318;/m);
		expect(css.match(/--danger: #FFA198;/g)?.length).toBe(2);
	});

	test("no button uses --ink as a background with a fixed light text colour", () => {
		expect(css).toMatch(/background: var\(--ink\);\n\tcolor: var\(--bg\);/);
	});
});
