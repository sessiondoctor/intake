import { describe, expect, test } from "bun:test";
import { GAPS_OF, GAP_IDS, GAP_LABELS, questionsForGap } from "./gapmap";
import { PACKS } from "./index";

describe("gap map", () => {
	test("there are ten gap ids and each has a label", () => {
		expect(GAP_IDS).toEqual(["approvals", "spend_limits", "escalation", "records", "undo", "voice_brand", "legal_text", "customer_data", "rule_changes", "handoff"]);
		expect(Object.keys(GAP_LABELS).sort()).toEqual([...GAP_IDS].sort());
	});

	test("every pack, gap and question in the table is real, and no mapped question is conditional", () => {
		expect(Object.keys(GAPS_OF).sort()).toEqual(Object.keys(PACKS).sort());
		for (const [packId, gaps] of Object.entries(GAPS_OF)) {
			for (const [gap, qids] of Object.entries(gaps)) {
				expect(GAP_IDS).toContain(gap);
				expect(qids.length).toBeGreaterThan(0);
				expect(new Set(qids).size).toBe(qids.length);
				for (const id of qids) {
					const q = PACKS[packId].questions.find((x) => x.id === id);
					expect([packId, id, q !== undefined]).toEqual([packId, id, true]);
					expect(q!.showIf).toBeUndefined();
				}
			}
		}
	});

	test("an unknown pack or gap gives no questions", () => {
		expect(questionsForGap("nope", "undo")).toEqual([]);
		expect(questionsForGap("software", "nope")).toEqual([]);
		expect(questionsForGap("__proto__", "undo")).toEqual([]);
		expect(questionsForGap("software", "approvals").length).toBeGreaterThan(0);
	});
});
