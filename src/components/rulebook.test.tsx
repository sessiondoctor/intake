import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { CLOSING_TEXT, FOOTER_TEXT, NOT_ENFORCED_NOTE, cleanPreparedFor, formatDate, rulebookGroups } from "../logic/rulebook";
import type { Rule } from "../logic/rules";
import { serializeSaved } from "../logic/saved";
import { PACKS } from "../packs";
import { Exit } from "./Exit";
import { Results } from "./Results";
import { PrintControl, Rulebook } from "./Rulebook";

const noop = () => undefined;
const profile = { name: "Maple Street Bakery", kind: "Bakery", weekly: ["Order flour"], neverList: ["Spend money"], summary: "A small bakery." };
const rule = (id: string, status: Rule["status"], text: string, note?: string): Rule => ({ id, status, text, params: {}, ...(note ? { note } : {}) });
const rules: Rule[] = [rule("a", "confirmed", "Rule A confirmed"), rule("b", "adjusted", "Rule B adjusted", "my own words"), rule("c", "proposed", "Rule C proposed"), rule("d", "discarded", "Rule D discarded")];
const read = (...p: string[]) => readFileSync(join(import.meta.dir, "..", ...p), "utf8");

describe("rulebook logic", () => {
	test("groups follow the export order, drop discarded rules and empty groups", () => {
		expect(rulebookGroups(rules).map((g) => [g.title, g.rules.map((r) => r.id)])).toEqual([["Confirmed rules", ["a"]], ["Adjusted rules", ["b"]], ["Not reviewed yet", ["c"]]]);
		expect(rulebookGroups([rule("d", "discarded", "x")])).toEqual([]);
	});

	test("formatDate is the local calendar day, zero padded", () => {
		expect(formatDate(new Date(2026, 0, 5))).toBe("2026-01-05");
		expect(formatDate(new Date(2026, 11, 22))).toBe("2026-12-22");
	});

	test("cleanPreparedFor collapses white space and caps the length", () => {
		expect(cleanPreparedFor("  Ann \n  Lee ")).toBe("Ann Lee");
		expect(cleanPreparedFor("x".repeat(500)).length).toBe(200);
	});
});

describe("rulebook view", () => {
	const html = renderToString(<Rulebook profile={profile} rules={rules} preparedFor="Zed Quill" date="2026-12-22" />);

	test("title, business, date, prepared for, profile", () => {
		expect(html).toContain("<h1>Agent rulebook</h1>");
		expect(html).toContain("Maple Street Bakery");
		expect(html).toContain("Date: <!-- -->2026-12-22");
		expect(html).toContain("Prepared for: <!-- -->Zed Quill");
		expect(html).toContain("Order flour");
		expect(html).toContain("Spend money");
	});

	test("exact closing box text and footer", () => {
		expect(CLOSING_TEXT).toBe("These rules are read by your agent. They are not enforced by SessionDoctor. This page is a record of what you chose on the date above.");
		expect(FOOTER_TEXT).toBe("Prepared with SessionDoctor, sessiondoctor.com");
		expect(html).toContain(`<p class="rb-closing">${CLOSING_TEXT}</p>`);
		expect(html).toContain(`<p class="rb-footer">${FOOTER_TEXT}</p>`);
	});

	test("discarded rules are excluded, not reviewed rules are marked, every rule has the not-enforced note", () => {
		expect(html).not.toContain("Rule D discarded");
		expect(html).toContain("Not reviewed yet");
		expect(html).toContain("Rule C proposed");
		expect(html.split(NOT_ENFORCED_NOTE).length - 1).toBe(3);
		expect(html).toContain("Your note: <!-- -->my own words");
	});

	test("no Prepared for line when the name is empty", () => {
		expect(renderToString(<Rulebook profile={profile} rules={rules} preparedFor="  " date="d" />)).not.toContain("Prepared for:");
	});
});

describe("print button on both screens", () => {
	test("rules review screen", () => {
		const html = renderToString(<Results profile={profile} rules={rules} onRules={noop} track={noop} onBack={noop} onNext={noop} />);
		expect(html).toContain("Print or save as PDF");
		expect(html).toContain(CLOSING_TEXT);
	});

	test("exit screen, next to the Markdown download", () => {
		const html = renderToString(<Exit pack={PACKS.shop} profile={profile} rules={rules} session="s1" track={noop} onBack={noop} />);
		expect(html).toContain("Print or save as PDF");
		expect(html.indexOf("Download profile and rules")).toBeLessThan(html.indexOf("Print or save as PDF"));
		expect(html.indexOf("Print or save as PDF")).toBeLessThan(html.indexOf("Create your workspace"));
	});

	test("the control starts with an empty name and the field says it is never saved or sent", () => {
		const html = renderToString(<PrintControl profile={profile} rules={rules} />);
		expect(html).toContain("never saved or sent");
		expect(html).not.toContain("Prepared for: ");
	});
});

describe("prepared for stays in memory", () => {
	test("saved progress has only answers, step and skipped", () => {
		expect(Object.keys(JSON.parse(serializeSaved({ answers: {}, step: 0, skipped: [] }))).sort()).toEqual(["answers", "skipped", "step"]);
	});

	test("the rulebook source never stores, sends, or tracks", () => {
		const src = read("components", "Rulebook.tsx") + read("logic", "rulebook.ts");
		for (const word of ["fetch", "localStorage", "sessionStorage", "writeStore", "serializeSaved", "api(", "track", "sendBeacon", "XMLHttpRequest"]) expect([word, src.includes(word)]).toEqual([word, false]);
	});

	test("the workspace request body and the handoff never mention the name", () => {
		const exit = read("components", "Exit.tsx");
		const body = exit.split("\n").filter((l) => l.includes("JSON.stringify"));
		expect(body.length).toBeGreaterThan(0);
		for (const l of body) expect(l.toLowerCase()).not.toContain("prepared");
		expect(read("App.tsx").toLowerCase()).not.toContain("preparedfor");
		expect(read("logic", "export.ts").toLowerCase()).not.toContain("prepared");
	});
});

describe("print stylesheet", () => {
	const css = read("index.css");
	const print = css.slice(css.indexOf("@media print"));

	test("the rulebook is hidden on screen and shown in print", () => {
		expect(css).toMatch(/\.rulebook \{\s+display: none;/);
		expect(print).toMatch(/\.rulebook \{\s+display: block;/);
	});

	test("controls, banners, forms and navigation are hidden in print", () => {
		const hide = print.slice(0, print.indexOf("display: none !important;"));
		for (const sel of [".card > :not(.rulebook)", ".page > :not(.card)", ".gap-banner", ".theme-switch", "nav", "form", "button", ".button"]) expect([sel, hide.includes(sel)]).toEqual([sel, true]);
	});

	test("black on white, readable size, rules and the closing box never split, links shown", () => {
		expect(print).toContain("background: #fff !important");
		expect(print).toContain("color: #000 !important");
		expect(print).toMatch(/font: 11\.5pt/);
		expect(print).toMatch(/\.rb-rule \{[^}]*break-inside: avoid/);
		expect(print).toMatch(/\.rb-closing \{[^}]*break-inside: avoid/);
		expect(print).toContain("attr(href)");
	});
});
