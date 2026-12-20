import { profileBuilder, text } from "../logic/profile";
import { TEMPLATES, fixed, ownRule, parseParam, parsePercent, reviewRule, scenarioRules, withParams, withPct } from "../logic/rules";
import type { ParamSpec, Rule } from "../logic/rules";
import type { Answers, Question } from "../logic/types";
import { ESCALATION_QUESTIONS, TERMS, VOICE_EXAMPLES, beforeId, escalationRules, termsQuestion, termsRules, voiceQuestions, voiceRules } from "./gapcontent";
import { sharedRules, withShared } from "./shared";
import type { Pack } from "./types";

const SHOW_ME = { value: "approve", label: "Ask me first" };
const AUTO = { value: "auto", label: "Go ahead without asking" };
const YES_RECOMMENDED = [
	{ value: "yes", label: "Yes, I approve first (recommended)" },
	{ value: "no", label: "No, that is fine" },
];

// Amount templates are registered here because the shared template table has no money rule yet. Move them into logic/rules.ts when the table is next edited.
const amount = (fallback: number): ParamSpec => ({ label: "Amount in your own currency (1 to 1000000)", min: 1, max: 1000000, fallback, integer: true });
const REFUND_AMOUNT = amount(50);
const SUPPLIER_AMOUNT = amount(500);
TEMPLATES.refund_amount = { params: { amount: REFUND_AMOUNT }, render: (p) => `Refunds above ${p.amount} need your approval before they are paid.` };
TEMPLATES.supplier_spend = { params: { amount: SUPPLIER_AMOUNT }, render: (p) => `Supplier orders above ${p.amount} need your approval before they are placed.` };

const OWN_QUESTIONS: readonly Question[] = [
	{ id: "business_name", kind: "text", section: "basics", prompt: "What is the name of your shop?" },
	{
		id: "shop_type",
		kind: "choice",
		section: "basics",
		prompt: "What does your shop mainly sell?",
		options: [
			{ value: "physical goods", label: "Physical products I stock" },
			{ value: "handmade goods", label: "Things I make myself" },
			{ value: "dropshipped goods", label: "Products shipped by a supplier" },
			{ value: "digital goods", label: "Digital products or downloads" },
			{ value: "other products", label: "Something else" },
		],
	},
	{
		id: "team_size",
		kind: "choice",
		section: "basics",
		prompt: "How many people work in the shop, including you?",
		options: [
			{ value: "just me", label: "Just me" },
			{ value: "2 to 5 people", label: "2 to 5" },
			{ value: "6 to 15 people", label: "6 to 15" },
			{ value: "more than 15 people", label: "More than 15" },
		],
	},
	{
		id: "order_volume",
		kind: "choice",
		section: "basics",
		prompt: "How many orders do you get in a month?",
		options: [
			{ value: "under 100", label: "Under 100" },
			{ value: "100 to 1000", label: "100 to 1000" },
			{ value: "over 1000", label: "Over 1000" },
		],
	},
	{
		id: "typical_order",
		kind: "choice",
		section: "basics",
		prompt: "What is a typical order worth?",
		options: [
			{ value: "under 50", label: "Under 50" },
			{ value: "50 to 200", label: "50 to 200" },
			{ value: "over 200", label: "Over 200" },
		],
	},
	{
		id: "weekly_tasks",
		kind: "multi",
		section: "weekly",
		prompt: "Which of these do you do over and over, every week or so?",
		hint: "Pick all that apply.",
		options: [
			{ value: "refunds", label: "Handle refunds and returns" },
			{ value: "customer_emails", label: "Answer customer emails" },
			{ value: "listings", label: "Update product listings" },
			{ value: "prices", label: "Change prices" },
			{ value: "coupons", label: "Create discounts and coupons" },
			{ value: "stock", label: "Check stock and reorder from suppliers" },
			{ value: "reviews", label: "Reply to reviews" },
			{ value: "disputes", label: "Deal with payment disputes" },
		],
	},
	{
		id: "refund_amount",
		kind: "number",
		section: "weekly",
		prompt: "What is the biggest refund you would pay without checking with yourself first?",
		hint: "A whole amount in your own currency. If unsure, we will use 50.",
	},
	{
		id: "discount_pct",
		kind: "number",
		section: "weekly",
		prompt: "What is the biggest discount (in percent) you would offer without checking with yourself first?",
		hint: "A number from 1 to 100. If unsure, we will use 10.",
	},
	{
		id: "price_change_pct",
		kind: "number",
		section: "weekly",
		showIf: { question: "weekly_tasks", includes: "prices" },
		prompt: "When you change a price, what is the biggest change (in percent) you would make without double-checking?",
		hint: "A number from 1 to 100. If unsure, we will use 10.",
	},
	{
		id: "supplier_amount",
		kind: "number",
		section: "weekly",
		prompt: "What is the biggest supplier order you would place without checking with yourself first?",
		hint: "A whole amount in your own currency. If unsure, we will use 500.",
	},
	{
		id: "never_coupons",
		kind: "choice",
		section: "never",
		prompt: "Do you want to approve new coupon codes before they are created?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_cancel_shipped",
		kind: "choice",
		section: "never",
		prompt: "Do you want to approve cancelling an order that has already shipped?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_customer_data",
		kind: "choice",
		section: "never",
		prompt: "Should customer names, addresses, or order details ever be shared outside the shop?",
		hint: "We recommend never.",
		options: [
			{ value: "never", label: "Never, only what delivery needs" },
			{ value: "ok", label: "Yes, that is fine" },
		],
	},
	{
		id: "never_review_reply",
		kind: "choice",
		section: "never",
		prompt: "When a customer leaves a bad review, what should happen?",
		options: [
			{ value: "approve", label: "Show me a draft reply and wait for my approval" },
			{ value: "never", label: "Never reply to bad reviews at all" },
			{ value: "auto", label: "Reply on my behalf" },
		],
	},
	{
		id: "never_text",
		kind: "text",
		section: "never",
		prompt: "Is there anything else that must never happen in your shop?",
		hint: "Optional. For example: never refund a custom order, never promise a delivery date.",
	},
	{ id: "late_refund", kind: "scenario", section: "scenarios", prompt: "A customer asks for a refund after your return window has closed. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "sold_out", kind: "scenario", section: "scenarios", prompt: "A popular item sells out. What should happen to its listing?", options: [SHOW_ME, AUTO] },
	{ id: "listing_edit", kind: "scenario", section: "scenarios", prompt: "A product title, photo, or description needs to change. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "supplier_reorder", kind: "scenario", section: "scenarios", prompt: "Stock is running low and a supplier reorder is due. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "angry_customer", kind: "scenario", section: "scenarios", prompt: "An unhappy customer sends an angry email. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "chargeback_case", kind: "scenario", section: "scenarios", prompt: "A customer disputes a payment with their bank. What should happen?", options: [SHOW_ME, AUTO] },
];

const QUESTIONS = withShared(beforeId(OWN_QUESTIONS, "never_text", [...voiceQuestions(VOICE_EXAMPLES.shop), termsQuestion(TERMS.shop)]), ESCALATION_QUESTIONS);

const SCENARIO_RULES = [
	["late_refund", "Refunds after the return window has closed need your approval before they are paid."],
	["sold_out", "Changes to a listing for a sold out item need your approval before they go live."],
	["listing_edit", "Changes to product titles, photos, and descriptions need your approval before they go live."],
	["supplier_reorder", "Supplier reorders need your approval before they are placed."],
	["angry_customer", "Replies to angry customer emails need your approval before they are sent."],
	["chargeback_case", "Responses to payment disputes need your approval before they are submitted."],
] as const;

const compileRules = (a: Answers): Rule[] => [
	withParams("refund_amount", { amount: parseParam(REFUND_AMOUNT, a.refund_amount) }),
	withPct("discount", parsePercent(a.discount_pct)),
	withPct("price_change", parsePercent(a.price_change_pct)),
	withParams("supplier_spend", { amount: parseParam(SUPPLIER_AMOUNT, a.supplier_amount) }),
	...(a.never_coupons === "no" ? [] : [fixed("coupon_codes", "New coupon codes need your approval before they are created.")]),
	...(a.never_cancel_shipped === "no" ? [] : [fixed("cancel_shipped", "Orders that have already shipped are never cancelled without your approval.")]),
	fixed("payout_settings", "Payment and payout settings are never changed by an agent."),
	...(a.never_customer_data === "ok" ? [] : [fixed("customer_privacy", "Customer names, addresses, and order details are never shared outside the shop except for delivery.")]),
	...reviewRule(a.never_review_reply),
	...scenarioRules(a, SCENARIO_RULES),
	...sharedRules(a),
	...escalationRules(a),
	...voiceRules(a),
	...termsRules(a, TERMS.shop),
	...ownRule(a),
];

export const shop: Pack = {
	id: "shop",
	title: "Rules for your online shop (early access)",
	headline: "Write down how your online shop should run",
	valueLine: "Answer about 20 questions in 10 to 15 minutes. Get a one-page profile of your shop and a list of proposed rules for refunds, prices, and orders that you can confirm, adjust, or discard.",
	questions: QUESTIONS,
	compileRules,
	buildProfile: profileBuilder({
		questions: QUESTIONS,
		kindId: "shop_type",
		kindFallback: "products",
		intro: (name, kind) => `${name} is an online shop selling ${kind}.`,
		summaryParts: (a) => [
			text(a, "team_size") ? `Team: ${text(a, "team_size")}.` : "",
			text(a, "order_volume") ? `Orders per month: ${text(a, "order_volume")}.` : "",
			text(a, "typical_order") ? `Typical order: ${text(a, "typical_order")}.` : "",
			a.refund_amount !== undefined ? `Refunds above ${parseParam(REFUND_AMOUNT, a.refund_amount)} need approval.` : "",
		],
		neverList: (a) => [
			"Never change payment or payout settings.",
			a.never_cancel_shipped !== "no" ? "Never cancel a shipped order without approval." : "",
			a.never_customer_data !== "ok" ? "Never share customer details outside the shop except for delivery." : "",
			a.never_review_reply === "never" ? "Never reply to bad reviews." : "",
			text(a, "never_text"),
		],
	}),
};
