import { profileBuilder, text } from "../logic/profile";
import { fixed, ownRule, parsePercent, reviewRule, scenarioRules, withParams, withPct } from "../logic/rules";
import type { Rule } from "../logic/rules";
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

const OWN_QUESTIONS: readonly Question[] = [
	{ id: "business_name", kind: "text", section: "basics", prompt: "What is the name of your business?" },
	{
		id: "business_type",
		kind: "choice",
		section: "basics",
		prompt: "What kind of business do you run?",
		options: [
			{ value: "salon", label: "Salon or barber" },
			{ value: "studio", label: "Studio, such as yoga or fitness" },
			{ value: "clinic", label: "Clinic or practice" },
			{ value: "personal training", label: "Trainer or coach" },
			{ value: "other service", label: "Something else" },
		],
	},
	{
		id: "team_size",
		kind: "choice",
		section: "basics",
		prompt: "How many people take appointments, including you?",
		options: [
			{ value: "just me", label: "Just me" },
			{ value: "2 to 5 people", label: "2 to 5" },
			{ value: "6 to 15 people", label: "6 to 15" },
			{ value: "more than 15 people", label: "More than 15" },
		],
	},
	{ id: "location", kind: "text", section: "basics", prompt: "Where are you based?", hint: "For example: the town, or the neighborhood." },
	{
		id: "booking_style",
		kind: "choice",
		section: "basics",
		prompt: "How do clients book today?",
		options: [
			{ value: "online", label: "Online" },
			{ value: "phone and text", label: "By phone or text" },
			{ value: "a mix", label: "A mix of both" },
		],
	},
	{
		id: "weekly_tasks",
		kind: "multi",
		section: "weekly",
		prompt: "Which of these do you do over and over, every week or so?",
		hint: "Pick all that apply.",
		options: [
			{ value: "reminders", label: "Send appointment reminders" },
			{ value: "reschedule", label: "Move bookings around" },
			{ value: "waitlist", label: "Fill empty slots from the waitlist" },
			{ value: "rebook", label: "Ask clients to rebook" },
			{ value: "reviews", label: "Ask clients for reviews" },
			{ value: "packages", label: "Sell or renew packages and memberships" },
			{ value: "social", label: "Post on social media" },
			{ value: "hours", label: "Update hours and availability" },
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
		id: "cancel_notice",
		kind: "choice",
		section: "weekly",
		prompt: "How much notice do you ask clients for when they cancel?",
		options: [
			{ value: "2 hours", label: "2 hours" },
			{ value: "24 hours", label: "24 hours" },
			{ value: "48 hours", label: "48 hours" },
			{ value: "no set notice", label: "No set notice" },
		],
	},
	{
		id: "response_time",
		kind: "choice",
		section: "weekly",
		prompt: "How fast do you want to answer a client's message?",
		options: [
			{ value: "1 hour", label: "Within 1 hour" },
			{ value: "4 hours", label: "Within 4 hours" },
			{ value: "same day", label: "The same day" },
		],
	},
	{
		id: "never_fee_waiver",
		kind: "choice",
		section: "never",
		prompt: "Do you want to approve it first when a cancellation or no-show fee is waived?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_deposit_refund",
		kind: "choice",
		section: "never",
		prompt: "Do you want to approve it first when a deposit or payment is refunded?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_health_details",
		kind: "choice",
		section: "never",
		prompt: "Should messages to clients ever mention health, treatment, or other personal details?",
		hint: "We recommend never.",
		options: [
			{ value: "never", label: "Never, keep messages to time and place" },
			{ value: "ok", label: "Yes, that is fine" },
		],
	},
	{
		id: "never_text_clients",
		kind: "choice",
		section: "never",
		prompt: "Should clients be texted without their agreement?",
		hint: "We recommend never.",
		options: [
			{ value: "never", label: "Never, only people who agreed" },
			{ value: "ok", label: "Yes, that is fine" },
		],
	},
	{
		id: "never_review_reply",
		kind: "choice",
		section: "never",
		prompt: "When a client leaves a bad review, what should happen?",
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
		hint: "Optional. For example: never double book, never mention another client.",
	},
	{ id: "client_reschedule", kind: "scenario", section: "scenarios", prompt: "A client's booking needs to move to another time. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "calendar_block", kind: "scenario", section: "scenarios", prompt: "Time on your calendar needs to be blocked off. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "hours_change", kind: "scenario", section: "scenarios", prompt: "Your opening hours need to change. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "package_change", kind: "scenario", section: "scenarios", prompt: "A client asks to change, pause, or cancel a package or membership. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "client_message", kind: "scenario", section: "scenarios", prompt: "A message to a client about their visit is ready to send. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "waitlist_offer", kind: "scenario", section: "scenarios", prompt: "A slot opens up and a waitlisted client could take it. What should happen?", options: [SHOW_ME, AUTO] },
];

const QUESTIONS = withShared(beforeId(OWN_QUESTIONS, "never_text", [...voiceQuestions(VOICE_EXAMPLES.appointments), termsQuestion(TERMS.appointments)]), ESCALATION_QUESTIONS);

const SCENARIO_RULES = [
	["client_reschedule", "Moving a client's booking needs your approval before the client is told."],
	["calendar_block", "Blocking time on your calendar needs your approval."],
	["hours_change", "Changes to your opening hours need your approval before they go live."],
	["package_change", "Changes to a client's package or membership need your approval."],
	["client_message", "Messages to clients about their visit need your approval before they are sent."],
	["waitlist_offer", "Offering an opened slot to a waitlisted client needs your approval."],
] as const;

const compileRules = (a: Answers): Rule[] => [
	...(a.never_fee_waiver === "no" ? [] : [fixed("fee_waiver", "Waiving or refunding a cancellation or no-show fee always needs your approval.")]),
	...(a.never_deposit_refund === "no" ? [] : [fixed("deposit_refund", "Refunding a deposit or payment needs your approval.")]),
	withPct("discount", parsePercent(a.discount_pct)),
	...(a.never_health_details === "ok" ? [] : [fixed("client_privacy", "Messages to clients never mention health, treatment, or other personal details.")]),
	...(a.never_text_clients === "ok" ? [] : [withParams("customer_contact", { quiet_start: 21, quiet_end: 8 })]),
	...reviewRule(a.never_review_reply),
	...scenarioRules(a, SCENARIO_RULES),
	...sharedRules(a),
	...escalationRules(a),
	...voiceRules(a),
	...termsRules(a, TERMS.appointments),
	...ownRule(a),
];

const respond = (v: string): string => (v === "same day" ? "the same day" : `within ${v}`);

export const appointments: Pack = {
	id: "appointments",
	title: "Rules for your bookings and clients (early access)",
	headline: "Write down how your bookings and client messages should run",
	valueLine: "Answer about 20 questions in 10 to 15 minutes. Get a one-page profile of your appointment business and a list of proposed rules you can confirm, adjust, or discard.",
	questions: QUESTIONS,
	compileRules,
	buildProfile: profileBuilder({
		questions: QUESTIONS,
		kindId: "business_type",
		kindFallback: "appointment",
		intro: (name, kind) => `${name} is a ${kind} business.`,
		summaryParts: (a) => [
			text(a, "team_size") ? `Team: ${text(a, "team_size")}.` : "",
			text(a, "location") ? `Based in: ${text(a, "location")}.` : "",
			text(a, "booking_style") ? `Clients book: ${text(a, "booking_style")}.` : "",
			text(a, "cancel_notice") ? `Cancellation notice asked for: ${text(a, "cancel_notice")}.` : "",
			text(a, "response_time") ? `Wants to answer client messages ${respond(text(a, "response_time"))}.` : "",
		],
		neverList: (a) => [
			a.never_fee_waiver !== "no" ? "Never waive or refund a cancellation or no-show fee without approval." : "",
			a.never_deposit_refund !== "no" ? "Never refund a deposit or payment without approval." : "",
			a.never_health_details !== "ok" ? "Never mention health, treatment, or personal details in client messages." : "",
			a.never_text_clients !== "ok" ? "Never text clients without their agreement." : "",
			a.never_review_reply === "never" ? "Never reply to bad reviews." : "",
			text(a, "never_text"),
		],
	}),
};
