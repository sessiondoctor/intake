import { text } from "./profile";
import type { Answers } from "./types";

export type RuleStatus = "proposed" | "confirmed" | "adjusted" | "discarded";
export type Rule = { id: string; text: string; status: RuleStatus; params: Record<string, number>; note?: string };

export const DEFAULT_PCT = 10;

export type ParamSpec = { label: string; min: number; max: number; fallback: number; integer?: boolean };
export type Template = { params: Record<string, ParamSpec>; render: (p: Record<string, number>) => string };

const strictParam = (spec: ParamSpec, v: unknown): number | undefined => {
	const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
	return Number.isFinite(n) && n >= spec.min && n <= spec.max && (!spec.integer || Number.isInteger(n)) ? n : undefined;
};

export const parseParam = (spec: ParamSpec, v: unknown): number => strictParam(spec, v) ?? spec.fallback;

const PCT: ParamSpec = { label: "Percent (1 to 100)", min: 1, max: 100, fallback: DEFAULT_PCT };

const hour = (h: number): string => `${String(h).padStart(2, "0")}:00`;

export const parsePercent = (v: unknown): number => parseParam(PCT, v);

// null when the value is acceptable; otherwise a short message that says what is accepted. Same test as parseParam, but loud.
export const checkParam = (spec: ParamSpec, v: unknown): string | null =>
	strictParam(spec, v) !== undefined ? null : `${spec.integer ? "Enter a whole number" : "Enter a number"} from ${spec.min} to ${spec.max}.`;

// The errors for an edit of a rule's parameters, by parameter key. Empty when every value is acceptable.
export const adjustErrors = (rule: { id: string; params: Record<string, number> }, values: Record<string, string>): Record<string, string> =>
	Object.fromEntries(
		Object.keys(rule.params).flatMap((k) => {
			const spec = TEMPLATES[rule.id]?.params[k];
			const message = spec ? checkParam(spec, values[k]) : null;
			return message ? [[k, message]] : [];
		}),
	);

// The edit of one rule from the editor. With a bad value nothing changes (the same array comes back) and the errors say why.
export const adjustRule = (rules: Rule[], rule: Rule, values: Record<string, string>, note: string): { ok: boolean; rules: Rule[]; errors: Record<string, string> } => {
	const errors = adjustErrors(rule, values);
	if (Object.keys(errors).length > 0) return { ok: false, rules, errors };
	const withParams = Object.keys(rule.params).reduce((rs, k) => setParam(rs, rule.id, k, values[k]), rules);
	return { ok: true, rules: setStatus(withParams, rule.id, "adjusted", note.trim() || undefined), errors };
};

// A typed percent answer: null when blank or fine, else what will happen if the owner goes on.
export const percentNote = (raw: string): string | null => (raw.trim() === "" || checkParam(PCT, raw) === null ? null : `That is not a number from ${PCT.min} to ${PCT.max}. If you continue we will use ${DEFAULT_PCT}.`);

export const TEMPLATES: Record<string, Template> = {
	price_change: { params: { pct: PCT }, render: (p) => `Price changes above ${p.pct} percent need your approval before they go live.` },
	discount: { params: { pct: PCT }, render: (p) => `Discounts above ${p.pct} percent need your approval before they are offered.` },
	quote_revision: { params: { pct: PCT }, render: (p) => `Quote revisions above ${p.pct} percent need your approval before they are sent.` },
	customer_contact: {
		params: {
			quiet_start: { label: "Quiet hours start (0 to 23)", min: 0, max: 23, fallback: 21, integer: true },
			quiet_end: { label: "Quiet hours end (0 to 23)", min: 0, max: 23, fallback: 8, integer: true },
		},
		render: (p) =>
			`Texts and calls to customers only go to people who agreed to them, and never between ${hour(p.quiet_start)} and ${hour(p.quiet_end)}. Check your local rules before relying on this.`,
	},
};

const render = (id: string, params: Record<string, number>): string => TEMPLATES[id].render(params);

export const fixed = (id: string, body: string): Rule => ({ id, text: body, status: "proposed", params: {} });

// A rule the agent reads and reports against; SessionDoctor cannot check it, and the note on the rule says so.
export const NOT_ENFORCED = "SessionDoctor does not enforce this rule. The agent reads it and reports against it.";

export const humanRule = (id: string, body: string): Rule => ({ ...fixed(id, body), note: NOT_ENFORCED });

export const withParams = (id: string, params: Record<string, number>): Rule => ({ id, text: render(id, params), status: "proposed", params });

export const withPct = (id: string, pct: number): Rule => withParams(id, { pct });

export const reviewRule = (choice: unknown): Rule[] =>
	choice === "auto"
		? []
		: [choice === "never" ? fixed("review", "Negative reviews are never answered by an agent.") : fixed("review", "Replies to negative reviews need your approval before they are posted.")];

export const scenarioRules = (a: Answers, table: readonly (readonly [string, string])[]): Rule[] =>
	table.filter(([id]) => a[id] === "approve").map(([id, body]) => fixed(id, body));

export const ownRule = (a: Answers): Rule[] => {
	const own = text(a, "never_text");
	return own !== "" ? [fixed("never_text", `Your own rule: ${own}`)] : [];
};

export const setStatus = (rules: Rule[], id: string, status: RuleStatus, note?: string): Rule[] =>
	rules.map((r) => (r.id === id ? { ...r, status, ...(note !== undefined ? { note } : {}) } : r));

export const setParam = (rules: Rule[], id: string, key: string, value: number | string): Rule[] =>
	rules.map((r) => {
		const spec = r.id === id ? TEMPLATES[id]?.params[key] : undefined;
		if (!spec) return r;
		const params = { ...r.params, [key]: parseParam(spec, value) };
		return { ...r, params, text: render(id, params), status: "adjusted" as const };
	});

export const countStatuses = (rules: Rule[]): Record<RuleStatus, number> =>
	rules.reduce<Record<RuleStatus, number>>((c, r) => ({ ...c, [r.status]: c[r.status] + 1 }), { proposed: 0, confirmed: 0, adjusted: 0, discarded: 0 });

export const withoutRules = (rules: Rule[], ids: readonly string[]): Rule[] => rules.filter((r) => !ids.includes(r.id));
