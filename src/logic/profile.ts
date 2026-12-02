import type { Answers, Question } from "./types";

export const MAX_TEXT = 500;

export type Profile = { name: string; kind: string; weekly: string[]; neverList: string[]; summary: string };

export type ProfileSpec = {
	questions: readonly Question[];
	kindId: string;
	kindFallback: string;
	intro: (name: string, kind: string) => string;
	summaryParts: (a: Answers) => string[];
	neverList: (a: Answers) => string[];
};

export const truncate = (s: string, max = MAX_TEXT): string => (s.length > max ? s.slice(0, max) : s);

export const text = (a: Answers, id: string): string => {
	const v = a[id];
	return truncate((Array.isArray(v) ? v.join(", ") : (v ?? "")).trim());
};

const list = (a: Answers, id: string): string[] => {
	const v = a[id];
	return Array.isArray(v) ? v : [];
};

const labelFor = (questions: readonly Question[], questionId: string, value: string): string =>
	questions.find((q) => q.id === questionId)?.options?.find((o) => o.value === value)?.label ?? value;

export const profileBuilder =
	(spec: ProfileSpec) =>
	(a: Answers): Profile => {
		const name = text(a, "business_name") || "Your business";
		const kind = text(a, spec.kindId) || spec.kindFallback;
		const weekly = list(a, "weekly_tasks").map((v) => labelFor(spec.questions, "weekly_tasks", v));
		const parts = [
			spec.intro(name, kind),
			...spec.summaryParts(a),
			weekly.length > 0 ? `Weekly tasks: ${weekly.join(", ").toLowerCase()}.` : "",
		];
		return { name, kind, weekly, neverList: spec.neverList(a).filter((s) => s !== ""), summary: parts.filter((s) => s !== "").join(" ") };
	};
