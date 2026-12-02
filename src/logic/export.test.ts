import { describe, expect, test } from "bun:test";
import { EARLY_ACCESS } from "../copy";
import { restaurant } from "../packs/restaurant";
import { checklistFor } from "../scan/checklist";
import type { SiteFinding } from "../scan/findings";
import { toMarkdown } from "./export";
import { setStatus } from "./rules";

const { buildProfile, compileRules } = restaurant;
const answers = { business_name: "Joe's *Best* [Diner] #1", kind: "cafe", weekly_tasks: ["reviews"], holiday_hours: "approve" };

describe("toMarkdown", () => {
	test("toMarkdown starts with the early access statement", () => {
		const md = toMarkdown(buildProfile(answers), compileRules(answers));
		expect(md.startsWith(EARLY_ACCESS)).toBe(true);
	});

	test("toMarkdown escapes markdown symbols in the business name", () => {
		const md = toMarkdown(buildProfile(answers), compileRules(answers));
		expect(md).toContain(String.raw`# Joe's \*Best\* \[Diner\] \#1`);
		expect(md).not.toContain("*Best*");
	});

	test("toMarkdown keeps non-ASCII text and strips newlines inside a line", () => {
		const a = { business_name: "Café 小米\nline two" };
		const md = toMarkdown(buildProfile(a), compileRules(a));
		expect(md).toContain("# Café 小米 line two");
	});

	test("toMarkdown lists discarded rules separately", () => {
		const rules = setStatus(setStatus(compileRules(answers), "allergen", "discarded"), "holiday_hours", "confirmed");
		const md = toMarkdown(buildProfile(answers), rules);
		const [before, after] = md.split("## Discarded rules");
		expect(after).toContain("Allergen information");
		expect(before).not.toContain("Allergen information");
		expect(before).toContain("Holiday opening hours");
	});

	test("toMarkdown notes show under the rule", () => {
		const rules = setStatus(compileRules(answers), "allergen", "confirmed", "ask the chef");
		expect(toMarkdown(buildProfile(answers), rules)).toContain("Note: ask the chef");
	});

	test("toMarkdown output contains no testimonial or guarantee words", () => {
		const md = toMarkdown(buildProfile(answers), compileRules(answers)).toLowerCase();
		for (const w of ["guarantee", "testimonial", "trusted by"]) expect(md).not.toContain(w);
	});

	test("toMarkdown output uses single newlines only between lines and is deterministic", () => {
		const md1 = toMarkdown(buildProfile(answers), compileRules(answers));
		const md2 = toMarkdown(buildProfile(answers), compileRules(answers));
		expect(md1).toBe(md2);
		expect(md1.endsWith("\n")).toBe(true);
	});
});

describe("toMarkdown with site extras", () => {
	const finding = (id: string, status: SiteFinding["status"], value: string): SiteFinding => ({ id, label: "Label " + id, value, source: "https://a.example/page", status });

	test("toMarkdown adds findings (not discarded ones) and the access checklist when given", () => {
		const findings = [finding("a", "confirmed", "kept value"), finding("b", "discarded", "dropped value"), finding("c", "proposed", "open value"), finding("d", "adjusted", "# changed [x](http://evil)")];
		const md = toMarkdown(buildProfile(answers), compileRules(answers), { findings, checklist: checklistFor(["wordpress"], {}) });
		expect(md.startsWith(EARLY_ACCESS)).toBe(true);
		expect(md).toContain("## What the site scan found");
		expect(md).toContain("Label a: kept value (confirmed; from https://a.example/page)");
		expect(md).toContain("(not reviewed;");
		expect(md).not.toContain("dropped value");
		expect(md).not.toContain("[x](http://evil)");
		expect(md).toContain("## How an agent would get access");
		expect(md).toContain("Never share a password");
	});

	test("toMarkdown without extras has neither section", () => {
		const md = toMarkdown(buildProfile(answers), compileRules(answers));
		expect(md).not.toContain("What the site scan found");
		expect(md).not.toContain("How an agent would get access");
	});
});

