import { profileBuilder, text } from "../logic/profile";
import { TEMPLATES, fixed, ownRule, parseParam, reviewRule, scenarioRules, withParams } from "../logic/rules";
import type { ParamSpec, Rule } from "../logic/rules";
import type { Answers, Question } from "../logic/types";
import { TERMS, VOICE_EXAMPLES, beforeId, termsQuestion, termsRules, voiceQuestions, voiceRules } from "./gapcontent";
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
const PAYMENT_AMOUNT = amount(500);
const JOURNAL_AMOUNT = amount(1000);
TEMPLATES.payment_amount = { params: { amount: PAYMENT_AMOUNT }, render: (p) => `Payments or transfers of money above ${p.amount} for a client need your approval before they are made.` };
TEMPLATES.journal_amount = { params: { amount: JOURNAL_AMOUNT }, render: (p) => `Journal entries and adjustments above ${p.amount} need your approval before they are posted.` };

const OWN_QUESTIONS: readonly Question[] = [
	{ id: "business_name", kind: "text", section: "basics", prompt: "What is the name of your firm?" },
	{
		id: "practice_type",
		kind: "choice",
		section: "basics",
		prompt: "What kind of firm is it?",
		options: [
			{ value: "bookkeeping", label: "Bookkeeping" },
			{ value: "accounting", label: "Accounting or tax" },
			{ value: "legal", label: "Law" },
			{ value: "consulting", label: "Consulting" },
			{ value: "other professional", label: "Something else" },
		],
	},
	{
		id: "team_size",
		kind: "choice",
		section: "basics",
		prompt: "How many people work in the firm, including you?",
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
		prompt: "How many clients do you look after?",
		options: [
			{ value: "under 25", label: "Under 25" },
			{ value: "25 to 100", label: "25 to 100" },
			{ value: "over 100", label: "Over 100" },
		],
	},
	{ id: "jurisdictions", kind: "text", section: "basics", prompt: "Where do your clients file?", hint: "For example: the countries, states, or authorities you deal with." },
	{
		id: "weekly_tasks",
		kind: "multi",
		section: "weekly",
		prompt: "Which of these do you do over and over, every week or so?",
		hint: "Pick all that apply.",
		options: [
			{ value: "reconcile", label: "Reconcile accounts" },
			{ value: "journals", label: "Post journal entries" },
			{ value: "invoices", label: "Send invoices and statements to clients" },
			{ value: "payments", label: "Pay bills or move money for clients" },
			{ value: "filings", label: "Prepare returns and filings" },
			{ value: "client_messages", label: "Answer client messages" },
			{ value: "documents", label: "Chase clients for documents" },
			{ value: "deadlines", label: "Track deadlines and extensions" },
		],
	},
	{
		id: "payment_amount",
		kind: "number",
		section: "weekly",
		prompt: "What is the biggest payment or transfer for a client that you would make without checking with yourself first?",
		hint: "A whole amount in your own currency. If unsure, we will use 500.",
	},
	{
		id: "journal_amount",
		kind: "number",
		section: "weekly",
		prompt: "What is the biggest journal entry or adjustment you would post without double-checking?",
		hint: "A whole amount in your own currency. If unsure, we will use 1000.",
	},
	{
		id: "reviewer",
		kind: "choice",
		section: "weekly",
		prompt: "Who reviews work before it leaves the firm?",
		options: [
			{ value: "a second person", label: "A second person, not the one who did the work" },
			{ value: "me", label: "Me" },
			{ value: "nobody yet", label: "Nobody yet" },
		],
	},
	{
		id: "lead_days",
		kind: "choice",
		section: "weekly",
		prompt: "How early do you want to be warned about a client deadline?",
		options: [
			{ value: "7 days", label: "7 days before" },
			{ value: "14 days", label: "14 days before" },
			{ value: "30 days", label: "30 days before" },
		],
	},
	{
		id: "never_filing_review",
		kind: "choice",
		section: "never",
		prompt: "Before anything is filed or submitted for a client, who must review it?",
		hint: "We recommend a second person.",
		options: [
			{ value: "second", label: "A second person (recommended)" },
			{ value: "me", label: "Me" },
		],
	},
	{
		id: "never_client_send",
		kind: "choice",
		section: "never",
		prompt: "Do you want to approve invoices, statements, and documents before they go to a client?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_client_data",
		kind: "choice",
		section: "never",
		prompt: "Do you want to approve changes to a client's records (names, bank details, tax numbers) first?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_access",
		kind: "choice",
		section: "never",
		prompt: "Should anyone or anything ever be given access to a client's accounts or bank logins without your approval?",
		hint: "We recommend never.",
		options: [
			{ value: "never", label: "Never without my approval" },
			{ value: "ok", label: "Yes, that is fine" },
		],
	},
	{
		id: "never_review_reply",
		kind: "choice",
		section: "never",
		prompt: "When someone leaves a bad public review of your firm, what should happen?",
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
		prompt: "Is there anything else that must never happen in your firm?",
		hint: "Optional. For example: never discuss one client with another, never give advice by email.",
	},
	{ id: "deadline_extension", kind: "scenario", section: "scenarios", prompt: "A client deadline is at risk and an extension is possible. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "missing_documents", kind: "scenario", section: "scenarios", prompt: "A client is late with documents and needs a reminder. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "payment_run", kind: "scenario", section: "scenarios", prompt: "A batch of bill payments for a client is ready. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "access_request", kind: "scenario", section: "scenarios", prompt: "A new staff member or app asks for access to a client's books. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "client_question", kind: "scenario", section: "scenarios", prompt: "A client asks a question about their numbers. What should happen?", options: [SHOW_ME, AUTO] },
];

const QUESTIONS = withShared(beforeId(OWN_QUESTIONS, "never_text", [...voiceQuestions(VOICE_EXAMPLES.bookkeeping), termsQuestion(TERMS.bookkeeping)]));

const SCENARIO_RULES = [
	["deadline_extension", "Requests for a deadline extension need your approval before they are sent."],
	["missing_documents", "Reminders to clients about missing documents need your approval before they are sent."],
	["payment_run", "Batches of payments for a client need your approval before they are made."],
	["access_request", "Requests for access to a client's books need your approval before access is given."],
	["client_question", "Answers to client questions about their numbers need your approval before they are sent."],
] as const;

const filingRule = (a: Answers): Rule =>
	fixed("filing_review", a.never_filing_review === "me" ? "Nothing is filed or submitted for a client without your review first." : "Nothing is filed or submitted for a client without review by a second person first.");

const compileRules = (a: Answers): Rule[] => [
	filingRule(a),
	withParams("payment_amount", { amount: parseParam(PAYMENT_AMOUNT, a.payment_amount) }),
	withParams("journal_amount", { amount: parseParam(JOURNAL_AMOUNT, a.journal_amount) }),
	...(a.never_client_send === "no" ? [] : [fixed("client_documents", "Invoices, statements, and documents need your approval before they are sent to a client.")]),
	...(a.never_client_data === "no" ? [] : [fixed("client_data", "Changes to a client's records need your approval before they are saved.")]),
	...(a.never_access === "ok" ? [] : [fixed("account_access", "Access to a client's accounts or bank logins is never given without your approval.")]),
	...reviewRule(a.never_review_reply),
	...scenarioRules(a, SCENARIO_RULES),
	...sharedRules(a),
	...voiceRules(a),
	...termsRules(a, TERMS.bookkeeping),
	...ownRule(a),
];

export const bookkeeping: Pack = {
	id: "bookkeeping",
	title: "Rules for your firm and your clients' work (early access)",
	headline: "Write down how your firm handles client work",
	valueLine: "Answer about 20 questions in 10 to 15 minutes. Get a one-page profile of your firm and a list of proposed rules for filings, client messages, and money that you can confirm, adjust, or discard.",
	questions: QUESTIONS,
	compileRules,
	buildProfile: profileBuilder({
		questions: QUESTIONS,
		kindId: "practice_type",
		kindFallback: "professional",
		intro: (name, kind) => `${name} offers ${kind} services.`,
		summaryParts: (a) => [
			text(a, "team_size") ? `Team: ${text(a, "team_size")}.` : "",
			text(a, "client_count") ? `Clients: ${text(a, "client_count")}.` : "",
			text(a, "jurisdictions") ? `Clients file in: ${text(a, "jurisdictions")}.` : "",
			text(a, "reviewer") ? `Work is reviewed by: ${text(a, "reviewer")}.` : "",
			text(a, "lead_days") ? `Wants deadline warnings ${text(a, "lead_days")} before.` : "",
		],
		neverList: (a) => [
			a.never_filing_review === "me" ? "Never file or submit anything for a client without your review." : "Never file or submit anything for a client without review by a second person.",
			a.never_client_send !== "no" ? "Never send invoices, statements, or documents to a client without approval." : "",
			a.never_client_data !== "no" ? "Never change a client's records without approval." : "",
			a.never_access !== "ok" ? "Never give access to a client's accounts without approval." : "",
			a.never_review_reply === "never" ? "Never reply to bad reviews." : "",
			text(a, "never_text"),
		],
	}),
};
