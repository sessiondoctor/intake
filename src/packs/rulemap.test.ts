import { describe, expect, test } from "bun:test";
import type { Answers, Question } from "../logic/types";
import { PACKS } from "./index";
import { DETAILS_OF, RULES_OF, rulesOf } from "./rulemap";
import type { Pack } from "./types";

// Rules that no question feeds: they are always proposed. A new entry here is a decision, so it is pinned.
const UNOWNED: Record<string, string[]> = {
	restaurant: [],
	contractor: ["website_contact"],
	site: ["navigation", "separate_javascript"],
	software: ["prod_deploy", "no_silent_wait", "answer_next", "separate_javascript"],
	agency: [],
	shop: ["payout_settings"],
	bookkeeping: [],
	property: ["eviction_notice", "rent_change"],
	appointments: [],
};

const everything = (pack: Pack): Answers => ({ weekly_tasks: pack.questions.find((q) => q.id === "weekly_tasks")?.options?.map((o) => o.value) ?? [] });

const probes = (q: Question): (string | string[])[] => (q.kind === "number" ? ["55", ""] : q.kind === "text" ? ["x"] : q.kind === "multi" ? [] : (q.options ?? []).map((o) => o.value));

const ruleJson = (pack: Pack, a: Answers): Map<string, string> => new Map(pack.compileRules(a).map((r) => [r.id, JSON.stringify(r)]));

// The rule ids that change when this question is answered, tried with every option, with weekly tasks all picked.
const changedBy = (pack: Pack, q: Question): Set<string> => {
	const base = ruleJson(pack, everything(pack));
	const out = new Set<string>();
	for (const p of probes(q)) {
		const m = ruleJson(pack, { ...everything(pack), [q.id]: p });
		for (const id of new Set([...base.keys(), ...m.keys()])) if (base.get(id) !== m.get(id)) out.add(id);
	}
	return out;
};

const seen = (pack: Pack): Set<string> => {
	const out = new Set(pack.compileRules(everything(pack)).map((r) => r.id));
	for (const q of pack.questions) for (const p of probes(q)) for (const r of pack.compileRules({ ...everything(pack), [q.id]: p })) out.add(r.id);
	return out;
};

describe("rule map", () => {
	test("it has an entry for every pack and no other", () => {
		expect(Object.keys(RULES_OF).sort()).toEqual(Object.keys(PACKS).sort());
	});

	for (const pack of Object.values(PACKS)) {
		describe(pack.id, () => {
			test("every listed question exists and every listed rule can be produced by the pack", () => {
				const ids = new Set(pack.questions.map((q) => q.id));
				const produced = seen(pack);
				for (const [q, rules] of Object.entries(RULES_OF[pack.id])) {
					expect([q, ids.has(q)]).toEqual([q, true]);
					for (const r of rules) expect([q, r, produced.has(r)]).toEqual([q, r, true]);
				}
			});

			test("a question whose answer changes a rule lists that rule", () => {
				for (const q of pack.questions.filter((x) => x.id !== "weekly_tasks")) {
					for (const r of changedBy(pack, q)) expect([q.id, r, rulesOf(pack.id, q.id).includes(r) || (DETAILS_OF[q.id] ?? []).includes(r)]).toEqual([q.id, r, true]);
				}
			});

			test("every rule the pack can produce is fed by a question, or is pinned as unowned", () => {
				const claimed = new Set(Object.values(RULES_OF[pack.id]).flat());
				expect([...seen(pack)].filter((r) => !claimed.has(r)).sort()).toEqual([...UNOWNED[pack.id]].sort());
			});

			test("business_name feeds no rule", () => {
				expect(rulesOf(pack.id, "business_name")).toEqual([]);
			});
		});
	}

	test("an unknown pack or question feeds nothing", () => {
		expect(rulesOf("nope", "x")).toEqual([]);
		expect(rulesOf("restaurant", "nope")).toEqual([]);
	});
});
