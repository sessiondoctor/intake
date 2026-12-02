import { text } from "./profile";
import type { Answers } from "./types";

export type RuleStatus = "proposed" | "confirmed" | "adjusted" | "discarded";
export type Rule = { id: string; text: string; status: RuleStatus; params: Record<string, number>; note?: string };

export const DEFAULT_PCT = 10;

export const parsePercent = (v: unknown): number => {
	const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
	return Number.isFinite(n) && n >= 1 && n <= 100 ? n : DEFAULT_PCT;
};

const TEMPLATES: Record<string, (p: Record<string, number>) => string> = {
	price_change: (p) => `Price changes above ${p.pct} percent need your approval before they go live.`,
	discount: (p) => `Discounts above ${p.pct} percent need your approval before they are offered.`,
};

const render = (id: string, params: Record<string, number>): string => TEMPLATES[id](params);

const fixed = (id: string, body: string): Rule => ({ id, text: body, status: "proposed", params: {} });

const withPct = (id: string, pct: number): Rule => ({ id, text: render(id, { pct }), status: "proposed", params: { pct } });

export const compileRules = (a: Answers): Rule[] => {
	const weekly = Array.isArray(a.weekly_tasks) ? a.weekly_tasks : [];
	const rules: Rule[] = [withPct("price_change", parsePercent(a.price_pct)), withPct("discount", parsePercent(a.discount_pct))];
	rules.push(fixed("allergen", "Allergen information is never changed without text you have approved."));
	if (a.never_promise === "no") rules.push(fixed("never_promise", "Health claims and delivery time promises are never published without your approval."));
	if (weekly.includes("reviews") && a.never_review_reply !== "auto") {
		rules.push(
			a.never_review_reply === "never"
				? fixed("review", "Negative reviews are never answered by an agent.")
				: fixed("review", "Replies to negative reviews need your approval before they are posted."),
		);
	}
	if (a.holiday_hours === "approve") rules.push(fixed("holiday_hours", "Holiday opening hours need your approval before they are published."));
	if (a.refund_request === "approve") rules.push(fixed("refund_request", "Refunds need your approval before they are promised to a customer."));
	if (a.special_post === "approve") rules.push(fixed("special_post", "New specials need your approval before they are posted online."));
	if (a.supplier_price === "approve") rules.push(fixed("supplier_price", "Supplier substitutions and price changes need your approval before an order is placed."));
	if (a.customer_photo === "approve") rules.push(fixed("customer_photo", "Customer photos are never shared without your approval."));
	const own = text(a, "never_text");
	if (own !== "") rules.push(fixed("never_text", `Your own rule: ${own}`));
	return rules;
};

export const setStatus = (rules: Rule[], id: string, status: RuleStatus, note?: string): Rule[] =>
	rules.map((r) => (r.id === id ? { ...r, status, ...(note !== undefined ? { note } : {}) } : r));

export const setParam = (rules: Rule[], id: string, key: string, value: number): Rule[] =>
	rules.map((r) => {
		if (r.id !== id || !(id in TEMPLATES)) return r;
		const params = { ...r.params, [key]: parsePercent(value) };
		return { ...r, params, text: render(id, params), status: "adjusted" as const };
	});

export const countStatuses = (rules: Rule[]): Record<RuleStatus, number> =>
	rules.reduce<Record<RuleStatus, number>>((c, r) => ({ ...c, [r.status]: c[r.status] + 1 }), { proposed: 0, confirmed: 0, adjusted: 0, discarded: 0 });
