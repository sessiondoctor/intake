import { describe, expect, test } from "bun:test";
import { DEFAULT_PCT } from "../logic/rules";
import type { Answers } from "../logic/types";
import { compileFor, profileFor, skippedFor } from "./compile";
import { PACKS } from "./index";
import { restaurant } from "./restaurant";
import { rulesOf } from "./rulemap";
import { shop } from "./shop";
import { site } from "./site";

const idsOf = (rules: { id: string }[]): string[] => rules.map((r) => r.id);
const pct = (rules: { id: string; params: Record<string, number> }[], id: string): number | undefined => rules.find((r) => r.id === id)?.params.pct;

describe("compileFor: hidden by a condition", () => {
	test("without Prices the price rule is absent and no default is applied", () => {
		const rules = compileFor(restaurant, { business_name: "Cafe", weekly_tasks: ["menu"] }, []);
		expect(idsOf(rules)).not.toContain("price_change");
		expect(idsOf(rules)).toContain("discount");
	});

	test("with Prices the rule is there, with the typed value", () => {
		expect(pct(compileFor(restaurant, { weekly_tasks: ["prices"], price_pct: "25" }, []), "price_change")).toBe(25);
	});

	test("with Prices and a blank answer the default still applies", () => {
		expect(pct(compileFor(restaurant, { weekly_tasks: ["prices"] }, []), "price_change")).toBe(DEFAULT_PCT);
		expect(pct(compileFor(restaurant, { weekly_tasks: ["prices"], price_pct: "" }, []), "price_change")).toBe(DEFAULT_PCT);
	});

	test("a typed answer for a question that is now hidden is ignored, not applied", () => {
		const answers: Answers = { weekly_tasks: ["menu"], price_pct: "40" };
		expect(idsOf(compileFor(restaurant, answers, []))).not.toContain("price_change");
		expect(answers.price_pct).toBe("40");
	});

	test("skipping Prices hides the percent question and drops its rule", () => {
		expect(idsOf(compileFor(restaurant, { weekly_tasks: ["prices"], price_pct: "25" }, ["weekly_tasks"]))).not.toContain("price_change");
	});

	test("shop and site follow the same condition", () => {
		expect(idsOf(compileFor(shop, { weekly_tasks: ["refunds"] }, []))).not.toContain("price_change");
		expect(idsOf(compileFor(shop, { weekly_tasks: ["prices"] }, []))).toContain("price_change");
		expect(idsOf(compileFor(site, { weekly_tasks: ["blog"] }, []))).not.toContain("price_change");
		expect(idsOf(compileFor(site, { weekly_tasks: ["prices"] }, []))).toContain("price_change");
	});
});

describe("compileFor: skipped", () => {
	test("a skipped number question gives no rule and no default; unskipped and blank gives the default", () => {
		expect(idsOf(compileFor(restaurant, {}, ["discount_pct"]))).not.toContain("discount");
		expect(pct(compileFor(restaurant, {}, []), "discount")).toBe(DEFAULT_PCT);
	});

	test("a skipped number question drops the rule even when a value was typed first", () => {
		expect(idsOf(compileFor(restaurant, { discount_pct: "30" }, ["discount_pct"]))).not.toContain("discount");
		expect(pct(compileFor(restaurant, { discount_pct: "30" }, []), "discount")).toBe(30);
	});

	test("a skipped scenario drops its rule, and so does one that would otherwise be on by default", () => {
		expect(idsOf(compileFor(restaurant, { holiday_hours: "approve" }, []))).toContain("holiday_hours");
		expect(idsOf(compileFor(restaurant, { holiday_hours: "approve" }, ["holiday_hours"]))).not.toContain("holiday_hours");
		expect(idsOf(compileFor(site, {}, []))).toContain("price_every");
		expect(idsOf(compileFor(site, {}, ["price_change"]))).not.toContain("price_every");
	});

	test("a skipped question whose rule is always proposed drops that rule too", () => {
		expect(idsOf(compileFor(restaurant, {}, []))).toContain("allergen");
		expect(idsOf(compileFor(restaurant, {}, ["never_allergen"]))).not.toContain("allergen");
	});

	test("a skipped question with no rule changes no rule", () => {
		expect(idsOf(compileFor(restaurant, {}, ["team_size", "customers"]))).toEqual(idsOf(compileFor(restaurant, {}, [])));
	});

	test("skipping nothing and hiding nothing equals the pack's own compile", () => {
		for (const pack of Object.values(PACKS)) {
			const a: Answers = { business_name: "X", weekly_tasks: pack.questions.find((q) => q.id === "weekly_tasks")!.options!.map((o) => o.value) };
			expect(compileFor(pack, a, [])).toEqual(pack.compileRules(a));
		}
	});

	test("every number question that feeds a rule, in every pack: skipped drops, blank defaults", () => {
		for (const pack of Object.values(PACKS)) {
			const all: Answers = { weekly_tasks: pack.questions.find((q) => q.id === "weekly_tasks")!.options!.map((o) => o.value) };
			for (const q of pack.questions.filter((x) => x.kind === "number" && rulesOf(pack.id, x.id).length > 0)) {
				const before = idsOf(compileFor(pack, all, []));
				const after = idsOf(compileFor(pack, all, [q.id]));
				expect([pack.id, q.id, after.length < before.length]).toEqual([pack.id, q.id, true]);
			}
		}
	});

	test("an omitted rule is simply absent from the list that is sent: valid ids, no placeholder", () => {
		const rules = compileFor(restaurant, { weekly_tasks: ["menu"] }, ["discount_pct"]);
		for (const r of rules) expect(r.id).toMatch(/^[A-Za-z0-9_-]{1,100}$/);
		expect(JSON.stringify(rules)).not.toContain("null");
	});
});

describe("profileFor", () => {
	test("a hidden or skipped answer does not reach the profile", () => {
		const a: Answers = { business_name: "Cafe", kind: "bakery", never_text: "never post staff photos", weekly_tasks: ["menu"] };
		expect(profileFor(restaurant, a, []).neverList).toContain("never post staff photos");
		expect(profileFor(restaurant, a, ["never_text"]).neverList).not.toContain("never post staff photos");
		expect(profileFor(restaurant, a, ["kind"]).kind).toBe("food business");
	});

	test("the name is never dropped", () => {
		expect(profileFor(restaurant, { business_name: "Cafe" }, ["business_name"]).name).toBe("Cafe");
	});
});

describe("skippedFor", () => {
	test("lists the skips with how many rules each drops, and not hidden questions", () => {
		const items = skippedFor(restaurant, { weekly_tasks: ["menu"] }, ["discount_pct", "team_size", "price_pct"]);
		expect(items.map((i) => [i.id, i.ruleCount])).toEqual([
			["team_size", 0],
			["discount_pct", 1],
		]);
		expect(items[1].prompt).toBe(restaurant.questions.find((q) => q.id === "discount_pct")!.prompt);
	});

	test("nothing skipped lists nothing", () => {
		expect(skippedFor(restaurant, {}, [])).toEqual([]);
	});
});

describe("the handoff", () => {
	test("rules with omitted entries are accepted by the server check and build a valid onboard body", async () => {
		const { cleanRules } = await import("../logic/validate");
		const { buildOnboardBody } = await import("../onboard");
		const rules = compileFor(restaurant, { business_name: "Cafe", weekly_tasks: ["menu"] }, ["discount_pct", "never_allergen"]);
		expect(cleanRules(rules)).not.toBeNull();
		const body = buildOnboardBody({ email: "a@b.example", consentVersion: "v", session: "s", pack: "restaurant", profile: profileFor(restaurant, { business_name: "Cafe" }, []), rules });
		expect(body?.rules.length).toBe(rules.length);
		expect(JSON.stringify(body?.rules)).not.toContain("allergen");
	});
});
