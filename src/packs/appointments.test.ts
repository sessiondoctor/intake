import { describe, expect, test } from "bun:test";
import { EARLY_ACCESS } from "../copy";
import { toMarkdown } from "../logic/export";
import { setParam, setStatus } from "../logic/rules";
import type { Answers } from "../logic/types";
import { appointments } from "./appointments";

const { compileRules, buildProfile, questions } = appointments;
const find = (rules: ReturnType<typeof compileRules>, id: string) => rules.find((r) => r.id === id);
const SCENARIOS = ["client_reschedule", "calendar_block", "hours_change", "package_change", "client_message", "waitlist_offer"];

describe("appointments questions", () => {
	test("shared and core ids exist", () => {
		const ids = questions.map((q) => q.id);
		for (const id of ["business_name", "business_type", "weekly_tasks", "discount_pct", "never_fee_waiver", "never_review_reply", "never_text", ...SCENARIOS]) expect(ids).toContain(id);
	});

	test("business type options cover salons, studios, clinics, and trainers", () => {
		const q = questions.find((x) => x.id === "business_type")!;
		expect(q.options!.map((o) => o.value)).toEqual(["salon", "studio", "clinic", "personal training", "other service"]);
	});

	test("weekly tasks offer eight tasks, six scenarios, nine never questions", () => {
		expect(questions.find((x) => x.id === "weekly_tasks")!.options!.length).toBe(8);
		expect(questions.filter((q) => q.kind === "scenario").map((q) => q.id)).toEqual(SCENARIOS);
		expect(questions.filter((q) => q.section === "never").length).toBe(9);
	});
});

describe("appointments rules", () => {
	test("fee waiver rule is included unless the owner says no", () => {
		expect(find(compileRules({}), "fee_waiver")!.text).toBe("Waiving or refunding a cancellation or no-show fee always needs your approval.");
		expect(find(compileRules({ never_fee_waiver: "yes" }), "fee_waiver")).toBeDefined();
		expect(find(compileRules({ never_fee_waiver: "no" }), "fee_waiver")).toBeUndefined();
	});

	test("deposit refund and client privacy follow the owner and default to included", () => {
		const cases: [string, string, string][] = [
			["deposit_refund", "never_deposit_refund", "no"],
			["client_privacy", "never_health_details", "ok"],
		];
		for (const [rule, question, off] of cases) {
			expect(find(compileRules({}), rule)).toBeDefined();
			expect(find(compileRules({ [question]: off }), rule)).toBeUndefined();
		}
	});

	test("discount rule carries the answered percent and falls back to 10", () => {
		const r = find(compileRules({ discount_pct: "15" }), "discount")!;
		expect(r.params.pct).toBe(15);
		expect(r.text).toContain("15 percent");
		for (const bad of ["abc", "", "0", "101", "-5"]) expect(find(compileRules({ discount_pct: bad }), "discount")!.params.pct).toBe(10);
	});

	test("client contact rule shows quiet hours, is editable, and is dropped when the owner says ok", () => {
		const rules = compileRules({});
		const r = find(rules, "customer_contact")!;
		expect(r.params).toEqual({ quiet_start: 21, quiet_end: 8 });
		expect(r.text).toContain("21:00 and 08:00");
		expect(find(setParam(rules, "customer_contact", "quiet_start", 22), "customer_contact")!.text).toContain("22:00");
		expect(find(compileRules({ never_text_clients: "ok" }), "customer_contact")).toBeUndefined();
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
		expect(find(compileRules({ never_text: "never double book" }), "never_text")!.text).toBe("Your own rule: never double book");
		const r = find(compileRules({ never_text: "y".repeat(800) }), "never_text")!;
		expect(r.text).toContain("y".repeat(500));
		expect(r.text).not.toContain("y".repeat(501));
		expect(find(compileRules({}), "never_text")).toBeUndefined();
	});

	test("rules are deterministic and make no claim of law", () => {
		const a = { discount_pct: "12", client_reschedule: "approve", never_review_reply: "never" };
		expect(compileRules(a)).toEqual(compileRules({ ...a }));
		const all = compileRules({ ...a, never_text: "x" }).map((r) => r.text.toLowerCase()).join(" ");
		for (const w of ["guarantee", "legal", "compliant", "lawful"]) expect(all).not.toContain(w);
	});
});

describe("appointments profile and export", () => {
	test("profile uses the business type and owner words", () => {
		const p = buildProfile({ business_name: "Calm Studio", business_type: "studio", team_size: "2 to 5 people", location: "Springfield", booking_style: "online", cancel_notice: "24 hours", response_time: "1 hour", weekly_tasks: ["reminders", "waitlist"] });
		expect(p.kind).toBe("studio");
		expect(p.summary).toContain("Calm Studio is a studio business.");
		expect(p.summary).toContain("Based in: Springfield.");
		expect(p.summary).toContain("Cancellation notice asked for: 24 hours.");
		expect(p.summary).toContain("within 1 hour");
		expect(p.weekly).toEqual(["Send appointment reminders", "Fill empty slots from the waitlist"]);
		expect(buildProfile({ response_time: "same day" }).summary).toContain("the same day");
	});

	test("never list follows the answers", () => {
		expect(buildProfile({}).neverList).toEqual([
			"Never waive or refund a cancellation or no-show fee without approval.",
			"Never refund a deposit or payment without approval.",
			"Never mention health, treatment, or personal details in client messages.",
			"Never text clients without their agreement.",
		]);
		const p = buildProfile({ never_fee_waiver: "no", never_deposit_refund: "no", never_health_details: "ok", never_text_clients: "ok", never_review_reply: "never", never_text: "no jokes" });
		expect(p.neverList).toEqual(["Never reply to bad reviews.", "no jokes"]);
	});

	test("export starts with the early access statement, escapes the name, and lists discarded rules separately", () => {
		const a: Answers = { business_name: "A *B* [Salon]", client_reschedule: "approve" };
		const rules = setStatus(compileRules(a), "client_reschedule", "discarded");
		const md = toMarkdown(buildProfile(a), rules);
		expect(md.startsWith(EARLY_ACCESS)).toBe(true);
		expect(md).toContain(String.raw`# A \*B\* \[Salon\]`);
		expect(md.split("## Discarded rules")[1]).toContain("Moving a client's booking");
		for (const w of ["guarantee", "testimonial", "trusted by"]) expect(md.toLowerCase()).not.toContain(w);
	});
});
