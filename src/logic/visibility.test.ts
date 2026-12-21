import { describe, expect, test } from "bun:test";
import { restaurant } from "../packs/restaurant";
import type { Answers, Question } from "./types";
import { activeAnswers, conditionMet, isRequired, nextStep, omittedIds, prevStep, progressOf, settleStep, skippedQuestions, toggleSkip, visibleQuestions } from "./visibility";

const Q = (id: string, extra: Partial<Question> = {}): Question => ({ id, kind: "text", section: "basics", prompt: id, ...extra });

const QUESTIONS: Question[] = [
	Q("business_name"),
	Q("tasks", { kind: "multi", options: [{ value: "a", label: "A" }, { value: "b", label: "B" }] }),
	Q("pct", { kind: "number", showIf: { question: "tasks", includes: "a" } }),
	Q("mode", { kind: "choice", options: [{ value: "x", label: "X" }, { value: "y", label: "Y" }] }),
	Q("detail", { showIf: { question: "mode", equals: "x" } }),
	Q("deeper", { showIf: { question: "pct", includes: "never" } }),
	Q("last"),
];
const ids = (qs: Question[]): string[] => qs.map((q) => q.id);

describe("conditionMet", () => {
	test("includes needs a list that holds the value", () => {
		expect(conditionMet({ question: "tasks", includes: "a" }, { tasks: ["a", "b"] })).toBe(true);
		expect(conditionMet({ question: "tasks", includes: "a" }, { tasks: ["b"] })).toBe(false);
		expect(conditionMet({ question: "tasks", includes: "a" }, {})).toBe(false);
		expect(conditionMet({ question: "tasks", includes: "a" }, { tasks: "a" })).toBe(false);
	});

	test("equals needs the same single value", () => {
		expect(conditionMet({ question: "mode", equals: "x" }, { mode: "x" })).toBe(true);
		expect(conditionMet({ question: "mode", equals: "x" }, { mode: "y" })).toBe(false);
		expect(conditionMet({ question: "mode", equals: "x" }, { mode: ["x"] })).toBe(false);
		expect(conditionMet({ question: "mode", equals: "x" }, {})).toBe(false);
	});
});

describe("visibleQuestions", () => {
	test("with no answers every conditional question is hidden", () => {
		expect(ids(visibleQuestions(QUESTIONS, {}, []))).toEqual(["business_name", "tasks", "mode", "last"]);
	});

	test("a met condition shows the question, in its place in the list", () => {
		expect(ids(visibleQuestions(QUESTIONS, { tasks: ["a"], mode: "x" }, []))).toEqual(["business_name", "tasks", "pct", "mode", "detail", "last"]);
	});

	test("a question that depends on a hidden question stays hidden even when its own condition holds", () => {
		expect(ids(visibleQuestions(QUESTIONS, { tasks: ["b"], pct: ["never"] }, []))).not.toContain("deeper");
	});

	test("a question that depends on a skipped question is hidden", () => {
		const shown = visibleQuestions(QUESTIONS, { tasks: ["a"], pct: ["never"] }, []);
		expect(ids(shown)).toContain("deeper");
		expect(ids(visibleQuestions(QUESTIONS, { tasks: ["a"], pct: ["never"] }, ["pct"]))).not.toContain("deeper");
		expect(ids(visibleQuestions(QUESTIONS, { tasks: ["a"] }, ["tasks"]))).not.toContain("pct");
	});

	test("a skipped question stays visible so the skip can be undone", () => {
		expect(ids(visibleQuestions(QUESTIONS, {}, ["last"]))).toContain("last");
	});
});

describe("skip state", () => {
	test("business_name cannot be skipped, even when stored as skipped", () => {
		expect(isRequired(QUESTIONS[0])).toBe(true);
		expect(toggleSkip([], QUESTIONS[0], true)).toEqual([]);
		expect(omittedIds(QUESTIONS, { business_name: "Cafe" }, ["business_name"]).has("business_name")).toBe(false);
	});

	test("toggleSkip adds once and removes, without changing the input", () => {
		const start = ["tasks"];
		expect(toggleSkip(start, QUESTIONS[3], true)).toEqual(["tasks", "mode"]);
		expect(toggleSkip(["mode"], QUESTIONS[3], true)).toEqual(["mode"]);
		expect(toggleSkip(["tasks", "mode"], QUESTIONS[3], false)).toEqual(["tasks"]);
		expect(start).toEqual(["tasks"]);
	});

	test("skipped is distinct from unanswered: only a skip omits the question", () => {
		expect(omittedIds(QUESTIONS, {}, []).has("last")).toBe(false);
		expect(omittedIds(QUESTIONS, {}, ["last"]).has("last")).toBe(true);
	});

	test("skippedQuestions lists the skips and never a question hidden by a condition", () => {
		expect(ids(skippedQuestions(QUESTIONS, { tasks: ["b"] }, ["pct", "last"]))).toEqual(["last"]);
		expect(ids(skippedQuestions(QUESTIONS, { tasks: ["a"] }, ["pct", "last"]))).toEqual(["pct", "last"]);
	});
});

describe("activeAnswers", () => {
	test("hidden and skipped answers are left out of the result and kept in the input", () => {
		const answers: Answers = { business_name: "Cafe", tasks: ["b"], pct: "40", mode: "y", detail: "kept", last: "z" };
		const active = activeAnswers(QUESTIONS, answers, ["last"]);
		expect(active).toEqual({ business_name: "Cafe", tasks: ["b"], mode: "y" });
		expect(answers.pct).toBe("40");
		expect(answers.detail).toBe("kept");
		expect(answers.last).toBe("z");
	});

	test("a changed mind brings the kept answer back", () => {
		const answers: Answers = { tasks: ["b"], pct: "40" };
		expect(activeAnswers(QUESTIONS, answers, []).pct).toBeUndefined();
		expect(activeAnswers(QUESTIONS, { ...answers, tasks: ["a", "b"] }, []).pct).toBe("40");
	});

	test("keys that belong to no question pass through", () => {
		expect(activeAnswers(QUESTIONS, { other: "1" }, [])).toEqual({ other: "1" });
	});
});

describe("navigation and progress", () => {
	const at = (q: string): number => QUESTIONS.findIndex((x) => x.id === q);

	test("next and back skip hidden questions", () => {
		expect(nextStep(QUESTIONS, {}, [], at("tasks"))).toBe(at("mode"));
		expect(prevStep(QUESTIONS, {}, [], at("mode"))).toBe(at("tasks"));
		expect(nextStep(QUESTIONS, { tasks: ["a"] }, [], at("tasks"))).toBe(at("pct"));
	});

	test("there is no next after the last visible question and no back before the first", () => {
		expect(nextStep(QUESTIONS, {}, [], at("last"))).toBeUndefined();
		expect(prevStep(QUESTIONS, {}, [], 0)).toBeUndefined();
	});

	test("progress counts only visible questions and agrees with next", () => {
		expect(progressOf(QUESTIONS, {}, [], at("mode"))).toEqual({ position: 3, total: 4 });
		expect(progressOf(QUESTIONS, { tasks: ["a"] }, [], at("mode"))).toEqual({ position: 4, total: 5 });
		const walked: number[] = [0];
		for (let s = nextStep(QUESTIONS, {}, [], 0); s !== undefined; s = nextStep(QUESTIONS, {}, [], s)) walked.push(s);
		expect(walked.length).toBe(progressOf(QUESTIONS, {}, [], 0).total);
	});

	test("a skipped question still counts in progress", () => {
		expect(progressOf(QUESTIONS, {}, ["mode"], at("last"))).toEqual({ position: 4, total: 4 });
	});

	test("settleStep keeps a visible step and moves a hidden one forward, or back at the end", () => {
		expect(settleStep(QUESTIONS, {}, [], at("tasks"))).toBe(at("tasks"));
		expect(settleStep(QUESTIONS, {}, [], at("pct"))).toBe(at("mode"));
		expect(settleStep(QUESTIONS, {}, [], at("deeper"))).toBe(at("last"));
		expect(settleStep(QUESTIONS.slice(0, 3), {}, [], 2)).toBe(1);
	});
});

describe("restaurant pack", () => {
	test("the price percent question shows only after Prices is picked", () => {
		const hidden = ids(visibleQuestions(restaurant.questions, { weekly_tasks: ["menu"] }, []));
		const shown = ids(visibleQuestions(restaurant.questions, { weekly_tasks: ["menu", "prices"] }, []));
		expect(hidden).not.toContain("price_pct");
		expect(shown).toContain("price_pct");
		expect(hidden.length + 1).toBe(shown.length);
	});
});
