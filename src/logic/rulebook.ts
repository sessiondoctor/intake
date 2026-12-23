import type { Profile } from "./profile";
import type { Rule, RuleStatus } from "./rules";

export const RULEBOOK_TITLE = "Agent rulebook";
export const NOT_ENFORCED_NOTE = "Read by your agent. Not enforced by SessionDoctor.";
export const CLOSING_TEXT = "These rules are read by your agent. They are not enforced by SessionDoctor. This page is a record of what you chose on the date above.";
export const FOOTER_TEXT = "Prepared with SessionDoctor, sessiondoctor.com";
export const MAX_PREPARED_FOR = 200;

export type RuleGroup = { status: RuleStatus; title: string; rules: Rule[] };

const GROUPS: { status: RuleStatus; title: string }[] = [
	{ status: "confirmed", title: "Confirmed rules" },
	{ status: "adjusted", title: "Adjusted rules" },
	{ status: "proposed", title: "Not reviewed yet" },
];

// Grouped like the Markdown export. Discarded rules and empty groups are left out.
export const rulebookGroups = (rules: Rule[]): RuleGroup[] =>
	GROUPS.map((g) => ({ ...g, rules: rules.filter((r) => r.status === g.status) })).filter((g) => g.rules.length > 0);

// The browser clock's own calendar day, YYYY-MM-DD.
export const formatDate = (d: Date): string => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n, i) => String(n).padStart(i === 0 ? 4 : 2, "0")).join("-");

export const cleanPreparedFor = (s: string): string => s.replace(/\s+/g, " ").trim().slice(0, MAX_PREPARED_FOR);

