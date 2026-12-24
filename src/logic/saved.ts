import type { Answers, Question } from "./types";
import { isRequired, settleStep } from "./visibility";

export type Saved = { answers: Answers; step: number; skipped: readonly string[] };

const empty = (): Saved => ({ answers: {}, step: 0, skipped: [] });

const isPlain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// The stored text for one pack. The first shape had no skipped list: it loads as it was, with nothing skipped. Damaged text gives an empty state.
export const parseSaved = (raw: string | null, questions: readonly Question[]): Saved => {
	try {
		const v: unknown = raw ? JSON.parse(raw) : null;
		if (!isPlain(v) || !isPlain(v.answers) || typeof v.step !== "number") return empty();
		const answers = v.answers as Answers;
		const known = new Map(questions.map((q) => [q.id, q]));
		const skipped = [...new Set(Array.isArray(v.skipped) ? v.skipped.filter((id): id is string => typeof id === "string" && known.has(id) && !isRequired(known.get(id)!)) : [])];
		const step = Math.min(Math.max(0, v.step), questions.length - 1);
		return { answers, step: settleStep(questions, answers, skipped, step), skipped };
	} catch {
		return empty();
	}
};

export const serializeSaved = (s: Saved): string => JSON.stringify({ answers: s.answers, step: s.step, skipped: s.skipped });
