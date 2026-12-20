import { profileBuilder, text } from "../logic/profile";
import { fixed, ownRule, parseParam, reviewRule, scenarioRules, TEMPLATES, withParams } from "../logic/rules";
import type { ParamSpec, Rule } from "../logic/rules";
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

// The spending limit is in whole dollars. A dollar limit is not a percent, so it has its own template.
// Proposed home: TEMPLATES in logic/rules.ts. It is registered here so this file works on its own.
export const REPAIR_LIMIT: ParamSpec = { label: "Spending limit in dollars (1 to 1000000)", min: 1, max: 1000000, fallback: 500, integer: true };
TEMPLATES.repair_limit = {
	params: { amount: REPAIR_LIMIT },
	render: (p) => `Repairs and maintenance that cost more than $${p.amount} need your approval before they are ordered.`,
};

const OWN_QUESTIONS: readonly Question[] = [
	{ id: "business_name", kind: "text", section: "basics", prompt: "What is the name of your business?" },
	{
		id: "portfolio",
		kind: "choice",
		section: "basics",
		prompt: "What kind of property do you manage?",
		options: [
			{ value: "single-family homes", label: "Single-family homes" },
			{ value: "apartment buildings", label: "Apartment buildings" },
			{ value: "commercial space", label: "Commercial space" },
			{ value: "vacation rentals", label: "Vacation rentals" },
			{ value: "a mix of property types", label: "A mix of these" },
		],
	},
	{
		id: "units",
		kind: "choice",
		section: "basics",
		prompt: "How many units do you manage?",
		options: [
			{ value: "under 20 units", label: "Under 20" },
			{ value: "20 to 100 units", label: "20 to 100" },
			{ value: "over 100 units", label: "Over 100" },
		],
	},
	{
		id: "ownership",
		kind: "choice",
		section: "basics",
		prompt: "Whose property is it?",
		options: [
			{ value: "owned by me", label: "Mine" },
			{ value: "owned by other people", label: "Other owners, I manage it for them" },
			{ value: "owned by me and by other people", label: "Both" },
		],
	},
	{ id: "service_area", kind: "text", section: "basics", prompt: "Where are your properties?", hint: "For example: the towns or neighborhoods you cover." },
	{
		id: "weekly_tasks",
		kind: "multi",
		section: "weekly",
		prompt: "Which of these do you do over and over, every week or so?",
		hint: "Pick all that apply.",
		options: [
			{ value: "maintenance", label: "Answer maintenance requests" },
			{ value: "vendors", label: "Schedule vendors and repairs" },
			{ value: "showings", label: "Schedule showings" },
			{ value: "listings", label: "Update listings" },
			{ value: "rent", label: "Follow up on late rent" },
			{ value: "leases", label: "Prepare lease renewals" },
			{ value: "statements", label: "Send owner statements" },
			{ value: "inspections", label: "Plan inspections" },
		],
	},
	{
		id: "repair_limit",
		kind: "choice",
		section: "weekly",
		prompt: "What is the most a single repair can cost before you want to approve it?",
		hint: "Anything above this amount waits for you. If unsure, we will use 500.",
		options: [
			{ value: "100", label: "$100" },
			{ value: "250", label: "$250" },
			{ value: "500", label: "$500" },
			{ value: "1000", label: "$1,000" },
			{ value: "2500", label: "$2,500" },
		],
	},
	{
		id: "response_time",
		kind: "choice",
		section: "weekly",
		prompt: "How fast do you want to answer a tenant's request?",
		options: [
			{ value: "1 hour", label: "Within 1 hour" },
			{ value: "4 hours", label: "Within 4 hours" },
			{ value: "same day", label: "The same day" },
		],
	},
	{
		id: "never_vendor_change",
		kind: "choice",
		section: "never",
		prompt: "Do you want to approve it first when a new vendor is hired or a regular vendor is replaced?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_late_notice",
		kind: "choice",
		section: "never",
		prompt: "Do you want to approve late rent or lease notices before they go to tenants?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_deposit",
		kind: "choice",
		section: "never",
		prompt: "Do you want to approve deposit deductions and refunds before they are decided?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_tenant_details",
		kind: "choice",
		section: "never",
		prompt: "Should tenant names, phone numbers, or payment details ever be shared with someone outside the people involved?",
		hint: "We recommend never.",
		options: [
			{ value: "never", label: "Never" },
			{ value: "ok", label: "Yes, that is fine" },
		],
	},
	{
		id: "never_review_reply",
		kind: "choice",
		section: "never",
		prompt: "When a tenant or owner leaves a bad review, what should happen?",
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
		hint: "Optional. For example: never promise a move-in date, never talk about another tenant.",
	},
	{ id: "emergency_repair", kind: "scenario", section: "scenarios", prompt: "A tenant reports an emergency, such as a burst pipe, and a repair is needed right now. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "entry_notice", kind: "scenario", section: "scenarios", prompt: "A visit to a tenant's unit needs a notice of entry. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "lease_renewal", kind: "scenario", section: "scenarios", prompt: "A lease is up for renewal and the terms are ready to send. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "listing_change", kind: "scenario", section: "scenarios", prompt: "A listing needs a new price, photos, or description. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "owner_statement", kind: "scenario", section: "scenarios", prompt: "A monthly statement is ready to go to a property owner. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "owner_payout", kind: "scenario", section: "scenarios", prompt: "An owner payout is ready to be sent. What should happen?", options: [SHOW_ME, AUTO] },
];

const QUESTIONS = withShared(beforeId(OWN_QUESTIONS, "never_text", [...voiceQuestions(VOICE_EXAMPLES.property)]), ESCALATION_QUESTIONS);

const SCENARIO_RULES = [
	["emergency_repair", "Emergency repairs need your approval before a vendor is sent."],
	["entry_notice", "Notices of entry need your approval before they are sent to a tenant."],
	["lease_renewal", "Lease renewal terms need your approval before they are sent."],
	["listing_change", "Listing changes need your approval before they go live."],
	["owner_statement", "Owner statements need your approval before they are sent."],
	["owner_payout", "Owner payouts need your approval before they are sent."],
] as const;

const compileRules = (a: Answers): Rule[] => [
	withParams("repair_limit", { amount: parseParam(REPAIR_LIMIT, a.repair_limit) }),
	...(a.never_vendor_change === "no" ? [] : [fixed("vendor_change", "Hiring a new vendor or replacing a regular vendor needs your approval.")]),
	...(a.never_late_notice === "no" ? [] : [fixed("late_notice", "Late rent and lease notices need your approval before they are sent to a tenant.")]),
	fixed("eviction_notice", "Eviction notices, court papers, and lease terminations are always handled by a person, never by an agent."),
	fixed("rent_change", "Rent changes always need your approval before they are told to a tenant."),
	...(a.never_deposit === "no" ? [] : [fixed("deposit_deduction", "Deposit deductions and refunds need your approval before they are decided.")]),
	...(a.never_tenant_details === "ok" ? [] : [fixed("tenant_privacy", "Tenant names, phone numbers, and payment details are never shared outside the people involved.")]),
	...reviewRule(a.never_review_reply),
	...scenarioRules(a, SCENARIO_RULES),
	...sharedRules(a),
	...escalationRules(a),
	...voiceRules(a),
	...ownRule(a),
];

const respond = (v: string): string => (v === "same day" ? "the same day" : `within ${v}`);

export const property: Pack = {
	id: "property",
	title: "Rules for your properties and tenants (early access)",
	headline: "Write down how your properties and tenant messages should run",
	valueLine: "Answer about 20 questions in 10 to 15 minutes. Get a one-page profile of your property business and a list of proposed rules you can confirm, adjust, or discard.",
	questions: QUESTIONS,
	compileRules,
	buildProfile: profileBuilder({
		questions: QUESTIONS,
		kindId: "portfolio",
		kindFallback: "rental properties",
		intro: (name, kind) => `${name} manages ${kind}.`,
		summaryParts: (a) => [
			text(a, "units") ? `Size: ${text(a, "units")}.` : "",
			text(a, "ownership") ? `The properties are ${text(a, "ownership")}.` : "",
			text(a, "service_area") ? `Located in: ${text(a, "service_area")}.` : "",
			`Repairs above $${parseParam(REPAIR_LIMIT, a.repair_limit)} wait for approval.`,
			text(a, "response_time") ? `Wants to answer tenant requests ${respond(text(a, "response_time"))}.` : "",
		],
		neverList: (a) => [
			"Never handle eviction notices, court papers, or lease terminations without a person.",
			"Never change rent without approval.",
			a.never_vendor_change !== "no" ? "Never hire or replace a vendor without approval." : "",
			a.never_deposit !== "no" ? "Never decide deposit deductions or refunds without approval." : "",
			a.never_tenant_details !== "ok" ? "Never share tenant names, phone numbers, or payment details." : "",
			a.never_review_reply === "never" ? "Never reply to bad reviews." : "",
			text(a, "never_text"),
		],
	}),
};
