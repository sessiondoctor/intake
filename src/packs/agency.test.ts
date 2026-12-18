import { describe, expect, test } from "bun:test";
import { EARLY_ACCESS } from "../copy";
import { toMarkdown } from "../logic/export";
import { countStatuses, setParam, setStatus } from "../logic/rules";
import { agency } from "./agency";

const { compileRules, buildProfile, questions } = agency;
const find = (rules: ReturnType<typeof compileRules>, id: string) => rules.find((r) => r.id === id);

const REQUIRED_IDS = [
	"business_name",
	"agency_kind",
	"team_size",
	"client_count",
	"project_value",
	"weekly_tasks",
	"discount_pct",
	"quote_revision_pct",
	"response_time",
	"never_publish",
	"never_client_message",
	"never_scope_change",
	"never_client_data",
	"never_portfolio",
	"never_brand",
	"never_review_reply",
	"never_text",
	"deliverable_ready",
	"invoice_ready",
	"scope_request",
	"payment_reminder",
];

const SCENARIOS = ["deliverable_ready", "invoice_ready", "scope_request", "payment_reminder"];

describe("agency questions", () => {
	test("required ids exist", () => {
		const ids = questions.map((q) => q.id);
		for (const id of REQUIRED_IDS) expect(ids).toContain(id);
	});

	test("four scenarios and eight never questions", () => {
		expect(questions.filter((q) => q.kind === "scenario").length).toBe(4);
		expect(questions.filter((q) => q.section === "never").length).toBe(8);
	});

	test("sign-off options match the brief", () => {
		expect(questions.find((q) => q.id === "never_publish")!.options!.map((o) => o.value)).toEqual(["client", "both", "me"]);
	});
});

describe("agency rules", () => {
	test("publishing without sign-off is always ruled out and the text follows the choice", () => {
		expect(find(compileRules({}), "publish_signoff")!.text).toBe("Client work is never published without sign-off from the client in writing.");
		expect(find(compileRules({ never_publish: "both" }), "publish_signoff")!.text).toContain("you and the client in writing");
		expect(find(compileRules({ never_publish: "me" }), "publish_signoff")!.text).toContain("sign-off from you.");
		expect(find(compileRules({ never_publish: "bogus" }), "publish_signoff")!.text).toContain("the client in writing");
	});

	test("discount and quote revision rules carry the answered percent", () => {
		const rules = compileRules({ discount_pct: "15", quote_revision_pct: "7" });
		expect(find(rules, "discount")!.text).toContain("15 percent");
		expect(find(rules, "quote_revision")!.params.pct).toBe(7);
		for (const bad of ["abc", "", "0", "101", "-5"]) expect(find(compileRules({ discount_pct: bad }), "discount")!.params.pct).toBe(10);
	});

	test("percent rules can be adjusted", () => {
		const next = setParam(compileRules({}), "discount", "pct", 25);
		expect(find(next, "discount")!.text).toContain("25 percent");
		expect(find(next, "discount")!.status).toBe("adjusted");
	});

	test("each never question can switch its rule off", () => {
		const pairs: [string, string, string][] = [
			["never_client_message", "no", "client_message"],
			["never_scope_change", "no", "scope_change"],
			["never_client_data", "ok", "client_data"],
			["never_portfolio", "ok", "portfolio"],
			["never_brand", "no", "brand_change"],
		];
		for (const [q, off, id] of pairs) {
			expect(find(compileRules({}), id)).toBeDefined();
			expect(find(compileRules({ [q]: off }), id)).toBeUndefined();
		}
	});

	test("review rule follows the choice", () => {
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
		expect(find(compileRules({ never_text: "never name a competitor" }), "never_text")!.text).toBe("Your own rule: never name a competitor");
		const r = find(compileRules({ never_text: "y".repeat(800) }), "never_text")!;
		expect(r.text).not.toContain("y".repeat(501));
	});

	test("rules are deterministic, start proposed, and avoid the banned words", () => {
		const a = { discount_pct: "12", invoice_ready: "approve", never_text: "x" };
		expect(compileRules(a)).toEqual(compileRules({ ...a }));
		const rules = compileRules(a);
		expect(rules.every((r) => r.status === "proposed")).toBe(true);
		const all = rules.map((r) => r.text.toLowerCase()).join(" ");
		for (const w of ["guarantee", "legal", "compliant", "lawful"]) expect(all).not.toContain(w);
	});

	test("countStatuses works on agency rules", () => {
		expect(countStatuses(setStatus(compileRules({}), "publish_signoff", "confirmed")).confirmed).toBe(1);
	});
});

describe("agency profile and export", () => {
	test("profile uses the agency kind and owner words", () => {
		const p = buildProfile({ business_name: "Bright", agency_kind: "design", team_size: "2 to 5 people", client_count: "6 to 20 clients", project_value: "5k to 20k", response_time: "4 hours", weekly_tasks: ["status", "invoices"] });
		expect(p.kind).toBe("design");
		expect(p.summary).toContain("Bright is a design agency.");
		expect(p.summary).toContain("Serves: 6 to 20 clients.");
		expect(p.summary).toContain("within 4 hours");
		expect(p.weekly).toEqual(["Send client status updates", "Send invoices and reminders"]);
		expect(buildProfile({ response_time: "same day" }).summary).toContain("the same day");
		expect(buildProfile({}).kind).toBe("consulting");
	});

	test("never list follows the answers and always names sign-off", () => {
		const p = buildProfile({ never_publish: "both", never_client_message: "no", never_scope_change: "no", never_client_data: "ok", never_portfolio: "ok", never_brand: "no", never_review_reply: "never", never_text: "no jokes" });
		expect(p.neverList).toEqual(["Never publish client work without sign-off from you and the client in writing.", "Never reply to bad reviews.", "no jokes"]);
	});

	test("export starts with the early access statement and lists discarded rules separately", () => {
		const a = { business_name: "A *B* [Studio]", invoice_ready: "approve" };
		const rules = setStatus(compileRules(a), "invoice_ready", "discarded");
		const md = toMarkdown(buildProfile(a), rules);
		expect(md.startsWith(EARLY_ACCESS)).toBe(true);
		expect(md).toContain(String.raw`# A \*B\* \[Studio\]`);
		expect(md.split("## Discarded rules")[1]).toContain("Invoices need your approval");
		for (const w of ["guarantee", "testimonial", "trusted by"]) expect(md.toLowerCase()).not.toContain(w);
	});
});

describe("agency brand rule", () => {
	test("the brand rule is on by default and says client brand", () => {
		expect(find(compileRules({}), "brand_change")!.text).toBe("Changes to a client's logo, colours, fonts, or brand wording (name, tagline, slogans) need your approval before they are made.");
		expect(buildProfile({}).neverList).toContain("Never change a client's logo, colours, fonts, or brand wording without approval.");
	});

	test("the agency pack has no javascript rule", () => {
		expect(find(compileRules({}), "separate_javascript")).toBeUndefined();
	});
});
