import { describe, expect, test } from "bun:test";
import { EARLY_ACCESS } from "../copy";
import { toMarkdown } from "../logic/export";
import { adjustRule, setStatus, setParam, TEMPLATES } from "../logic/rules";
import type { Answers } from "../logic/types";
import { property } from "./property";

const { compileRules, buildProfile, questions } = property;
const find = (rules: ReturnType<typeof compileRules>, id: string) => rules.find((r) => r.id === id);
const SCENARIOS = ["emergency_repair", "entry_notice", "lease_renewal", "listing_change", "owner_statement", "owner_payout"];

describe("property questions", () => {
	test("shared and core ids exist", () => {
		const ids = questions.map((q) => q.id);
		for (const id of ["business_name", "portfolio", "weekly_tasks", "repair_limit", "never_review_reply", "never_text", ...SCENARIOS]) expect(ids).toContain(id);
	});

	test("repair limit is a choice of dollar tiers so the percent note never shows", () => {
		const q = questions.find((x) => x.id === "repair_limit")!;
		expect(q.kind).toBe("choice");
		expect(q.options!.map((o) => o.value)).toEqual(["100", "250", "500", "1000", "2500"]);
		expect(questions.some((x) => x.kind === "number")).toBe(false);
	});

	test("weekly tasks offer eight tasks, six scenarios, eight never questions", () => {
		expect(questions.find((x) => x.id === "weekly_tasks")!.options!.length).toBe(8);
		expect(questions.filter((q) => q.kind === "scenario").map((q) => q.id)).toEqual(SCENARIOS);
		expect(questions.filter((q) => q.section === "never").length).toBe(8);
	});
});

describe("property rules", () => {
	test("repair limit carries the chosen amount", () => {
		const r = find(compileRules({ repair_limit: "1000" }), "repair_limit")!;
		expect(r.params).toEqual({ amount: 1000 });
		expect(r.text).toBe("Repairs and maintenance that cost more than $1000 need your approval before they are ordered.");
	});

	test("invalid or missing repair limits fall back to 500", () => {
		for (const bad of [undefined, "", "abc", "0", "-5", "2.5", "1000001"]) {
			expect(find(compileRules({ repair_limit: bad as string }), "repair_limit")!.params.amount).toBe(500);
		}
	});

	test("repair limit is editable and bad edits are refused", () => {
		const rules = compileRules({});
		const next = setParam(rules, "repair_limit", "amount", 750);
		expect(find(next, "repair_limit")!.text).toContain("$750");
		expect(find(next, "repair_limit")!.status).toBe("adjusted");
		expect(find(setParam(rules, "repair_limit", "amount", "abc"), "repair_limit")!.params.amount).toBe(500);
		expect(find(setParam(rules, "repair_limit", "pct", 5), "repair_limit")!.params.amount).toBe(500);
		const bad = adjustRule(rules, find(rules, "repair_limit")!, { amount: "0" }, "");
		expect(bad.ok).toBe(false);
		expect(bad.errors.amount).toContain("whole number from 1 to 1000000");
		expect(adjustRule(rules, find(rules, "repair_limit")!, { amount: "300" }, "").ok).toBe(true);
		expect(TEMPLATES.repair_limit.render({ amount: 20 })).toContain("$20");
	});

	test("eviction and rent change rules are always included", () => {
		for (const a of [{} as Answers, { never_vendor_change: "no", never_late_notice: "no", never_deposit: "no", never_tenant_details: "ok" }]) {
			const rules = compileRules(a);
			expect(find(rules, "eviction_notice")!.text).toContain("always handled by a person");
			expect(find(rules, "rent_change")!.text).toContain("always need your approval");
		}
	});

	test("optional rules follow the owner and default to included", () => {
		const cases: [string, string, string][] = [
			["vendor_change", "never_vendor_change", "no"],
			["late_notice", "never_late_notice", "no"],
			["deposit_deduction", "never_deposit", "no"],
			["tenant_privacy", "never_tenant_details", "ok"],
		];
		for (const [rule, question, off] of cases) {
			expect(find(compileRules({}), rule)).toBeDefined();
			expect(find(compileRules({ [question]: "yes" }), rule)).toBeDefined();
			expect(find(compileRules({ [question]: off }), rule)).toBeUndefined();
		}
	});

	test("review rule follows the owner choice", () => {
		expect(find(compileRules({ never_review_reply: "approve" }), "review")!.text).toContain("need your approval");
		expect(find(compileRules({ never_review_reply: "never" }), "review")!.text).toContain("never answered");
		expect(find(compileRules({ never_review_reply: "auto" }), "review")).toBeUndefined();
	});

	test("each scenario answered approve becomes a rule and auto does not", () => {
		const all = compileRules(Object.fromEntries(SCENARIOS.map((id) => [id, "approve"])));
		for (const id of SCENARIOS) expect(find(all, id)!.text).toContain("approval");
		const none = compileRules(Object.fromEntries(SCENARIOS.map((id) => [id, "auto"])));
		for (const id of SCENARIOS) expect(find(none, id)).toBeUndefined();
	});

	test("owner free text becomes a rule truncated at 500 characters", () => {
		expect(find(compileRules({ never_text: "never promise a move-in date" }), "never_text")!.text).toBe("Your own rule: never promise a move-in date");
		const r = find(compileRules({ never_text: "y".repeat(800) }), "never_text")!;
		expect(r.text).toContain("y".repeat(500));
		expect(r.text).not.toContain("y".repeat(501));
		expect(find(compileRules({}), "never_text")).toBeUndefined();
	});

	test("rules are deterministic and make no claim of law", () => {
		const a = { repair_limit: "250", emergency_repair: "approve", never_review_reply: "never" };
		expect(compileRules(a)).toEqual(compileRules({ ...a }));
		const all = compileRules({ ...a, never_text: "x" }).map((r) => r.text.toLowerCase()).join(" ");
		for (const w of ["guarantee", "legal", "compliant", "lawful"]) expect(all).not.toContain(w);
	});
});

describe("property profile and export", () => {
	test("profile uses the owner words and the repair limit", () => {
		const p = buildProfile({ business_name: "Elm Rentals", portfolio: "apartment buildings", units: "20 to 100 units", ownership: "owned by other people", service_area: "Springfield", repair_limit: "250", response_time: "4 hours", weekly_tasks: ["maintenance", "rent"] });
		expect(p.kind).toBe("apartment buildings");
		expect(p.summary).toContain("Elm Rentals manages apartment buildings.");
		expect(p.summary).toContain("Located in: Springfield.");
		expect(p.summary).toContain("Repairs above $250 wait for approval.");
		expect(p.summary).toContain("within 4 hours");
		expect(p.weekly).toEqual(["Answer maintenance requests", "Follow up on late rent"]);
		expect(buildProfile({ response_time: "same day" }).summary).toContain("the same day");
		expect(buildProfile({}).summary).toContain("Repairs above $500");
	});

	test("never list always names evictions and rent and follows the answers", () => {
		const p = buildProfile({ never_vendor_change: "no", never_deposit: "no", never_tenant_details: "ok", never_review_reply: "never", never_text: "no jokes" });
		expect(p.neverList).toEqual(["Never handle eviction notices, court papers, or lease terminations without a person.", "Never change rent without approval.", "Never reply to bad reviews.", "no jokes"]);
	});

	test("export starts with the early access statement, escapes the name, and lists discarded rules separately", () => {
		const a = { business_name: "A *B* [Rentals]", emergency_repair: "approve" };
		const rules = setStatus(compileRules(a), "emergency_repair", "discarded");
		const md = toMarkdown(buildProfile(a), rules);
		expect(md.startsWith(EARLY_ACCESS)).toBe(true);
		expect(md).toContain(String.raw`# A \*B\* \[Rentals\]`);
		expect(md.split("## Discarded rules")[1]).toContain("Emergency repairs");
		for (const w of ["guarantee", "testimonial", "trusted by"]) expect(md.toLowerCase()).not.toContain(w);
	});
});
