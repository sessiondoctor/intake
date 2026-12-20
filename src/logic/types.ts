export type QuestionKind = "text" | "choice" | "multi" | "number" | "scenario";

export type Section = "basics" | "weekly" | "never" | "control" | "scenarios";

// The question is shown only when an earlier question was answered this way: a multi answer includes the value, or a single answer equals it.
export type ShowIf = { question: string; includes: string } | { question: string; equals: string };

export type Question = {
	id: string;
	kind: QuestionKind;
	prompt: string;
	options?: { value: string; label: string }[];
	section: Section;
	hint?: string;
	showIf?: ShowIf;
};

export type Answers = Record<string, string | string[]>;
