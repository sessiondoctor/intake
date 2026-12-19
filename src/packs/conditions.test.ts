import { describe, expect, test } from "bun:test";
import type { Question } from "../logic/types";
import { PACKS } from "./index";

// Every condition in every pack, with where it lives. A renamed option value or question id breaks a test here, not production.
const GATED = Object.values(PACKS).flatMap((pack) => pack.questions.flatMap((q, i) => (q.showIf === undefined ? [] : [{ pack, q, i, where: `${pack.id}.${q.id}` }])));

const GATES: Record<string, { question: string; includes: string }> = {
	"restaurant.price_pct": { question: "weekly_tasks", includes: "prices" },
	"site.price_pct": { question: "weekly_tasks", includes: "prices" },
	"shop.price_change_pct": { question: "weekly_tasks", includes: "prices" },
};

describe("conditions in the packs", () => {
	test("exactly the questions that were chosen carry a condition", () => {
		expect(GATED.map((g) => g.where).sort()).toEqual(Object.keys(GATES).sort());
	});

	for (const g of GATED) {
		test(`${g.where}: the condition names an earlier question and an option value it really offers`, () => {
			const showIf = g.q.showIf!;
			const earlier: Question | undefined = g.pack.questions.slice(0, g.i).find((x) => x.id === showIf.question);
			expect(earlier).toBeDefined();
			const values = (earlier!.options ?? []).map((o) => o.value);
			if ("includes" in showIf) {
				expect(earlier!.kind).toBe("multi");
				expect(values).toContain(showIf.includes);
			} else {
				expect(["choice", "scenario"]).toContain(earlier!.kind);
				expect(values).toContain(showIf.equals);
			}
		});

		test(`${g.where}: the condition is the one the owner asked for and the option is the Prices option`, () => {
			expect(g.q.showIf).toEqual(GATES[g.where]);
			const prices = g.pack.questions.find((x) => x.id === "weekly_tasks")!.options!.find((o) => o.value === "prices")!;
			expect(prices.label.toLowerCase()).toContain("price");
		});
	}

	test("business_name never carries a condition", () => {
		for (const pack of Object.values(PACKS)) expect(pack.questions.find((q) => q.id === "business_name")?.showIf).toBeUndefined();
	});
});
