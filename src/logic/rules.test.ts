import { describe, expect, test } from "bun:test";
import { restaurant } from "../packs/restaurant";
import { TEMPLATES, adjustErrors, adjustRule, checkParam, countStatuses, fixed, percentNote, setParam, setStatus, withParams, withPct, withoutRules } from "./rules";

const { compileRules } = restaurant;

const find = (rules: ReturnType<typeof compileRules>, id: string) => rules.find((r) => r.id === id);

describe("compileRules", () => {
	test("compileRules produces a price rule with the answered percent", () => {
		const r = find(compileRules({ price_pct: "15" }), "price_change")!;
		expect(r.text).toContain("15 percent");
		expect(r.params.pct).toBe(15);
		expect(r.status).toBe("proposed");
	});

	test("compileRules falls back to 10 for a non-numeric percent", () => {
		for (const bad of ["abc", "", "0", "101", "-5", "NaN", "Infinity"]) {
			const r = find(compileRules({ price_pct: bad }), "price_change")!;
			expect(r.params.pct).toBe(10);
			expect(r.text).toContain("10 percent");
		}
	});

	test("compileRules falls back to 10 when the percent is missing", () => {
		expect(find(compileRules({}), "discount")!.params.pct).toBe(10);
	});

	test("compileRules always includes the allergen rule", () => {
		const r = find(compileRules({}), "allergen")!;
		expect(r.text).toBe("Allergen information is never changed without text you have approved.");
	});

	test("compileRules includes the review rule only when reviews is a weekly task", () => {
		expect(find(compileRules({ weekly_tasks: ["menu"] }), "review")).toBeUndefined();
		expect(find(compileRules({ weekly_tasks: ["reviews"] }), "review")).toBeDefined();
	});

	test("review rule follows the owner choice", () => {
		const w = ["reviews"];
		expect(find(compileRules({ weekly_tasks: w, never_review_reply: "never" }), "review")!.text).toContain("never answered");
		expect(find(compileRules({ weekly_tasks: w, never_review_reply: "auto" }), "review")).toBeUndefined();
	});

	test("compileRules includes the holiday hours rule when answered approve", () => {
		expect(find(compileRules({ holiday_hours: "approve" }), "holiday_hours")).toBeDefined();
		expect(find(compileRules({ holiday_hours: "auto" }), "holiday_hours")).toBeUndefined();
	});

	test("other scenarios and never statements compile to rules", () => {
		const rules = compileRules({
			refund_request: "approve",
			special_post: "approve",
			supplier_price: "approve",
			customer_photo: "approve",
			never_promise: "no",
			never_text: "never mention a competitor",
		});
		for (const id of ["refund_request", "special_post", "supplier_price", "customer_photo", "never_promise", "never_text"]) {
			expect(find(rules, id)).toBeDefined();
		}
		expect(find(rules, "never_text")!.text).toContain("never mention a competitor");
	});

	test("allergen rule can be dropped only when the owner explicitly allows changes", () => {
		expect(find(compileRules({ never_allergen: "yes" }), "allergen")).toBeDefined();
	});

	test("compileRules is deterministic for equal input", () => {
		const a = { price_pct: "15", weekly_tasks: ["reviews"], holiday_hours: "approve" };
		expect(compileRules(a)).toEqual(compileRules({ ...a }));
	});

	test("rule ids are unique", () => {
		const rules = compileRules({ weekly_tasks: ["reviews"], holiday_hours: "approve", refund_request: "approve" });
		expect(new Set(rules.map((r) => r.id)).size).toBe(rules.length);
	});

	test("free text rule is truncated at 500 characters", () => {
		const r = find(compileRules({ never_text: "y".repeat(800) }), "never_text")!;
		expect(r.text).toContain("y".repeat(500));
		expect(r.text).not.toContain("y".repeat(501));
	});
});

describe("setStatus", () => {
	test("setStatus returns a new array and leaves the input unchanged", () => {
		const rules = compileRules({});
		const before = JSON.stringify(rules);
		const next = setStatus(rules, "allergen", "confirmed", "ok");
		expect(next).not.toBe(rules);
		expect(JSON.stringify(rules)).toBe(before);
		const r = find(next, "allergen")!;
		expect(r.status).toBe("confirmed");
		expect(r.note).toBe("ok");
	});

	test("setStatus ignores an unknown id", () => {
		const rules = compileRules({});
		expect(setStatus(rules, "nope", "confirmed")).toEqual(rules);
	});
});

describe("setParam", () => {
	test("setParam rewrites the text and marks the rule adjusted", () => {
		const rules = compileRules({ price_pct: "15" });
		const next = setParam(rules, "price_change", "pct", 20);
		const r = find(next, "price_change")!;
		expect(r.text).toContain("20 percent");
		expect(r.status).toBe("adjusted");
		expect(find(rules, "price_change")!.params.pct).toBe(15);
	});

	test("setParam with an invalid percent falls back to 10", () => {
		const next = setParam(compileRules({}), "discount", "pct", Number.NaN);
		expect(find(next, "discount")!.params.pct).toBe(10);
	});
});

describe("countStatuses", () => {
	test("countStatuses counts all four states", () => {
		let rules = compileRules({ holiday_hours: "approve" });
		rules = setStatus(rules, "allergen", "confirmed");
		rules = setStatus(rules, "holiday_hours", "discarded");
		rules = setParam(rules, "price_change", "pct", 5);
		const c = countStatuses(rules);
		expect(c.confirmed).toBe(1);
		expect(c.discarded).toBe(1);
		expect(c.adjusted).toBe(1);
		expect(c.proposed).toBe(rules.length - 3);
	});
});

describe("loud parameter checks (adjust and typed numbers)", () => {
	const rule = withPct("discount", 10);

	test("checkParam accepts numbers in range and says what is accepted otherwise", () => {
		const spec = TEMPLATES.discount.params.pct;
		for (const ok of ["1", "10", " 100 ", 55.5, "0.5e2"]) expect([ok, checkParam(spec, ok)]).toEqual([ok, null]);
		for (const bad of ["abc", "", "  ", "0", "101", "-5", "1e999", "NaN", null, undefined, {}]) expect([bad, checkParam(spec, bad)]).toEqual([bad, "Enter a number from 1 to 100."]);
		expect(checkParam(TEMPLATES.customer_contact.params.quiet_start, "7.5")).toBe("Enter a whole number from 0 to 23.");
		expect(checkParam(TEMPLATES.customer_contact.params.quiet_start, "23")).toBeNull();
	});

	test("adjustErrors lists the bad parameters by key", () => {
		const quiet = withParams("customer_contact", { quiet_start: 21, quiet_end: 8 });
		expect(adjustErrors(quiet, { quiet_start: "abc", quiet_end: "7" })).toEqual({ quiet_start: "Enter a whole number from 0 to 23." });
		expect(adjustErrors(quiet, { quiet_start: "21", quiet_end: "8" })).toEqual({});
		expect(adjustErrors(fixed("x", "text"), {})).toEqual({});
	});

	test("adjustRule with a bad value changes nothing and reports the error", () => {
		const rules = [rule, fixed("other", "Other.")];
		const result = adjustRule(rules, rule, { pct: "abc" }, "a note");
		expect(result.ok).toBe(false);
		expect(result.rules).toBe(rules);
		expect(result.errors).toEqual({ pct: "Enter a number from 1 to 100." });
		expect(rules[0].status).toBe("proposed");
		expect(rules[0].text).toContain("10 percent");
	});

	test("adjustRule with a good value updates the text, the status, and the note", () => {
		const result = adjustRule([rule], rule, { pct: "25" }, " mine ");
		expect(result.ok).toBe(true);
		expect(result.errors).toEqual({});
		expect(result.rules[0]).toMatchObject({ status: "adjusted", note: "mine", params: { pct: 25 } });
		expect(result.rules[0].text).toContain("25 percent");
		const fixedRule = fixed("legal", "Legal text.");
		expect(adjustRule([fixedRule], fixedRule, {}, "only a note").rules[0]).toMatchObject({ status: "adjusted", note: "only a note" });
	});

	test("percentNote says nothing for blank or good numbers and names the value used otherwise", () => {
		for (const quiet of ["", "  ", "10", "100", "1"]) expect([quiet, percentNote(quiet)]).toEqual([quiet, null]);
		for (const bad of ["abc", "0", "101", "-3", "1e999"]) expect([bad, percentNote(bad)]).toEqual([bad, "That is not a number from 1 to 100. If you continue we will use 10."]);
	});
});

describe("withoutRules", () => {
	test("removes the named rules, keeps the rest in order, and changes nothing else", () => {
		const rules = compileRules({ price_pct: "15" });
		const out = withoutRules(rules, ["price_change", "nothing_here"]);
		expect(out.map((r) => r.id)).toEqual(rules.map((r) => r.id).filter((id) => id !== "price_change"));
		expect(out[0]).toBe(rules.find((r) => r.id !== "price_change")!);
		expect(rules.length).toBe(out.length + 1);
	});

	test("no ids removes nothing", () => {
		const rules = compileRules({});
		expect(withoutRules(rules, [])).toEqual(rules);
	});
});
