import { describe, expect, test } from "bun:test";
import { GAP_IDS, questionsForGap } from "./gapmap";
import { PACKS } from "./index";

// Gaps a pack has no question for yet, each with the reason. Every other gap id must have a question in every pack.
// Remove a pack from here when its question exists (the test fails if the exception is stale). The content pass for these gaps is separate from the shared block.
const EXCEPTIONS: Readonly<Record<string, { packs: readonly string[]; reason: string }>> = {
	spend_limits: { packs: ["site"], reason: "Content pass pending: a limit on amounts is not yet a question in the site pack, although it asks about price changes." },
	escalation: { packs: ["restaurant", "contractor", "agency", "shop", "property", "appointments"], reason: "Content pass pending: who to ask when unsure is not yet a question in these packs." },
	voice_brand: { packs: ["restaurant", "contractor", "shop", "bookkeeping", "property", "appointments"], reason: "Content pass pending: tone and brand wording is not yet a question in these packs." },
	legal_text: { packs: ["software", "agency", "shop", "bookkeeping", "appointments"], reason: "Content pass pending: claims and disclosures are not yet a question in these packs." },
	customer_data: { packs: ["software"], reason: "Content pass pending: what customer data the agent may touch is not yet a question in the software pack." },
};

const SHARED_GAPS = ["records", "undo", "rule_changes", "handoff"];

describe("doctor gap ids and interview questions stay in step", () => {
	test("the ten gap ids are the ones the doctor names", () => {
		expect([...GAP_IDS].sort()).toEqual(["approvals", "customer_data", "escalation", "handoff", "legal_text", "records", "rule_changes", "spend_limits", "undo", "voice_brand"]);
	});

	test("every gap id has a mapped question in every pack, unless one exception table lists the pack with a reason", () => {
		const bad = Object.keys(PACKS).flatMap((pack) =>
			GAP_IDS.filter((gap) => questionsForGap(pack, gap).length === 0 && !EXCEPTIONS[gap]?.packs.includes(pack)).map((gap) => `${pack}: ${gap} has no question`),
		);
		expect(bad).toEqual([]);
	});

	test("an exception is real: a known gap, a known pack, a reason, and the pack still lacks the question", () => {
		for (const [gap, { packs, reason }] of Object.entries(EXCEPTIONS)) {
			expect(GAP_IDS).toContain(gap);
			expect(reason.trim()).not.toBe("");
			for (const pack of packs) expect([gap, pack, Object.keys(PACKS).includes(pack) && questionsForGap(pack, gap).length === 0]).toEqual([gap, pack, true]);
		}
	});

	test("the four shared gaps have no exception at all", () => {
		for (const gap of SHARED_GAPS) expect(EXCEPTIONS[gap]).toBeUndefined();
	});

	test("every mapped question exists in its pack and every mapped gap is a known gap id", () => {
		for (const pack of Object.values(PACKS)) {
			const ids = new Set(pack.questions.map((q) => q.id));
			for (const gap of [...GAP_IDS, "not_a_gap"]) for (const id of questionsForGap(pack.id, gap)) expect([pack.id, gap, id, ids.has(id) && GAP_IDS.includes(gap)]).toEqual([pack.id, gap, id, true]);
		}
	});
});
