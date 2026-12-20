import { describe, expect, test } from "bun:test";
import { EARLY_ACCESS } from "../copy";
import { toMarkdown } from "../logic/export";
import { NOT_ENFORCED, TEMPLATES, setParam } from "../logic/rules";
import type { Answers } from "../logic/types";
import { PACKS } from "./index";
import { site } from "./site";

const { compileRules, buildProfile, questions } = site;
const find = (rules: ReturnType<typeof compileRules>, id: string) => rules.find((r) => r.id === id);

describe("site questions", () => {
	test("question count, besides the shared block, is 10 to 14 and ids are unique", () => {
		const own = questions.filter((q) => q.section !== "control");
		expect(own.length).toBeGreaterThanOrEqual(10);
		expect(own.length).toBeLessThanOrEqual(14);
		const ids = questions.map((q) => q.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	test("required ids exist", () => {
		const ids = questions.map((q) => q.id);
		for (const id of ["business_name", "site_platform", "site_control", "weekly_tasks", "price_pct", "go_live", "never_legal", "never_contact", "approver", "never_text", "new_page", "price_change", "banner"]) expect(ids).toContain(id);
	});

	test("weekly tasks offer the six kinds of change", () => {
		const q = questions.find((x) => x.id === "weekly_tasks")!;
		expect(q.options!.map((o) => o.value)).toEqual(["text_images", "prices", "new_pages", "blog", "forms", "navigation"]);
	});

	test("platform options match the checklist keys", () => {
		const q = questions.find((x) => x.id === "site_platform")!;
		expect(q.options!.map((o) => o.value)).toEqual(["wordpress", "shopify", "wix", "squarespace", "static", "unsure"]);
	});

	test("never-without-approval choices recommend yes and three scenarios exist", () => {
		for (const id of ["never_legal", "never_contact"]) expect(questions.find((q) => q.id === id)!.options![0].value).toBe("yes");
		expect(questions.filter((q) => q.kind === "scenario").length).toBe(3);
	});
});

describe("site rules", () => {
	test("price rule carries the answered percent and falls back to 10", () => {
		expect(find(compileRules({ price_pct: "15" }), "price_change")!.text).toBe("Price changes above 15 percent need your approval before they go live.");
		expect(find(compileRules({ price_pct: "abc" }), "price_change")!.params).toEqual({ pct: 10 });
		expect(find(compileRules({}), "price_change")!.params).toEqual({ pct: 10 });
	});

	test("legal text and forms rules are always included, whatever the answers", () => {
		for (const a of [{}, { never_legal: "no", never_contact: "no" }, { new_page: "auto", price_change: "auto", banner: "auto" }] as Answers[]) {
			const rules = compileRules(a);
			expect(find(rules, "legal_text")).toBeDefined();
			expect(find(rules, "forms_contact")).toBeDefined();
			expect(find(rules, "navigation")).toBeDefined();
			expect(find(rules, "price_change")).toBeDefined();
		}
	});

	test("scenario rules appear unless the owner says auto, and a missing answer asks for approval", () => {
		expect(["new_pages", "price_every", "banner"].map((id) => !!find(compileRules({}), id))).toEqual([true, true, true]);
		expect(["new_pages", "price_every", "banner"].map((id) => !!find(compileRules({ new_page: "approve", price_change: "approve", banner: "approve" }), id))).toEqual([true, true, true]);
		expect(["new_pages", "price_every", "banner"].map((id) => !!find(compileRules({ new_page: "auto", price_change: "auto", banner: "auto" }), id))).toEqual([false, false, false]);
	});

	test("an own rule is added from the free text", () => {
		expect(find(compileRules({ never_text: "never change the logo" }), "never_text")!.text).toBe("Your own rule: never change the logo");
		expect(find(compileRules({ never_text: "  " }), "never_text")).toBeUndefined();
	});

	test("the price rule can be adjusted with the shared editor", () => {
		const rules = setParam(compileRules({}), "price_change", "pct", "25");
		expect(find(rules, "price_change")!.text).toContain("25 percent");
		expect(TEMPLATES.price_change.render({ pct: 25 })).toBe(find(rules, "price_change")!.text);
	});
});

describe("site profile and export", () => {
	test("profile names the platform in words and notes who approves and how fast", () => {
		const p = buildProfile({ business_name: "Maple Bakery", site_platform: "wordpress", site_control: "agency", approver: "someone else", go_live: "same day", weekly_tasks: ["prices", "blog"] });
		expect(p.name).toBe("Maple Bakery");
		expect(p.kind).toBe("WordPress website");
		expect(p.summary).toContain("Maple Bakery is a WordPress website.");
		expect(p.summary).toContain("agency or developer");
		expect(p.summary).toContain("approved by someone else");
		expect(p.summary).toContain("the same day");
		expect(p.weekly).toEqual(["Prices", "Blog or news posts"]);
		expect(p.neverList).toEqual(expect.arrayContaining(["Never change legal or footer text without approved text.", "Never change contact details or forms without approval."]));
	});

	test("profile for an unsure platform or no answers still reads well", () => {
		expect(buildProfile({ site_platform: "unsure" }).kind).toBe("website on a platform not yet known");
		const p = buildProfile({});
		expect(p.summary).toBe("Your business is a website on a platform not yet known.");
		expect(p.kind).toBe("website on a platform not yet known");
	});

	test("export starts with the early access statement, has no banned words, and is registered", () => {
		expect(PACKS.site).toBe(site);
		const a = { business_name: "Acme", never_text: "never be rude" };
		const md = toMarkdown(buildProfile(a), compileRules(a));
		expect(md.startsWith(EARLY_ACCESS)).toBe(true);
		for (const w of ["guarantee", "testimonial", "trusted by"]) expect(md.toLowerCase()).not.toContain(w);
	});
});

describe("site brand and javascript rules", () => {
	test("the brand question recommends yes and the rule is always included", () => {
		expect(questions.find((q) => q.id === "never_brand")!.options![0].value).toBe("yes");
		for (const a of [{}, { never_brand: "no" }] as Answers[]) expect(find(compileRules(a), "brand_change")!.text).toBe("Changes to the logo, colours, fonts, or brand wording (name, tagline, slogans) always need your approval.");
		expect(buildProfile({}).neverList).toContain("Never change the logo, colours, fonts, or brand wording without approval.");
	});

	test("separate_javascript is always offered, carries the wording, and says it is not enforced", () => {
		const r = find(compileRules({}), "separate_javascript")!;
		expect(r.text).toBe("Keep JavaScript in separate files. Never put script inside a page or an inline handler.");
		expect(r.note).toBe(NOT_ENFORCED);
	});
});
