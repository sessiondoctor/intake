import { describe, expect, test } from "bun:test";
import { EARLY_ACCESS } from "../copy";
import { toMarkdown } from "../logic/export";
import { NOT_ENFORCED, countStatuses, setStatus } from "../logic/rules";
import type { Answers } from "../logic/types";
import { software } from "./software";

const { compileRules, buildProfile, questions } = software;
const find = (rules: ReturnType<typeof compileRules>, id: string) => rules.find((r) => r.id === id);

const REQUIRED_IDS = [
	"business_name",
	"project_kind",
	"team_setup",
	"environments",
	"answers_to",
	"weekly_tasks",
	"spend_limit",
	"done_definition",
	"report_style",
	"never_destructive",
	"never_secrets_ci",
	"never_customer_message",
	"never_post_public",
	"never_shared_state",
	"never_brand",
	"never_review_reply",
	"never_text",
	"agent_blocked",
	"agent_handoff",
	"agent_idle",
	"dependency_update",
];

const SCENARIOS = ["agent_blocked", "agent_handoff", "agent_idle", "dependency_update"];

describe("software questions", () => {
	test("required ids exist", () => {
		const ids = questions.map((q) => q.id);
		for (const id of REQUIRED_IDS) expect(ids).toContain(id);
	});

	test("four scenarios and ten never questions", () => {
		expect(questions.filter((q) => q.kind === "scenario").length).toBe(4);
		expect(questions.filter((q) => q.section === "never").length).toBe(10);
	});

	test("project kind and answers to options", () => {
		const opt = (id: string) => questions.find((x) => x.id === id)!.options!.map((o) => o.value);
		expect(opt("project_kind")).toContain("agent team");
		expect(opt("answers_to")).toEqual(["me", "lead", "named", "unsure"]);
	});
});

describe("software rules", () => {
	test("production deploys, silent waiting, report back, answer next, and escalation are always asked for", () => {
		const cases: Answers[] = [{}, { never_destructive: "no", never_secrets_ci: "no", never_customer_message: "ok", never_post_public: "ok", never_shared_state: "no" }];
		for (const a of cases) {
			const rules = compileRules(a);
			expect(find(rules, "prod_deploy")!.text).toBe("Deploys to production always need your approval.");
			expect(find(rules, "no_silent_wait")!.text).toContain("never waits silently");
			expect(find(rules, "report_back")!.text).toContain("what it did and what comes next");
			expect(find(rules, "answer_next")!.text).toContain("said was coming next");
			expect(find(rules, "escalation")).toBeDefined();
			expect(find(rules, "done")).toBeDefined();
		}
	});

	test("each never question can switch its rule off", () => {
		const pairs: [string, string, string][] = [
			["never_destructive", "no", "destructive"],
			["never_secrets_ci", "no", "secrets_ci"],
			["never_customer_message", "ok", "customer_message"],
			["never_post_public", "ok", "public_post"],
			["never_shared_state", "no", "shared_state"],
			["never_brand", "no", "brand_change"],
		];
		for (const [q, off, id] of pairs) {
			expect(find(compileRules({}), id)).toBeDefined();
			expect(find(compileRules({ [q]: off }), id)).toBeUndefined();
		}
	});

	test("spending rule carries the answered limit and asks about everything when the answer is unusable", () => {
		expect(find(compileRules({ spend_limit: "50" }), "spend")!.text).toContain("above 50 dollars a day");
		expect(find(compileRules({ spend_limit: "12.9" }), "spend")!.text).toContain("above 12 dollars a day");
		for (const bad of ["", "abc", "0", "-5", "NaN", "0.5"]) expect(find(compileRules({ spend_limit: bad }), "spend")!.text).toBe("Any spending on cloud, paid APIs, and model tokens needs your approval.");
	});

	test("done and report rules follow the answers and have defaults", () => {
		const r = compileRules({ done_definition: "it runs in production and is checked", report_style: "once a day" });
		expect(find(r, "done")!.text).toBe("Work counts as done only when it runs in production and is checked.");
		expect(find(r, "report_back")!.text).toContain("once a day");
		expect(find(compileRules({}), "done")!.text).toContain("the tests pass and it is reviewed");
		expect(find(compileRules({}), "report_back")!.text).toContain("after each piece of work");
	});

	test("escalation names who the agents answer to", () => {
		expect(find(compileRules({ answers_to: "lead" }), "escalation")!.text).toContain("the lead agent");
		expect(find(compileRules({ answers_to: "named" }), "escalation")!.text).toContain("named person");
		expect(find(compileRules({ answers_to: "bogus" }), "escalation")!.text).toContain("asks you");
	});

	test("review rule follows the choice", () => {
		expect(find(compileRules({ never_review_reply: "approve" }), "review")!.text).toContain("need your approval");
		expect(find(compileRules({ never_review_reply: "never" }), "review")!.text).toContain("never answered");
		expect(find(compileRules({ never_review_reply: "auto" }), "review")).toBeUndefined();
	});

	test("each scenario answered approve becomes a rule and auto does not", () => {
		const all = compileRules(Object.fromEntries(SCENARIOS.map((id) => [id, "approve"])));
		for (const id of SCENARIOS) expect(find(all, id)).toBeDefined();
		const none = compileRules(Object.fromEntries(SCENARIOS.map((id) => [id, "auto"])));
		for (const id of SCENARIOS) expect(find(none, id)).toBeUndefined();
	});

	test("owner free text becomes a rule truncated at 500 characters", () => {
		expect(find(compileRules({ never_text: "never touch billing" }), "never_text")!.text).toBe("Your own rule: never touch billing");
		const r = find(compileRules({ never_text: "y".repeat(800) }), "never_text")!;
		expect(r.text).toContain("y".repeat(500));
		expect(r.text).not.toContain("y".repeat(501));
	});

	test("rules are deterministic, start proposed, and avoid the banned words", () => {
		const a = { spend_limit: "20", agent_idle: "approve", never_text: "x" };
		expect(compileRules(a)).toEqual(compileRules({ ...a }));
		const rules = compileRules(a);
		expect(rules.every((r) => r.status === "proposed")).toBe(true);
		const all = rules.map((r) => r.text.toLowerCase()).join(" ");
		for (const w of ["guarantee", "legal", "compliant", "lawful"]) expect(all).not.toContain(w);
	});

	test("countStatuses works on software rules", () => {
		expect(countStatuses(setStatus(compileRules({}), "prod_deploy", "confirmed")).confirmed).toBe(1);
	});
});

describe("software profile and export", () => {
	test("profile uses the project kind and the answers", () => {
		const p = buildProfile({ business_name: "Atlas", project_kind: "agent team", team_setup: "many agents under supervision", environments: "staging and production", answers_to: "lead", weekly_tasks: ["deploys", "bugfix"] });
		expect(p.kind).toBe("agent team");
		expect(p.summary).toContain("Atlas is a project of kind: agent team.");
		expect(p.summary).toContain("Environments: staging and production.");
		expect(p.summary).toContain("Agents answer to: the lead agent");
		expect(p.weekly).toEqual(["Deploy releases", "Fix bugs"]);
		expect(buildProfile({}).kind).toBe("software");
	});

	test("never list follows the answers and always names production and silent waiting", () => {
		const p = buildProfile({ never_destructive: "no", never_secrets_ci: "no", never_customer_message: "ok", never_post_public: "ok", never_shared_state: "no", never_brand: "no", never_review_reply: "never", never_text: "no jokes" });
		expect(p.neverList).toEqual(["Never deploy to production without approval.", "Never reply to bad reviews.", "Never wait silently; say why work stopped and what is needed.", "no jokes"]);
		expect(buildProfile({}).neverList.length).toBe(8);
	});

	test("export starts with the early access statement and lists discarded rules separately", () => {
		const a = { business_name: "A *B* [App]", agent_idle: "approve" };
		const rules = setStatus(compileRules(a), "agent_idle", "discarded");
		const md = toMarkdown(buildProfile(a), rules);
		expect(md.startsWith(EARLY_ACCESS)).toBe(true);
		expect(md).toContain(String.raw`# A \*B\* \[App\]`);
		expect(md.split("## Discarded rules")[1]).toContain("says it is free");
		for (const w of ["guarantee", "testimonial", "trusted by"]) expect(md.toLowerCase()).not.toContain(w);
	});
});

describe("software brand and javascript rules", () => {
	test("the brand rule is on by default and names the product brand", () => {
		expect(find(compileRules({}), "brand_change")!.text).toBe("Changes to the product logo, colours, fonts, or brand wording (name, tagline, slogans) need your approval first.");
		expect(buildProfile({}).neverList).toContain("Never change the product logo, colours, fonts, or brand wording without approval.");
	});

	test("separate_javascript is always offered, carries the wording, and says it is not enforced", () => {
		const cases: Answers[] = [{}, { never_brand: "no" }];
		for (const a of cases) {
			const r = find(compileRules(a), "separate_javascript")!;
			expect(r.text).toBe("Keep JavaScript in separate files. Never put script inside a page or an inline handler.");
			expect(r.note).toBe(NOT_ENFORCED);
		}
	});
});
