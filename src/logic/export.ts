import { EARLY_ACCESS } from "../copy";
import type { Profile } from "./profile";
import type { SiteFinding } from "../scan/findings";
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

export type Extras = { findings?: SiteFinding[]; checklist?: string[] };

const findingLines = (findings: SiteFinding[]): string[] => {
	const kept = findings.filter((f) => f.status !== "discarded");
	const status = (f: SiteFinding) => (f.status === "proposed" ? "not reviewed" : f.status);
	return kept.length === 0 ? [] : ["", "## What the site scan found", "", ...kept.map((f) => `- ${escapeMd(f.label)}: ${escapeMd(f.value)} (${status(f)}; from ${escapeMd(f.source)})`)];
};

const checklistLines = (checklist: string[]): string[] => (checklist.length === 0 ? [] : ["", "## How an agent would get access", "", ...bullets(checklist)]);

export const toMarkdown = (p: Profile, rules: Rule[], extras: Extras = {}): string =>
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
		...findingLines(extras.findings ?? []),
		...checklistLines(extras.checklist ?? []),
		"",
	].join("\n");
