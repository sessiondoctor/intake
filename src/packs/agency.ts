import { profileBuilder, text } from "../logic/profile";
import { fixed, ownRule, parsePercent, reviewRule, scenarioRules, withPct } from "../logic/rules";
import type { Rule } from "../logic/rules";
import type { Answers, Question } from "../logic/types";
import { ESCALATION_QUESTIONS, TERMS, beforeId, escalationRules, termsQuestion, termsRules } from "./gapcontent";
import { sharedRules, withShared } from "./shared";
import type { Pack } from "./types";

const SHOW_ME = { value: "approve", label: "Ask me first" };
const AUTO = { value: "auto", label: "Go ahead without asking" };
const YES_RECOMMENDED = [
	{ value: "yes", label: "Yes, I approve first (recommended)" },
	{ value: "no", label: "No, that is fine" },
];

const SIGNOFF: Record<string, string> = {
	client: "the client in writing",
	me: "you",
	both: "you and the client in writing",
};

const OWN_QUESTIONS: readonly Question[] = [
	{ id: "business_name", kind: "text", section: "basics", prompt: "What is the name of your agency or practice?" },
	{
		id: "agency_kind",
		kind: "choice",
		section: "basics",
		prompt: "What do you mainly do for clients?",
		options: [
			{ value: "marketing", label: "Marketing" },
			{ value: "design", label: "Design" },
			{ value: "web development", label: "Websites and software" },
			{ value: "consulting", label: "Consulting" },
			{ value: "communications", label: "Public relations and communications" },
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
		id: "client_count",
		kind: "choice",
		section: "basics",
		prompt: "How many clients do you serve at one time?",
		options: [
			{ value: "1 to 5 clients", label: "1 to 5" },
			{ value: "6 to 20 clients", label: "6 to 20" },
			{ value: "more than 20 clients", label: "More than 20" },
		],
	},
	{
		id: "project_value",
		kind: "choice",
		section: "basics",
		prompt: "What is a typical project or monthly retainer worth?",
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
			{ value: "status", label: "Send client status updates" },
			{ value: "drafts", label: "Draft deliverables and proposals" },
			{ value: "social", label: "Schedule social posts for clients" },
			{ value: "reports", label: "Build client reports" },
			{ value: "invoices", label: "Send invoices and reminders" },
			{ value: "email", label: "Answer client emails" },
			{ value: "meetings", label: "Schedule client meetings" },
			{ value: "reviews", label: "Reply to client reviews" },
		],
	},
	{
		id: "discount_pct",
		kind: "number",
		section: "weekly",
		prompt: "What is the biggest discount (in percent) you would give a client without checking with yourself first?",
		hint: "A number from 1 to 100. If unsure, we will use 10.",
	},
	{
		id: "quote_revision_pct",
		kind: "number",
		section: "weekly",
		prompt: "When you revise a quote or an invoice, what is the biggest change (in percent) you would make without double-checking?",
		hint: "A number from 1 to 100. If unsure, we will use 10.",
	},
	{
		id: "response_time",
		kind: "choice",
		section: "weekly",
		prompt: "How fast do you want to answer a client message?",
		options: [
			{ value: "1 hour", label: "Within 1 hour" },
			{ value: "4 hours", label: "Within 4 hours" },
			{ value: "same day", label: "The same day" },
		],
	},
	{
		id: "never_publish",
		kind: "choice",
		section: "never",
		prompt: "Who must sign off before client work is published or sent to the client's audience?",
		hint: "We recommend the client in writing.",
		options: [
			{ value: "client", label: "The client, in writing (recommended)" },
			{ value: "both", label: "Me and the client, in writing" },
			{ value: "me", label: "Me" },
		],
	},
	{
		id: "never_client_message",
		kind: "choice",
		section: "never",
		prompt: "Do you want to approve every message to a client before it goes out?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_scope_change",
		kind: "choice",
		section: "never",
		prompt: "Do you want to approve extra work or a change to what was agreed before it is accepted?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_client_data",
		kind: "choice",
		section: "never",
		prompt: "Should client data, or a login to a client's accounts, ever be used for anything outside that client's own work?",
		hint: "We recommend never.",
		options: [
			{ value: "never", label: "Never without the client's permission" },
			{ value: "ok", label: "Yes, that is fine" },
		],
	},
	{
		id: "never_portfolio",
		kind: "choice",
		section: "never",
		prompt: "Should client work or client names ever be shown in your own portfolio or case studies without permission?",
		hint: "We recommend never.",
		options: [
			{ value: "never", label: "Never without permission" },
			{ value: "ok", label: "Yes, that is fine" },
		],
	},
	{
		id: "never_brand",
		kind: "choice",
		section: "never",
		prompt: "Do you want to approve changes to a client's logo, colours, fonts, or brand wording (name, tagline, slogans) first?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_review_reply",
		kind: "choice",
		section: "never",
		prompt: "When a client leaves a bad review of your business, what should happen?",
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
		hint: "Optional. For example: never name a client's competitor, never promise a launch date.",
	},
	{ id: "deliverable_ready", kind: "scenario", section: "scenarios", prompt: "A deliverable is finished and ready for the client. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "invoice_ready", kind: "scenario", section: "scenarios", prompt: "An invoice is ready to send. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "scope_request", kind: "scenario", section: "scenarios", prompt: "A client asks for work outside what was agreed. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "payment_reminder", kind: "scenario", section: "scenarios", prompt: "A client invoice is overdue and a reminder is due. What should happen?", options: [SHOW_ME, AUTO] },
];

const QUESTIONS = withShared(beforeId(OWN_QUESTIONS, "never_text", [termsQuestion(TERMS.agency)]), ESCALATION_QUESTIONS);

const SCENARIO_RULES = [
	["deliverable_ready", "Finished deliverables need your approval before they are sent to the client."],
	["invoice_ready", "Invoices need your approval before they are sent."],
	["scope_request", "Requests for work outside the agreed scope need your approval before you reply to the client."],
	["payment_reminder", "Payment reminders need your approval before they are sent."],
] as const;

const publishRule = (choice: unknown): Rule =>
	fixed("publish_signoff", `Client work is never published without sign-off from ${SIGNOFF[String(choice)] ?? SIGNOFF.client}.`);

const compileRules = (a: Answers): Rule[] => [
	publishRule(a.never_publish),
	...(a.never_client_message === "no" ? [] : [fixed("client_message", "Messages to clients need your approval before they are sent.")]),
	withPct("discount", parsePercent(a.discount_pct)),
	withPct("quote_revision", parsePercent(a.quote_revision_pct)),
	...(a.never_scope_change === "no" ? [] : [fixed("scope_change", "Changes to what was agreed with a client need your approval before they are accepted.")]),
	...(a.never_client_data === "ok" ? [] : [fixed("client_data", "Client data and logins to client accounts are only used for that client's own work.")]),
	...(a.never_portfolio === "ok" ? [] : [fixed("portfolio", "Client work and client names are never shown in your own portfolio or case studies without the client's permission.")]),
	...(a.never_brand === "no" ? [] : [fixed("brand_change", "Changes to a client's logo, colours, fonts, or brand wording (name, tagline, slogans) need your approval before they are made.")]),
	...reviewRule(a.never_review_reply),
	...scenarioRules(a, SCENARIO_RULES),
	...sharedRules(a),
	...escalationRules(a),
	...termsRules(a, TERMS.agency),
	...ownRule(a),
];

const respond = (v: string): string => (v === "same day" ? "the same day" : `within ${v}`);

export const agency: Pack = {
	id: "agency",
	title: "Rules for your agency and its client work (early access)",
	headline: "Write down how client work should go out the door",
	valueLine: "Answer about 20 questions in 10 to 15 minutes. Get a one-page profile of your agency and a list of proposed rules you can confirm, adjust, or discard.",
	questions: QUESTIONS,
	compileRules,
	buildProfile: profileBuilder({
		questions: QUESTIONS,
		kindId: "agency_kind",
		kindFallback: "consulting",
		intro: (name, kind) => `${name} is a ${kind} agency.`,
		summaryParts: (a) => [
			text(a, "team_size") ? `Team: ${text(a, "team_size")}.` : "",
			text(a, "client_count") ? `Serves: ${text(a, "client_count")}.` : "",
			text(a, "project_value") ? `Typical project: ${text(a, "project_value")}.` : "",
			text(a, "response_time") ? `Wants to answer clients ${respond(text(a, "response_time"))}.` : "",
		],
		neverList: (a) => [
			`Never publish client work without sign-off from ${SIGNOFF[text(a, "never_publish")] ?? SIGNOFF.client}.`,
			a.never_client_message !== "no" ? "Never send a message to a client without approval." : "",
			a.never_scope_change !== "no" ? "Never accept a change to the agreed scope without approval." : "",
			a.never_client_data !== "ok" ? "Never use client data or client logins outside that client's own work." : "",
			a.never_portfolio !== "ok" ? "Never show client work or names in your portfolio without permission." : "",
			a.never_brand !== "no" ? "Never change a client's logo, colours, fonts, or brand wording without approval." : "",
			a.never_review_reply === "never" ? "Never reply to bad reviews." : "",
			text(a, "never_text"),
		],
	}),
};
