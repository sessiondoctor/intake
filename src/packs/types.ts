import type { Profile } from "../logic/profile";
import type { Rule } from "../logic/rules";
import type { Answers, Question } from "../logic/types";

export type Pack = {
	id: string;
	scan?: boolean;
	title: string;
	headline: string;
	valueLine: string;
	questions: readonly Question[];
	compileRules: (a: Answers) => Rule[];
	buildProfile: (a: Answers) => Profile;
};
