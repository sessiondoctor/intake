import { describe, expect, test } from "bun:test";
import { restaurant } from "../packs/restaurant";

const QUESTIONS = restaurant.questions;

const REQUIRED_IDS = [
	"business_name",
	"kind",
	"weekly_tasks",
	"price_pct",
	"discount_pct",
	"never_allergen",
	"never_review_reply",
	"holiday_hours",
];

describe("QUESTIONS", () => {
	test("QUESTIONS has between 18 and 22 items of its own, besides the shared block", () => {
		const own = QUESTIONS.filter((q) => q.section !== "control");
		expect(own.length).toBeGreaterThanOrEqual(18);
		expect(own.length).toBeLessThanOrEqual(22);
	});

	test("question ids are unique", () => {
		const ids = QUESTIONS.map((q) => q.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	test("every choice, multi, and scenario question has at least 2 options", () => {
		for (const q of QUESTIONS) {
			if (q.kind === "choice" || q.kind === "multi" || q.kind === "scenario") {
				expect((q.options ?? []).length).toBeGreaterThanOrEqual(2);
			}
		}
	});

	test("required ids exist", () => {
		const ids = QUESTIONS.map((q) => q.id);
		for (const id of REQUIRED_IDS) expect(ids).toContain(id);
	});

	test("scenario options carry approve or auto", () => {
		for (const q of QUESTIONS.filter((x) => x.kind === "scenario")) {
			expect(q.options!.map((o) => o.value).sort()).toEqual(["approve", "auto"]);
		}
	});

	test("weekly_tasks offers the seven task values", () => {
		const q = QUESTIONS.find((x) => x.id === "weekly_tasks")!;
		expect(q.options!.map((o) => o.value)).toEqual(["menu", "prices", "hours", "specials", "supplier", "social", "reviews"]);
	});

	test("sections cover basics, weekly, never, control, scenarios", () => {
		const sections = new Set(QUESTIONS.map((q) => q.section));
		expect([...sections].sort()).toEqual(["basics", "control", "never", "scenarios", "weekly"]);
	});
});
