import { describe, expect, test } from "bun:test";
import { EARLY_ACCESS } from "../copy";
import { toMarkdown } from "../logic/export";
import { adjustErrors, countStatuses, setParam, setStatus } from "../logic/rules";
import type { Answers } from "../logic/types";
import { bookkeeping } from "./bookkeeping";

const { compileRules, buildProfile, questions } = bookkeeping;
const find = (rules: ReturnType<typeof compileRules>, id: string) => rules.find((r) => r.id === id);

const SCENARIOS = ["deadline_extension", "missing_documents", "payment_run", "access_request", "client_question"];

describe("bookkeeping questions", () => {
	test("required ids exist", () => {
		const ids = questions.map((q) => q.id);
		for (const id of ["business_name", "practice_type", "weekly_tasks", "payment_amount", "journal_amount", "reviewer", "never_filing_review", "never_review_reply", "never_text", ...SCENARIOS]) expect(ids).toContain(id);
	});

	test("weekly tasks offer the eight tasks and the firm kinds match the brief", () => {
		expect(questions.find((x) => x.id === "weekly_tasks")!.options!.length).toBe(8);
		expect(questions.find((x) => x.id === "practice_type")!.options!.map((o) => o.value)).toEqual(["bookkeeping", "accounting", "legal", "consulting", "other professional"]);
	});

	test("five scenarios and nine never questions", () => {
		expect(questions.filter((q) => q.kind === "scenario").map((q) => q.id)).toEqual(SCENARIOS);
		expect(questions.filter((q) => q.section === "never").length).toBe(9);
	});
});

describe("bookkeeping rules", () => {
	test("the filing review rule is always included and follows the reviewer choice", () => {
		for (const a of [{} as Answers, { never_client_send: "no", never_client_data: "no", never_access: "ok", never_filing_review: "me" }]) expect(find(compileRules(a), "filing_review")).toBeDefined();
		expect(find(compileRules({}), "filing_review")!.text).toBe("Nothing is filed or submitted for a client without review by a second person first.");
		expect(find(compileRules({ never_filing_review: "second" }), "filing_review")!.text).toContain("second person");
		expect(find(compileRules({ never_filing_review: "me" }), "filing_review")!.text).toBe("Nothing is filed or submitted for a client without your review first.");
	});

	test("filing review is the first rule", () => {
		expect(compileRules({})[0].id).toBe("filing_review");
	});

	test("amount rules carry the answered amount and invalid amounts fall back", () => {
		const rules = compileRules({ payment_amount: "250", journal_amount: "4000" });
		expect(find(rules, "payment_amount")!.params).toEqual({ amount: 250 });
		expect(find(rules, "journal_amount")!.text).toBe("Journal entries and adjustments above 4000 need your approval before they are posted.");
		for (const bad of ["abc", "", "0", "-5", "1.5", "2000000", "NaN"]) {
			const r = compileRules({ payment_amount: bad, journal_amount: bad });
			expect(find(r, "payment_amount")!.params.amount).toBe(500);
			expect(find(r, "journal_amount")!.params.amount).toBe(1000);
		}
	});

	test("amounts are editable, bad edits fall back, and bad forms are reported", () => {
		const rules = compileRules({});
		const next = setParam(rules, "payment_amount", "amount", 900);
		expect(find(next, "payment_amount")!.text).toContain("above 900");
		expect(find(next, "payment_amount")!.status).toBe("adjusted");
		expect(find(setParam(rules, "journal_amount", "amount", "x"), "journal_amount")!.params.amount).toBe(1000);
		expect(setParam(rules, "payment_amount", "pct", 5)).toEqual(rules);
		expect(adjustErrors(find(rules, "journal_amount")!, { amount: "0" }).amount).toContain("whole number");
		expect(adjustErrors(find(rules, "journal_amount")!, { amount: "50" })).toEqual({});
	});

	test("client documents, client data, and account access rules are included unless the owner opts out", () => {
		expect(find(compileRules({}), "client_documents")).toBeDefined();
		expect(find(compileRules({ never_client_send: "no" }), "client_documents")).toBeUndefined();
		expect(find(compileRules({}), "client_data")).toBeDefined();
		expect(find(compileRules({ never_client_data: "no" }), "client_data")).toBeUndefined();
		expect(find(compileRules({}), "account_access")).toBeDefined();
		expect(find(compileRules({ never_access: "ok" }), "account_access")).toBeUndefined();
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
		expect(find(compileRules({ never_text: "never discuss one client with another" }), "never_text")!.text).toBe("Your own rule: never discuss one client with another");
		const r = find(compileRules({ never_text: "y".repeat(800) }), "never_text")!;
		expect(r.text).toContain("y".repeat(500));
		expect(r.text).not.toContain("y".repeat(501));
		expect(find(compileRules({}), "never_text")).toBeUndefined();
	});

	test("rules are deterministic, unique, and start as proposed", () => {
		const a = { payment_amount: "80", payment_run: "approve", never_review_reply: "never" };
		const rules = compileRules(a);
		expect(rules).toEqual(compileRules({ ...a }));
		expect(new Set(rules.map((r) => r.id)).size).toBe(rules.length);
		expect(rules.every((r) => r.status === "proposed")).toBe(true);
	});

	test("rule texts make no legal claim and avoid the banned words", () => {
		const all = compileRules({ ...Object.fromEntries(SCENARIOS.map((id) => [id, "approve"])), never_text: "x" }).map((r) => r.text.toLowerCase()).join(" ");
		for (const w of ["guarantee", "legal", "compliant", "lawful"]) expect(all).not.toContain(w);
	});

	test("countStatuses works on bookkeeping rules", () => {
		expect(countStatuses(setStatus(compileRules({}), "filing_review", "confirmed")).confirmed).toBe(1);
	});
});

describe("bookkeeping profile and export", () => {
	test("profile uses the firm kind and owner words", () => {
		const p = buildProfile({ business_name: "Ledger Co", practice_type: "accounting", client_count: "25 to 100", jurisdictions: "Ontario", reviewer: "a second person", lead_days: "14 days", weekly_tasks: ["reconcile", "filings"] });
		expect(p.kind).toBe("accounting");
		expect(p.summary).toContain("Ledger Co offers accounting services.");
		expect(p.summary).toContain("Clients: 25 to 100.");
		expect(p.summary).toContain("Clients file in: Ontario.");
		expect(p.summary).toContain("Work is reviewed by: a second person.");
		expect(p.summary).toContain("Wants deadline warnings 14 days before.");
		expect(p.weekly).toEqual(["Reconcile accounts", "Prepare returns and filings"]);
		expect(buildProfile({}).summary).toContain("offers professional services");
	});

	test("never list follows the answers and always names filing", () => {
		expect(buildProfile({}).neverList[0]).toBe("Never file or submit anything for a client without review by a second person.");
		expect(buildProfile({ never_filing_review: "me" }).neverList[0]).toBe("Never file or submit anything for a client without your review.");
		const p = buildProfile({ never_client_send: "no", never_client_data: "no", never_access: "ok", never_review_reply: "never", never_text: "no jokes" });
		expect(p.neverList).toEqual(["Never file or submit anything for a client without review by a second person.", "Never reply to bad reviews.", "no jokes"]);
	});

	test("export starts with the early access statement, escapes the name, and lists discarded rules separately", () => {
		const a = { business_name: "A *B* [Firm]", payment_run: "approve" };
		const md = toMarkdown(buildProfile(a), setStatus(compileRules(a), "payment_run", "discarded"));
		expect(md.startsWith(EARLY_ACCESS)).toBe(true);
		expect(md).toContain(String.raw`# A \*B\* \[Firm\]`);
		expect(md.split("## Discarded rules")[1]).toContain("Batches of payments");
		for (const w of ["guarantee", "testimonial", "trusted by"]) expect(md.toLowerCase()).not.toContain(w);
	});
});
