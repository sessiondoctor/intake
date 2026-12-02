import { EARLY_ACCESS } from "../copy";
import type { Profile } from "./profile";
import type { Rule, RuleStatus } from "./rules";

export const escapeMd = (s: string): string => s.replace(/\s*[\r\n]+\s*/g, " ").replace(/[\\`*_[\]<>#|~()!]/g, (m) => "\\" + m);

const SECTIONS: { status: RuleStatus; title: string }[] = [
	{ status: "confirmed", title: "Confirmed rules" },
	{ status: "adjusted", title: "Adjusted rules" },
	{ status: "proposed", title: "Proposed rules, not reviewed yet" },
	{ status: "discarded", title: "Discarded rules" },
];

const bullets = (items: string[]): string[] => (items.length > 0 ? items.map((i) => `- ${escapeMd(i)}`) : ["- None"]);

const ruleLines = (r: Rule): string[] => [`- ${escapeMd(r.text)}`, ...(r.note ? [`  - Note: ${escapeMd(r.note)}`] : [])];

const section = (title: string, rules: Rule[]): string[] => ["", `## ${title}`, "", ...(rules.length > 0 ? rules.flatMap(ruleLines) : ["- None"])];

export const toMarkdown = (p: Profile, rules: Rule[]): string =>
	[
		EARLY_ACCESS,
		"",
		`# ${escapeMd(p.name)}`,
		"",
		`Kind of business: ${escapeMd(p.kind)}`,
		"",
		escapeMd(p.summary),
		"",
		"## Repeats every week",
		"",
		...bullets(p.weekly),
		"",
		"## Must never happen",
		"",
		...bullets(p.neverList),
		...SECTIONS.flatMap((s) => section(s.title, rules.filter((r) => r.status === s.status))),
		"",
	].join("\n");
