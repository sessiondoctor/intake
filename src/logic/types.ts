export type QuestionKind = "text" | "choice" | "multi" | "number" | "scenario";

export type Section = "basics" | "weekly" | "never" | "scenarios";

export type Question = {
	id: string;
	kind: QuestionKind;
	prompt: string;
	options?: { value: string; label: string }[];
	section: Section;
	hint?: string;
};

export type Answers = Record<string, string | string[]>;
