import { withoutRules } from "../logic/rules";
import type { Rule } from "../logic/rules";
import type { Profile } from "../logic/profile";
import type { Answers, Question } from "../logic/types";
import { activeAnswers, omittedIds, skippedQuestions } from "../logic/visibility";
import { rulesOf } from "./rulemap";
import type { Pack } from "./types";

// The rules of a pack for these answers. Hidden and skipped questions give no rule and no default: their answers are ignored and
// the rules they feed are removed afterwards. A shown question left blank still gets its default.
export const compileFor = (pack: Pack, answers: Answers, skipped: readonly string[]): Rule[] => {
	const omitted = omittedIds(pack.questions, answers, skipped);
	const dropped = [...omitted].flatMap((id) => rulesOf(pack.id, id));
	return withoutRules(pack.compileRules(activeAnswers(pack.questions, answers, skipped)), dropped);
};

export const profileFor = (pack: Pack, answers: Answers, skipped: readonly string[]): Profile => pack.buildProfile(activeAnswers(pack.questions, answers, skipped));

export type SkippedItem = { id: string; prompt: string; ruleCount: number };

// What the review screen lists as skipped: the owner's skips only, never a question hidden by a condition.
export const skippedFor = (pack: Pack, answers: Answers, skipped: readonly string[]): SkippedItem[] =>
	skippedQuestions(pack.questions, answers, skipped).map((q: Question) => ({ id: q.id, prompt: q.prompt, ruleCount: rulesOf(pack.id, q.id).length }));
