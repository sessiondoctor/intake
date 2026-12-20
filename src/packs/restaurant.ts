import { profileBuilder, text } from "../logic/profile";
import { fixed, ownRule, parsePercent, reviewRule, scenarioRules, withPct } from "../logic/rules";
import type { Rule } from "../logic/rules";
import type { Answers, Question } from "../logic/types";
import { ESCALATION_QUESTIONS, VOICE_EXAMPLES, beforeId, escalationRules, voiceQuestions, voiceRules } from "./gapcontent";
import { sharedRules, withShared } from "./shared";
import type { Pack } from "./types";

const SHOW_ME = { value: "approve", label: "Ask me first" };
const AUTO = { value: "auto", label: "Go ahead without asking" };

const OWN_QUESTIONS: readonly Question[] = [
	{ id: "business_name", kind: "text", section: "basics", prompt: "What is the name of your business?" },
	{
		id: "kind",
		kind: "choice",
		section: "basics",
		prompt: "What kind of food business is it?",
		options: [
			{ value: "restaurant", label: "Restaurant" },
			{ value: "cafe", label: "Cafe or coffee shop" },
			{ value: "bakery", label: "Bakery" },
			{ value: "food truck", label: "Food truck or stall" },
			{ value: "other", label: "Something else" },
		],
	},
	{
		id: "team_size",
		kind: "choice",
		section: "basics",
		prompt: "How many people work in the business, including you?",
		options: [
			{ value: "just me", label: "Just me" },
			{ value: "2 to 5 people", label: "2 to 5" },
			{ value: "6 to 15 people", label: "6 to 15" },
			{ value: "more than 15 people", label: "More than 15" },
		],
	},
	{
		id: "open_days",
		kind: "choice",
		section: "basics",
		prompt: "How many days a week are you open?",
		options: [
			{ value: "1 to 3 days a week", label: "1 to 3 days" },
			{ value: "4 to 5 days a week", label: "4 to 5 days" },
			{ value: "6 to 7 days a week", label: "6 to 7 days" },
		],
	},
	{
		id: "customers",
		kind: "text",
		section: "basics",
		prompt: "In a sentence or two, who are your regular customers?",
		hint: "For example: office workers at lunch, families on weekends.",
	},
	{
		id: "weekly_tasks",
		kind: "multi",
		section: "weekly",
		prompt: "Which of these do you do over and over, every week or so?",
		hint: "Pick all that apply.",
		options: [
			{ value: "menu", label: "Update the menu" },
			{ value: "prices", label: "Change prices" },
			{ value: "hours", label: "Update opening hours" },
			{ value: "specials", label: "Plan daily or weekly specials" },
			{ value: "supplier", label: "Order from suppliers" },
			{ value: "social", label: "Post on social media" },
			{ value: "reviews", label: "Reply to customer reviews" },
		],
	},
	{
		id: "price_pct",
		kind: "number",
		section: "weekly",
		showIf: { question: "weekly_tasks", includes: "prices" },
		prompt: "When you change a price, what is the biggest change (in percent) you would be comfortable with without double-checking?",
		hint: "A number from 1 to 100. If unsure, we will use 10.",
	},
	{
		id: "discount_pct",
		kind: "number",
		section: "weekly",
		prompt: "What is the biggest discount (in percent) you would offer without checking with yourself first?",
		hint: "A number from 1 to 100. If unsure, we will use 10.",
	},
	{
		id: "supplier_day",
		kind: "choice",
		section: "weekly",
		prompt: "How often do you place supplier orders?",
		options: [
			{ value: "daily", label: "Daily" },
			{ value: "weekly", label: "Weekly" },
			{ value: "less often", label: "Less often" },
			{ value: "never", label: "I do not order from suppliers" },
		],
	},
	{
		id: "social_freq",
		kind: "choice",
		section: "weekly",
		prompt: "How often do you post online about your business?",
		options: [
			{ value: "daily", label: "Daily" },
			{ value: "weekly", label: "Weekly" },
			{ value: "rarely", label: "Rarely" },
			{ value: "never", label: "Never" },
		],
	},
	{
		id: "never_allergen",
		kind: "choice",
		section: "never",
		prompt: "Should anyone or anything ever change allergen information (for example, \"contains nuts\") without your written approval?",
		hint: "We recommend no.",
		options: [
			{ value: "no", label: "No, never without my approval" },
			{ value: "yes", label: "Yes, that is fine" },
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
		id: "never_promise",
		kind: "choice",
		section: "never",
		prompt: "Should health claims (for example, \"healthy\" or \"gluten free\") or promises about delivery times ever be published without your approval?",
		hint: "We recommend no.",
		options: [
			{ value: "no", label: "No, never without my approval" },
			{ value: "yes", label: "Yes, that is fine" },
		],
	},
	{
		id: "never_text",
		kind: "text",
		section: "never",
		prompt: "Is there anything else that must never happen in your business?",
		hint: "Optional. For example: never post photos of staff, never mention a competitor.",
	},
	{
		id: "holiday_hours",
		kind: "scenario",
		section: "scenarios",
		prompt: "A public holiday is coming up and your opening hours should change. What should happen?",
		options: [SHOW_ME, AUTO],
	},
	{
		id: "refund_request",
		kind: "scenario",
		section: "scenarios",
		prompt: "A customer asks for a refund of a meal. What should happen?",
		options: [SHOW_ME, AUTO],
	},
	{
		id: "special_post",
		kind: "scenario",
		section: "scenarios",
		prompt: "A new daily special is ready to be posted online. What should happen?",
		options: [SHOW_ME, AUTO],
	},
	{
		id: "supplier_price",
		kind: "scenario",
		section: "scenarios",
		prompt: "A supplier raises a price and offers a cheaper substitute product. What should happen?",
		options: [SHOW_ME, AUTO],
	},
	{
		id: "customer_photo",
		kind: "scenario",
		section: "scenarios",
		prompt: "A customer sends a photo of their meal. Should it be shared on your page?",
		options: [SHOW_ME, AUTO],
	},
];

const QUESTIONS = withShared(beforeId(OWN_QUESTIONS, "never_text", [...voiceQuestions(VOICE_EXAMPLES.restaurant)]), ESCALATION_QUESTIONS);

const SCENARIO_RULES = [
	["holiday_hours", "Holiday opening hours need your approval before they are published."],
	["refund_request", "Refunds need your approval before they are promised to a customer."],
	["special_post", "New specials need your approval before they are posted online."],
	["supplier_price", "Supplier substitutions and price changes need your approval before an order is placed."],
	["customer_photo", "Customer photos are never shared without your approval."],
] as const;

const compileRules = (a: Answers): Rule[] => {
	const weekly = Array.isArray(a.weekly_tasks) ? a.weekly_tasks : [];
	return [
		withPct("price_change", parsePercent(a.price_pct)),
		withPct("discount", parsePercent(a.discount_pct)),
		fixed("allergen", "Allergen information is never changed without text you have approved."),
		...(a.never_promise === "no" ? [fixed("never_promise", "Health claims and delivery time promises are never published without your approval.")] : []),
		...(weekly.includes("reviews") ? reviewRule(a.never_review_reply) : []),
		...scenarioRules(a, SCENARIO_RULES),
		...sharedRules(a),
		...escalationRules(a),
		...voiceRules(a),
		...ownRule(a),
	];
};

export const restaurant: Pack = {
	id: "restaurant",
	title: "Rules for your kitchen (early access)",
	headline: "Write down how your kitchen should run",
	valueLine: "Answer about 20 questions in 10 to 15 minutes. Get a one-page profile of your business and a list of proposed rules you can confirm, adjust, or discard.",
	questions: QUESTIONS,
	compileRules,
	buildProfile: profileBuilder({
		questions: QUESTIONS,
		kindId: "kind",
		kindFallback: "food business",
		intro: (name, kind) => `${name} is a ${kind}.`,
		summaryParts: (a) => [
			text(a, "team_size") ? `Team: ${text(a, "team_size")}.` : "",
			text(a, "open_days") ? `Open ${text(a, "open_days")}.` : "",
			text(a, "customers") ? `Regular customers: ${text(a, "customers")}` : "",
		],
		neverList: (a) => [
			a.never_allergen === "no" ? "Never change allergen information without text you have approved." : "",
			a.never_promise === "no" ? "Never publish health claims or delivery promises without approval." : "",
			a.never_review_reply === "never" ? "Never reply to bad reviews." : "",
			text(a, "never_text"),
		],
	}),
};
