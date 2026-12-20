import { describe, expect, test } from "bun:test";
import { EARLY_ACCESS } from "../copy";
import { toMarkdown } from "../logic/export";
import { adjustErrors, countStatuses, setParam, setStatus } from "../logic/rules";
import type { Answers } from "../logic/types";
import { shop } from "./shop";

const { compileRules, buildProfile, questions } = shop;
const find = (rules: ReturnType<typeof compileRules>, id: string) => rules.find((r) => r.id === id);

const SCENARIOS = ["late_refund", "sold_out", "listing_edit", "supplier_reorder", "angry_customer", "chargeback_case"];

describe("shop questions", () => {
	test("required ids exist", () => {
		const ids = questions.map((q) => q.id);
		for (const id of ["business_name", "shop_type", "weekly_tasks", "refund_amount", "discount_pct", "price_change_pct", "supplier_amount", "never_review_reply", "never_text", ...SCENARIOS]) expect(ids).toContain(id);
	});

	test("weekly tasks offer the eight tasks", () => {
		expect(questions.find((x) => x.id === "weekly_tasks")!.options!.length).toBe(8);
	});

	test("six scenarios, eight never questions, four number questions", () => {
		expect(questions.filter((q) => q.kind === "scenario").map((q) => q.id)).toEqual(SCENARIOS);
		expect(questions.filter((q) => q.section === "never").length).toBe(8);
		expect(questions.filter((q) => q.kind === "number").length).toBe(4);
	});
});

describe("shop rules", () => {
	test("the refund rule is always included and carries the answered amount", () => {
		for (const a of [{} as Answers, { never_coupons: "no", never_cancel_shipped: "no", never_customer_data: "ok" }]) expect(find(compileRules(a), "refund_amount")).toBeDefined();
		const r = find(compileRules({ refund_amount: "120" }), "refund_amount")!;
		expect(r.params).toEqual({ amount: 120 });
		expect(r.text).toBe("Refunds above 120 need your approval before they are paid.");
	});

	test("invalid amounts fall back", () => {
		for (const bad of ["abc", "", "0", "-5", "1.5", "2000000", "NaN"]) {
			const rules = compileRules({ refund_amount: bad, supplier_amount: bad });
			expect(find(rules, "refund_amount")!.params.amount).toBe(50);
			expect(find(rules, "supplier_spend")!.params.amount).toBe(500);
		}
	});

	test("percent rules carry the answered percent and fall back to 10", () => {
		const rules = compileRules({ discount_pct: "15", price_change_pct: "7" });
		expect(find(rules, "discount")!.text).toContain("15 percent");
		expect(find(rules, "price_change")!.params.pct).toBe(7);
		expect(find(compileRules({ discount_pct: "abc" }), "discount")!.params.pct).toBe(10);
	});

	test("amounts are editable, bad edits fall back, and bad forms are reported", () => {
		const rules = compileRules({});
		const next = setParam(rules, "refund_amount", "amount", 75);
		expect(find(next, "refund_amount")!.text).toContain("above 75");
		expect(find(next, "refund_amount")!.status).toBe("adjusted");
		expect(find(setParam(rules, "refund_amount", "amount", "abc"), "refund_amount")!.params.amount).toBe(50);
		expect(setParam(rules, "refund_amount", "pct", 5)).toEqual(rules);
		expect(adjustErrors(find(rules, "supplier_spend")!, { amount: "0" }).amount).toContain("whole number");
		expect(adjustErrors(find(rules, "supplier_spend")!, { amount: "900" })).toEqual({});
	});

	test("supplier spend rule carries the answered amount", () => {
		expect(find(compileRules({ supplier_amount: "2500" }), "supplier_spend")!.text).toBe("Supplier orders above 2500 need your approval before they are placed.");
	});

	test("payout settings rule is always included", () => {
		for (const a of [{} as Answers, { never_customer_data: "ok" }]) expect(find(compileRules(a), "payout_settings")!.text).toBe("Payment and payout settings are never changed by an agent.");
	});

	test("coupon, shipped cancellation, and privacy rules are included unless the owner says no or ok", () => {
		expect(find(compileRules({}), "coupon_codes")).toBeDefined();
		expect(find(compileRules({ never_coupons: "yes" }), "coupon_codes")).toBeDefined();
		expect(find(compileRules({ never_coupons: "no" }), "coupon_codes")).toBeUndefined();
		expect(find(compileRules({}), "cancel_shipped")).toBeDefined();
		expect(find(compileRules({ never_cancel_shipped: "no" }), "cancel_shipped")).toBeUndefined();
		expect(find(compileRules({}), "customer_privacy")).toBeDefined();
		expect(find(compileRules({ never_customer_data: "ok" }), "customer_privacy")).toBeUndefined();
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
		expect(find(compileRules({ never_text: "never refund a custom order" }), "never_text")!.text).toBe("Your own rule: never refund a custom order");
		const r = find(compileRules({ never_text: "y".repeat(800) }), "never_text")!;
		expect(r.text).toContain("y".repeat(500));
		expect(r.text).not.toContain("y".repeat(501));
		expect(find(compileRules({}), "never_text")).toBeUndefined();
	});

	test("rules are deterministic, unique, and start as proposed", () => {
		const a = { refund_amount: "80", late_refund: "approve", never_review_reply: "never" };
		const rules = compileRules(a);
		expect(rules).toEqual(compileRules({ ...a }));
		expect(new Set(rules.map((r) => r.id)).size).toBe(rules.length);
		expect(rules.every((r) => r.status === "proposed")).toBe(true);
	});

	test("rule texts make no legal claim and avoid the banned words", () => {
		const all = compileRules({ ...Object.fromEntries(SCENARIOS.map((id) => [id, "approve"])), never_text: "x" }).map((r) => r.text.toLowerCase()).join(" ");
		for (const w of ["guarantee", "legal", "compliant", "lawful"]) expect(all).not.toContain(w);
	});

	test("countStatuses works on shop rules", () => {
		expect(countStatuses(setStatus(compileRules({}), "refund_amount", "confirmed")).confirmed).toBe(1);
	});
});

describe("shop profile and export", () => {
	test("profile uses the shop type and owner words", () => {
		const p = buildProfile({ business_name: "Oak Mugs", shop_type: "handmade goods", team_size: "just me", order_volume: "under 100", refund_amount: "60", weekly_tasks: ["refunds", "listings"] });
		expect(p.kind).toBe("handmade goods");
		expect(p.summary).toContain("Oak Mugs is an online shop selling handmade goods.");
		expect(p.summary).toContain("Orders per month: under 100.");
		expect(p.summary).toContain("Refunds above 60 need approval.");
		expect(p.weekly).toEqual(["Handle refunds and returns", "Update product listings"]);
		expect(buildProfile({}).summary).toContain("selling products");
	});

	test("never list follows the answers and always names payout settings", () => {
		const p = buildProfile({ never_cancel_shipped: "no", never_customer_data: "ok", never_review_reply: "never", never_text: "no jokes" });
		expect(p.neverList).toEqual(["Never change payment or payout settings.", "Never reply to bad reviews.", "no jokes"]);
	});

	test("export starts with the early access statement, escapes the name, and lists discarded rules separately", () => {
		const a = { business_name: "A *B* [Shop]", late_refund: "approve" };
		const md = toMarkdown(buildProfile(a), setStatus(compileRules(a), "late_refund", "discarded"));
		expect(md.startsWith(EARLY_ACCESS)).toBe(true);
		expect(md).toContain(String.raw`# A \*B\* \[Shop\]`);
		expect(md.split("## Discarded rules")[1]).toContain("after the return window");
		for (const w of ["guarantee", "testimonial", "trusted by"]) expect(md.toLowerCase()).not.toContain(w);
	});
});
