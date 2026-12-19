import { describe, expect, test } from "bun:test";
import { restaurant } from "../packs/restaurant";
import { parseSaved, serializeSaved } from "./saved";

const QUESTIONS = restaurant.questions;
const at = (id: string): number => QUESTIONS.findIndex((q) => q.id === id);

describe("parseSaved", () => {
	test("the old shape { answers, step } loads unchanged with nothing skipped", () => {
		const raw = JSON.stringify({ answers: { business_name: "Cafe", weekly_tasks: ["menu", "prices"], price_pct: "15" }, step: at("price_pct") });
		expect(parseSaved(raw, QUESTIONS)).toEqual({ answers: { business_name: "Cafe", weekly_tasks: ["menu", "prices"], price_pct: "15" }, step: at("price_pct"), skipped: [] });
	});

	test("old saved answers for a question that is now hidden are kept, and the step moves to a visible question", () => {
		const raw = JSON.stringify({ answers: { business_name: "Cafe", weekly_tasks: ["menu"], price_pct: "15" }, step: at("price_pct") });
		const saved = parseSaved(raw, QUESTIONS);
		expect(saved.answers.price_pct).toBe("15");
		expect(saved.step).toBe(at("discount_pct"));
	});

	test("the new shape round trips", () => {
		const saved = { answers: { business_name: "Cafe", customers: "x" }, step: 3, skipped: ["team_size", "customers"] };
		expect(parseSaved(serializeSaved(saved), QUESTIONS)).toEqual(saved);
	});

	test("skipped ids that are not strings, not questions, duplicated, or required are dropped", () => {
		const raw = JSON.stringify({ answers: {}, step: 0, skipped: ["team_size", "team_size", 4, "nope", "business_name", null] });
		expect(parseSaved(raw, QUESTIONS).skipped).toEqual(["team_size"]);
	});

	test("a step past the end is clamped to the last visible question", () => {
		expect(parseSaved(JSON.stringify({ answers: {}, step: 999 }), QUESTIONS).step).toBe(QUESTIONS.length - 1);
		expect(parseSaved(JSON.stringify({ answers: {}, step: -3 }), QUESTIONS).step).toBe(0);
	});

	test("missing, damaged, or wrongly shaped text gives an empty state", () => {
		const empty = { answers: {}, step: 0, skipped: [] };
		for (const raw of [null, "", "{", "null", "[]", "5", JSON.stringify({ answers: null, step: 1 }), JSON.stringify({ answers: [], step: 1 }), JSON.stringify({ answers: {}, step: "1" })]) expect(parseSaved(raw, QUESTIONS)).toEqual(empty);
	});

	test("a skipped question keeps its answer in the stored text", () => {
		const text = serializeSaved({ answers: { customers: "families" }, step: 0, skipped: ["customers"] });
		expect(JSON.parse(text)).toEqual({ answers: { customers: "families" }, step: 0, skipped: ["customers"] });
	});
});
