import { profileBuilder, text } from "../logic/profile";
import { fixed, ownRule, parsePercent, reviewRule, scenarioRules, withParams, withPct } from "../logic/rules";
import type { Rule } from "../logic/rules";
import type { Answers, Question } from "../logic/types";
import { ESCALATION_QUESTIONS, VOICE_EXAMPLES, beforeId, escalationRules, voiceQuestions, voiceRules } from "./gapcontent";
import { sharedRules, withShared } from "./shared";
import type { Pack } from "./types";

const SHOW_ME = { value: "approve", label: "Ask me first" };
const AUTO = { value: "auto", label: "Go ahead without asking" };
const YES_RECOMMENDED = [
	{ value: "yes", label: "Yes, I approve first (recommended)" },
	{ value: "no", label: "No, that is fine" },
];

const OWN_QUESTIONS: readonly Question[] = [
	{ id: "business_name", kind: "text", section: "basics", prompt: "What is the name of your business?" },
	{
		id: "trade",
		kind: "choice",
		section: "basics",
		prompt: "What is your main trade?",
		options: [
			{ value: "deck", label: "Decks" },
			{ value: "fence", label: "Fences" },
			{ value: "roofing", label: "Roofing" },
			{ value: "renovation", label: "Renovation" },
			{ value: "landscaping", label: "Landscaping" },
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
	{ id: "service_area", kind: "text", section: "basics", prompt: "Where do you work?", hint: "For example: the towns or counties you cover." },
	{
		id: "job_value",
		kind: "choice",
		section: "basics",
		prompt: "What is a typical job worth?",
		options: [
			{ value: "under 5k", label: "Under 5k" },
			{ value: "5k to 20k", label: "5k to 20k" },
			{ value: "over 20k", label: "Over 20k" },
		],
	},
	{
		id: "weekly_tasks",
		kind: "multi",
		section: "weekly",
		prompt: "Which of these do you do over and over, every week or so?",
		hint: "Pick all that apply.",
		options: [
			{ value: "website", label: "Update the website" },
			{ value: "gallery", label: "Add project photos to the gallery" },
			{ value: "quotes", label: "Write quotes and estimates" },
			{ value: "followup", label: "Follow up with leads" },
			{ value: "review_requests", label: "Ask customers for reviews" },
			{ value: "scheduling", label: "Schedule estimates" },
			{ value: "social", label: "Post on social media" },
			{ value: "promotions", label: "Run seasonal promotions" },
		],
	},
	{
		id: "discount_pct",
		kind: "number",
		section: "weekly",
		prompt: "What is the biggest discount (in percent) you would offer without checking with yourself first?",
		hint: "A number from 1 to 100. If unsure, we will use 10.",
	},
	{
		id: "quote_revision_pct",
		kind: "number",
		section: "weekly",
		prompt: "When you revise a quote, what is the biggest change (in percent) you would make without double-checking?",
		hint: "A number from 1 to 100. If unsure, we will use 10.",
	},
	{
		id: "response_time",
		kind: "choice",
		section: "weekly",
		prompt: "How fast do you want to respond to a new lead?",
		options: [
			{ value: "5 minutes", label: "Within 5 minutes" },
			{ value: "1 hour", label: "Within 1 hour" },
			{ value: "same day", label: "The same day" },
		],
	},
	{
		id: "never_price_change",
		kind: "choice",
		section: "never",
		prompt: "Do you want to approve changes to price ranges or promises on your website first?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_credentials",
		kind: "choice",
		section: "never",
		prompt: "Do you want to approve changes to licence, insurance, or warranty wording on your website first?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_text_customers",
		kind: "choice",
		section: "never",
		prompt: "Should past customers ever be texted without their agreement?",
		hint: "We recommend never.",
		options: [
			{ value: "never", label: "Never, only people who agreed" },
			{ value: "ok", label: "Yes, that is fine" },
		],
	},
	{
		id: "never_share_photos",
		kind: "choice",
		section: "never",
		prompt: "Should customer photos or addresses ever be posted without the customer's permission?",
		hint: "We recommend never.",
		options: [
			{ value: "never", label: "Never without permission" },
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
		prompt: "Is there anything else that must never happen in your business?",
		hint: "Optional. For example: never mention a competitor, never promise a start date.",
	},
	{ id: "gallery_photos", kind: "scenario", section: "scenarios", prompt: "New project photos are ready for your gallery. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "promo_banner", kind: "scenario", section: "scenarios", prompt: "A seasonal promotion banner is ready for your site. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "after_hours_lead", kind: "scenario", section: "scenarios", prompt: "A lead arrives after hours. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "quote_revision_request", kind: "scenario", section: "scenarios", prompt: "A customer asks for a quote revision. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "warranty_claim", kind: "scenario", section: "scenarios", prompt: "A customer sends a warranty claim message. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "financing_change", kind: "scenario", section: "scenarios", prompt: "Your financing offer changes. What should happen?", options: [SHOW_ME, AUTO] },
];

const QUESTIONS = withShared(beforeId(OWN_QUESTIONS, "never_text", [...voiceQuestions(VOICE_EXAMPLES.contractor)]), ESCALATION_QUESTIONS);

const SCENARIO_RULES = [
	["gallery_photos", "New project photos need your approval before they go in the gallery."],
	["promo_banner", "Seasonal promotion banners need your approval before they go on your site."],
	["after_hours_lead", "Replies to leads that arrive after hours need your approval before they are sent."],
	["quote_revision_request", "Quote revisions need your approval before they are sent to the customer."],
	["warranty_claim", "Warranty claim messages need your approval before they are sent."],
	["financing_change", "Changes to a financing offer need your approval before they are published."],
] as const;

const compileRules = (a: Answers): Rule[] => [
	...(a.never_price_change === "no" ? [] : [fixed("price_range", "Price ranges and promises on your website are never changed without your approval.")]),
	withPct("discount", parsePercent(a.discount_pct)),
	withPct("quote_revision", parsePercent(a.quote_revision_pct)),
	fixed("credentials", "Licence, insurance, and warranty wording is never changed without text you have approved."),
	...(a.never_text_customers === "ok" ? [] : [withParams("customer_contact", { quiet_start: 21, quiet_end: 8 })]),
	...reviewRule(a.never_review_reply),
	...(a.never_share_photos === "ok" ? [] : [fixed("customer_privacy", "Customer photos and addresses are never shared without the customer's permission.")]),
	fixed("website_contact", "Changes to website forms and contact details always need your approval."),
	...scenarioRules(a, SCENARIO_RULES),
	...sharedRules(a),
	...escalationRules(a),
	...voiceRules(a),
	...ownRule(a),
];

const respond = (v: string): string => (v === "same day" ? "the same day" : `within ${v}`);

export const contractor: Pack = {
	id: "contractor",
	title: "Rules for your crew and website (early access)",
	headline: "Write down how your crew and your website should run",
	valueLine: "Answer about 20 questions in 10 to 15 minutes. Get a one-page profile of your business and a list of proposed rules you can confirm, adjust, or discard.",
	questions: QUESTIONS,
	compileRules,
	buildProfile: profileBuilder({
		questions: QUESTIONS,
		kindId: "trade",
		kindFallback: "home-service",
		intro: (name, kind) => `${name} is a ${kind} contractor.`,
		summaryParts: (a) => [
			text(a, "team_size") ? `Team: ${text(a, "team_size")}.` : "",
			text(a, "service_area") ? `Works in: ${text(a, "service_area")}.` : "",
			text(a, "job_value") ? `Typical job: ${text(a, "job_value")}.` : "",
			text(a, "response_time") ? `Wants to answer new leads ${respond(text(a, "response_time"))}.` : "",
		],
		neverList: (a) => [
			a.never_price_change !== "no" ? "Never change price ranges or promises on the website without approval." : "",
			"Never change licence, insurance, or warranty wording without approved text.",
			a.never_text_customers !== "ok" ? "Never text past customers without their agreement." : "",
			a.never_share_photos !== "ok" ? "Never share customer photos or addresses without permission." : "",
			a.never_review_reply === "never" ? "Never reply to bad reviews." : "",
			text(a, "never_text"),
		],
	}),
};
