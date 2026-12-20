import { describe, expect, test } from "bun:test";
import { EARLY_ACCESS } from "../copy";
import { toMarkdown } from "../logic/export";
import { countStatuses, setParam, setStatus } from "../logic/rules";
import type { Answers } from "../logic/types";
import { contractor } from "./contractor";

const { compileRules, buildProfile, questions } = contractor;
const find = (rules: ReturnType<typeof compileRules>, id: string) => rules.find((r) => r.id === id);

const REQUIRED_IDS = [
	"business_name",
	"trade",
	"team_size",
	"service_area",
	"job_value",
	"weekly_tasks",
	"discount_pct",
	"quote_revision_pct",
	"response_time",
	"never_price_change",
	"never_credentials",
	"never_text_customers",
	"never_share_photos",
	"never_review_reply",
	"never_text",
	"gallery_photos",
	"promo_banner",
	"after_hours_lead",
	"quote_revision_request",
	"warranty_claim",
	"financing_change",
];

describe("contractor questions", () => {
	test("required ids exist", () => {
		const ids = questions.map((q) => q.id);
		for (const id of REQUIRED_IDS) expect(ids).toContain(id);
	});

	test("weekly tasks offer the eight tasks", () => {
		const q = questions.find((x) => x.id === "weekly_tasks")!;
		expect(q.options!.length).toBe(8);
	});

	test("trade and job value options match the brief", () => {
		const opt = (id: string) => questions.find((x) => x.id === id)!.options!.map((o) => o.value);
		expect(opt("trade")).toEqual(["deck", "fence", "roofing", "renovation", "landscaping", "other"]);
		expect(opt("job_value")).toEqual(["under 5k", "5k to 20k", "over 20k"]);
		expect(opt("response_time")).toEqual(["5 minutes", "1 hour", "same day"]);
	});

	test("six scenarios and eight never questions", () => {
		expect(questions.filter((q) => q.kind === "scenario").length).toBe(6);
		expect(questions.filter((q) => q.section === "never").length).toBe(8);
	});
});

describe("contractor rules", () => {
	test("discount and quote revision rules carry the answered percent", () => {
		const rules = compileRules({ discount_pct: "15", quote_revision_pct: "7" });
		expect(find(rules, "discount")!.text).toContain("15 percent");
		expect(find(rules, "quote_revision")!.text).toContain("7 percent");
		expect(find(rules, "quote_revision")!.params.pct).toBe(7);
	});

	test("invalid percents fall back to 10", () => {
		for (const bad of ["abc", "", "0", "101", "-5", "NaN"]) {
			const rules = compileRules({ discount_pct: bad, quote_revision_pct: bad });
			expect(find(rules, "discount")!.params.pct).toBe(10);
			expect(find(rules, "quote_revision")!.text).toContain("10 percent");
		}
	});

	test("licence and website contact rules are always included", () => {
		for (const a of [{} as Answers, { never_credentials: "no", never_price_change: "no", never_text_customers: "ok", never_share_photos: "ok" }]) {
			const rules = compileRules(a);
			expect(find(rules, "credentials")!.text).toBe("Licence, insurance, and warranty wording is never changed without text you have approved.");
			expect(find(rules, "website_contact")!.text).toBe("Changes to website forms and contact details always need your approval.");
		}
	});

	test("price range rule is included unless the owner says no", () => {
		expect(find(compileRules({}), "price_range")).toBeDefined();
		expect(find(compileRules({ never_price_change: "yes" }), "price_range")).toBeDefined();
		expect(find(compileRules({ never_price_change: "no" }), "price_range")).toBeUndefined();
	});

	test("customer contact rule shows quiet hours 21:00 to 08:00 and the local rules note", () => {
		const r = find(compileRules({ never_text_customers: "never" }), "customer_contact")!;
		expect(r.params).toEqual({ quiet_start: 21, quiet_end: 8 });
		expect(r.text).toContain("21:00 and 08:00");
		expect(r.text).toContain("Check your local rules before relying on this.");
		expect(find(compileRules({}), "customer_contact")).toBeDefined();
		expect(find(compileRules({ never_text_customers: "ok" }), "customer_contact")).toBeUndefined();
	});

	test("quiet hours are editable and invalid hours fall back", () => {
		const rules = compileRules({});
		const next = setParam(setParam(rules, "customer_contact", "quiet_start", 22), "customer_contact", "quiet_end", 6);
		const r = find(next, "customer_contact")!;
		expect(r.text).toContain("22:00 and 06:00");
		expect(r.status).toBe("adjusted");
		for (const bad of [24, -1, 7.5, Number.NaN, "", "abc"]) {
			expect(find(setParam(rules, "customer_contact", "quiet_start", bad), "customer_contact")!.params.quiet_start).toBe(21);
		}
		expect(find(setParam(rules, "customer_contact", "quiet_start", 0), "customer_contact")!.text).toContain("00:00");
		expect(find(rules, "customer_contact")!.params.quiet_start).toBe(21);
	});

	test("setParam ignores keys the template does not define", () => {
		const rules = compileRules({});
		expect(setParam(rules, "discount", "quiet_start", 5)).toEqual(rules);
		expect(setParam(rules, "credentials", "pct", 5)).toEqual(rules);
	});

	test("review rule follows the owner choice and does not need the weekly task", () => {
		expect(find(compileRules({ never_review_reply: "approve" }), "review")!.text).toContain("need your approval");
		expect(find(compileRules({ never_review_reply: "never" }), "review")!.text).toContain("never answered");
		expect(find(compileRules({ never_review_reply: "auto" }), "review")).toBeUndefined();
	});

	test("customer privacy rule is included unless the owner says ok", () => {
		expect(find(compileRules({}), "customer_privacy")!.text).toContain("never shared without the customer's permission");
		expect(find(compileRules({ never_share_photos: "ok" }), "customer_privacy")).toBeUndefined();
	});

	test("each scenario answered approve becomes a rule and auto does not", () => {
		const ids = ["gallery_photos", "promo_banner", "after_hours_lead", "quote_revision_request", "warranty_claim", "financing_change"];
		const all = compileRules(Object.fromEntries(ids.map((id) => [id, "approve"])));
		for (const id of ids) expect(find(all, id)!.text).toContain("approval");
		const none = compileRules(Object.fromEntries(ids.map((id) => [id, "auto"])));
		for (const id of ids) expect(find(none, id)).toBeUndefined();
	});

	test("owner free text becomes a rule truncated at 500 characters", () => {
		expect(find(compileRules({ never_text: "never mention a competitor" }), "never_text")!.text).toBe("Your own rule: never mention a competitor");
		const r = find(compileRules({ never_text: "y".repeat(800) }), "never_text")!;
		expect(r.text).toContain("y".repeat(500));
		expect(r.text).not.toContain("y".repeat(501));
		expect(find(compileRules({}), "never_text")).toBeUndefined();
	});

	test("rules are deterministic for equal input", () => {
		const a = { discount_pct: "12", gallery_photos: "approve", never_review_reply: "never" };
		expect(compileRules(a)).toEqual(compileRules({ ...a }));
	});

	test("rule texts make no legal claim and avoid the banned words", () => {
		const all = compileRules({ gallery_photos: "approve", never_text: "x" }).map((r) => r.text.toLowerCase()).join(" ");
		for (const w of ["guarantee", "legal", "compliant", "lawful"]) expect(all).not.toContain(w);
	});

	test("countStatuses works on contractor rules", () => {
		const rules = setStatus(compileRules({}), "credentials", "confirmed");
		expect(countStatuses(rules).confirmed).toBe(1);
	});
});

describe("contractor profile and export", () => {
	test("profile uses the trade and owner words", () => {
		const p = buildProfile({ business_name: "Oak Decks", trade: "deck", service_area: "Springfield", job_value: "5k to 20k", response_time: "1 hour", weekly_tasks: ["gallery", "quotes"] });
		expect(p.kind).toBe("deck");
		expect(p.summary).toContain("Oak Decks is a deck contractor.");
		expect(p.summary).toContain("Works in: Springfield.");
		expect(p.summary).toContain("within 1 hour");
		expect(p.weekly).toEqual(["Add project photos to the gallery", "Write quotes and estimates"]);
		expect(buildProfile({ response_time: "same day" }).summary).toContain("the same day");
	});

	test("never list follows the answers and always names the licence wording", () => {
		const p = buildProfile({ never_price_change: "no", never_text_customers: "ok", never_share_photos: "ok", never_review_reply: "never", never_text: "no jokes" });
		expect(p.neverList).toEqual(["Never change licence, insurance, or warranty wording without approved text.", "Never reply to bad reviews.", "no jokes"]);
	});

	test("export starts with the early access statement, escapes the name, and lists discarded rules separately", () => {
		const a = { business_name: "A *B* [Fence]", gallery_photos: "approve" };
		const rules = setStatus(compileRules(a), "gallery_photos", "discarded");
		const md = toMarkdown(buildProfile(a), rules);
		expect(md.startsWith(EARLY_ACCESS)).toBe(true);
		expect(md).toContain(String.raw`# A \*B\* \[Fence\]`);
		expect(md.split("## Discarded rules")[1]).toContain("New project photos");
		for (const w of ["guarantee", "testimonial", "trusted by"]) expect(md.toLowerCase()).not.toContain(w);
	});
});
