import type { Answers, Question, ShowIf } from "./types";

// Only these cannot be skipped: the workspace needs a name.
export const REQUIRED_IDS: readonly string[] = ["business_name"];

export const isRequired = (q: Question): boolean => REQUIRED_IDS.includes(q.id);

export const conditionMet = (showIf: ShowIf, answers: Answers): boolean => {
	const v = answers[showIf.question];
	return "includes" in showIf ? Array.isArray(v) && v.includes(showIf.includes) : v === showIf.equals;
};

type Walk = { visible: Question[]; omitted: Set<string> };

// One pass in question order. A question is hidden when its condition is not met, or when the question it depends on is hidden or skipped.
// Skipped questions stay visible (the owner can undo the skip) but are omitted from the answers that count.
const walk = (questions: readonly Question[], answers: Answers, skipped: readonly string[]): Walk => {
	const skip = new Set(skipped);
	const counted = new Set<string>();
	const visible: Question[] = [];
	const omitted = new Set<string>();
	for (const q of questions) {
		if (q.showIf !== undefined && !(counted.has(q.showIf.question) && conditionMet(q.showIf, answers))) {
			omitted.add(q.id);
			continue;
		}
		visible.push(q);
		if (skip.has(q.id) && !isRequired(q)) omitted.add(q.id);
		else counted.add(q.id);
	}
	return { visible, omitted };
};

export const visibleQuestions = (questions: readonly Question[], answers: Answers, skipped: readonly string[]): Question[] => walk(questions, answers, skipped).visible;

// Ids of hidden and skipped questions: their answers are ignored.
export const omittedIds = (questions: readonly Question[], answers: Answers, skipped: readonly string[]): Set<string> => walk(questions, answers, skipped).omitted;

// The answers that count: hidden and skipped answers are left out here, but never deleted from storage.
export const activeAnswers = (questions: readonly Question[], answers: Answers, skipped: readonly string[]): Answers => {
	const omitted = omittedIds(questions, answers, skipped);
	return Object.fromEntries(Object.entries(answers).filter(([id]) => !omitted.has(id)));
};

// The questions the owner skipped, in order. A question that is hidden by a condition is not listed.
export const skippedQuestions = (questions: readonly Question[], answers: Answers, skipped: readonly string[]): Question[] => {
	const { visible, omitted } = walk(questions, answers, skipped);
	return visible.filter((q) => omitted.has(q.id));
};

const visibleSteps = (questions: readonly Question[], visible: readonly Question[]): number[] => visible.map((q) => questions.indexOf(q));

// A step is an index into the full question list. A step on a hidden question moves to the next visible one, or the last one before it.
export const settleStep = (questions: readonly Question[], answers: Answers, skipped: readonly string[], step: number): number => {
	const steps = visibleSteps(questions, visibleQuestions(questions, answers, skipped));
	return steps.find((s) => s >= step) ?? steps[steps.length - 1] ?? 0;
};

export const nextStep = (questions: readonly Question[], answers: Answers, skipped: readonly string[], step: number): number | undefined =>
	visibleSteps(questions, visibleQuestions(questions, answers, skipped)).find((s) => s > step);

export const prevStep = (questions: readonly Question[], answers: Answers, skipped: readonly string[], step: number): number | undefined =>
	visibleSteps(questions, visibleQuestions(questions, answers, skipped)).findLast((s) => s < step);

// 1-based place of a step among the visible questions, and how many there are.
export const progressOf = (questions: readonly Question[], answers: Answers, skipped: readonly string[], step: number): { position: number; total: number } => {
	const steps = visibleSteps(questions, visibleQuestions(questions, answers, skipped));
	return { position: Math.max(0, steps.indexOf(step)) + 1, total: steps.length };
};

// Skipping adds the id (never twice, never a required question); undoing removes it.
export const toggleSkip = (skipped: readonly string[], q: Question, on: boolean): string[] =>
	isRequired(q) ? [...skipped] : on ? (skipped.includes(q.id) ? [...skipped] : [...skipped, q.id]) : skipped.filter((id) => id !== q.id);
