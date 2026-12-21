import { profileBuilder, text } from "../logic/profile";
import { fixed, humanRule, ownRule, reviewRule, scenarioRules } from "../logic/rules";
import type { Rule } from "../logic/rules";
import type { Answers, Question } from "../logic/types";
import { TERMS, USER_DATA_QUESTION, afterId, beforeId, termsQuestion, termsRules, userDataRules } from "./gapcontent";
import { sharedRules, withShared } from "./shared";
import type { Pack } from "./types";

const ASK_FIRST = { value: "approve", label: "Ask me first" };
const GO_AHEAD = { value: "auto", label: "Go ahead without asking" };
const YES_RECOMMENDED = [
	{ value: "yes", label: "Yes, ask me first (recommended)" },
	{ value: "no", label: "No, that is fine" },
];
const NEVER_RECOMMENDED = [
	{ value: "never", label: "Never without my approval" },
	{ value: "ok", label: "Yes, that is fine" },
];

const DEFAULT_DONE = "the tests pass and it is reviewed";
const DEFAULT_REPORT = "after each piece of work";

const ANSWERS_TO: Record<string, string> = {
	me: "you",
	lead: "the lead agent, which then tells you",
	named: "the named person for that area",
	unsure: "you",
};

const scenario = (id: string, prompt: string, approve: string, auto: string): Question => ({
	id,
	kind: "scenario",
	section: "scenarios",
	prompt,
	options: [
		{ ...ASK_FIRST, label: approve },
		{ ...GO_AHEAD, label: auto },
	],
});

const OWN_QUESTIONS: readonly Question[] = [
	{ id: "business_name", kind: "text", section: "basics", prompt: "What is the name of your project or agent team?" },
	{
		id: "project_kind",
		kind: "choice",
		section: "basics",
		prompt: "What kind of software is it?",
		options: [
			{ value: "web app", label: "Web app or website" },
			{ value: "mobile app", label: "Mobile app" },
			{ value: "library", label: "Library or developer tool" },
			{ value: "internal tools", label: "Internal tools or automation" },
			{ value: "agent team", label: "An agent team or agentic harness" },
			{ value: "other", label: "Something else" },
		],
	},
	{
		id: "team_setup",
		kind: "choice",
		section: "basics",
		prompt: "Who does the work?",
		options: [
			{ value: "just me and one agent", label: "Just me and one agent" },
			{ value: "a few people and agents", label: "A few people, each with agents" },
			{ value: "many agents under supervision", label: "Many agents that people supervise" },
			{ value: "an agent team that runs mostly on its own", label: "An agent team that runs mostly on its own" },
		],
	},
	{
		id: "environments",
		kind: "choice",
		section: "basics",
		prompt: "Which environments does the project have?",
		options: [
			{ value: "production only", label: "Production only" },
			{ value: "staging and production", label: "Staging and production" },
			{ value: "development, staging, and production", label: "Development, staging, and production" },
			{ value: "no production yet", label: "No production yet" },
		],
	},
	{
		id: "answers_to",
		kind: "choice",
		section: "basics",
		prompt: "Who do the agents answer to?",
		hint: "Pick the one who gets the report and decides when an agent is stuck.",
		options: [
			{ value: "me", label: "Me" },
			{ value: "lead", label: "A lead agent that I supervise" },
			{ value: "named", label: "A named person for each area" },
			{ value: "unsure", label: "Not decided yet" },
		],
	},
	{
		id: "weekly_tasks",
		kind: "multi",
		section: "weekly",
		prompt: "Which of these happen over and over, every week or so?",
		hint: "Pick all that apply.",
		options: [
			{ value: "features", label: "Build features" },
			{ value: "bugfix", label: "Fix bugs" },
			{ value: "tests", label: "Write and run tests" },
			{ value: "deploys", label: "Deploy releases" },
			{ value: "dependencies", label: "Update dependencies" },
			{ value: "triage", label: "Triage issues and requests" },
			{ value: "docs", label: "Write documentation and release notes" },
			{ value: "monitoring", label: "Watch alerts and logs" },
		],
	},
	{
		id: "spend_limit",
		kind: "number",
		section: "weekly",
		prompt: "What is the most (in dollars per day) that cloud, paid APIs, and model tokens may cost before an agent must ask you?",
		hint: "A whole number above 0. Leave it blank to be asked about all spending.",
	},
	{
		id: "done_definition",
		kind: "choice",
		section: "weekly",
		prompt: "What counts as done for a piece of work?",
		options: [
			{ value: DEFAULT_DONE, label: "The tests pass and it is reviewed" },
			{ value: "it is merged to the main branch", label: "It is merged to the main branch" },
			{ value: "it runs on staging and is checked", label: "It runs on staging and is checked" },
			{ value: "it runs in production and is checked", label: "It runs in production and is checked" },
		],
	},
	{
		id: "report_style",
		kind: "choice",
		section: "weekly",
		prompt: "When should an agent report what it did and what comes next?",
		options: [
			{ value: DEFAULT_REPORT, label: "After each piece of work" },
			{ value: "at the end of each session", label: "At the end of each session" },
			{ value: "once a day", label: "Once a day" },
		],
	},
	{
		id: "never_destructive",
		kind: "choice",
		section: "never",
		prompt: "Should an agent ask you before anything destructive: dropping data, deleting files or branches, force pushes, or running migrations?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_secrets_ci",
		kind: "choice",
		section: "never",
		prompt: "Should an agent ask you before it changes secrets, access permissions, or the build and release pipeline?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_customer_message",
		kind: "choice",
		section: "never",
		prompt: "Should an agent ever send an email or message to your customers or users on its own?",
		hint: "We recommend never.",
		options: NEVER_RECOMMENDED,
	},
	{
		id: "never_post_public",
		kind: "choice",
		section: "never",
		prompt: "Should an agent ever post publicly on its own, for example a social post, a public issue comment, or a release announcement?",
		hint: "We recommend never.",
		options: NEVER_RECOMMENDED,
	},
	{
		id: "never_shared_state",
		kind: "choice",
		section: "never",
		prompt: "Should an agent ask first before it touches another agent's work, or something shared such as a common branch, queue, or database?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_brand",
		kind: "choice",
		section: "never",
		prompt: "Should an agent ask you before it changes the product brand: the logo, colours, fonts, or brand wording (name, tagline, slogans)?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_review_reply",
		kind: "choice",
		section: "never",
		prompt: "When someone posts a bad review or a public complaint about the product, what should happen?",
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
		prompt: "Is there anything else that must never happen in your project?",
		hint: "Optional. For example: never touch the billing code, never edit files under vendor.",
	},
	scenario("agent_blocked", "An agent is blocked and cannot continue. What should happen?", "It stops and asks me before it works around the block", "It tries another route and tells me afterward"),
	scenario("agent_handoff", "Work moves from one agent to another. What should happen?", "Show me the handoff before the next agent starts", "Let the agents hand off on their own"),
	scenario("agent_idle", "An agent finishes and has nothing assigned. What should happen?", "It reports that it is free and asks me what is next", "It picks the next item from the backlog"),
	scenario("dependency_update", "A major dependency update is ready. What should happen?", "Ask me first", "Merge it without asking"),
];

const QUESTIONS = withShared(beforeId(afterId(OWN_QUESTIONS, "never_customer_message", [USER_DATA_QUESTION]), "never_text", [termsQuestion(TERMS.software)]));

const SCENARIO_RULES = [
	["agent_blocked", "An agent that is blocked stops and asks you before it works around the block."],
	["agent_handoff", "Handoffs from one agent to another need your approval before the next agent starts."],
	["agent_idle", "An agent with nothing assigned says it is free and asks you what is next; it does not pick its own work."],
	["dependency_update", "Major dependency updates need your approval before they are merged."],
] as const;

// A positive whole number of dollars per day, or 0 when the answer is blank or not usable.
const parseSpend = (v: unknown): number => {
	const n = typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
	return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 0;
};

const spendRule = (v: unknown): Rule => {
	const limit = parseSpend(v);
	return fixed(
		"spend",
		limit > 0
			? `Spending on cloud, paid APIs, and model tokens above ${limit} dollars a day needs your approval.`
			: "Any spending on cloud, paid APIs, and model tokens needs your approval.",
	);
};

const compileRules = (a: Answers): Rule[] => [
	fixed("prod_deploy", "Deploys to production always need your approval."),
	...(a.never_destructive === "no" ? [] : [fixed("destructive", "Destructive actions (dropping data, deleting, force pushes, migrations) need your approval first.")]),
	...(a.never_secrets_ci === "no" ? [] : [fixed("secrets_ci", "Changes to secrets, access permissions, and the build and release pipeline need your approval first.")]),
	spendRule(a.spend_limit),
	...(a.never_customer_message === "ok" ? [] : [fixed("customer_message", "Messages to customers or users are never sent by an agent without your approval.")]),
	...(a.never_post_public === "ok" ? [] : [fixed("public_post", "Public posts and announcements are never made by an agent without your approval.")]),
	...(a.never_shared_state === "no" ? [] : [fixed("shared_state", "An agent asks before it touches another agent's work or shared state such as a common branch, queue, or database.")]),
	...(a.never_brand === "no" ? [] : [fixed("brand_change", "Changes to the product logo, colours, fonts, or brand wording (name, tagline, slogans) need your approval first.")]),
	...reviewRule(a.never_review_reply),
	fixed("done", `Work counts as done only when ${text(a, "done_definition") || DEFAULT_DONE}.`),
	fixed("report_back", `When an agent finishes work it reports what it did and what comes next, ${text(a, "report_style") || DEFAULT_REPORT}.`),
	fixed("no_silent_wait", "An agent never waits silently. When it stops, it says why and what it needs."),
	fixed("answer_next", "Anything an agent said was coming next is answered: it is done, or it is still open with a reason."),
	humanRule("separate_javascript", "Keep JavaScript in separate files. Never put script inside a page or an inline handler."),
	fixed("escalation", `An agent that is blocked says so and asks ${ANSWERS_TO[text(a, "answers_to")] ?? ANSWERS_TO.me} instead of guessing.`),
	...scenarioRules(a, SCENARIO_RULES),
	...sharedRules(a),
	...termsRules(a, TERMS.software),
	...userDataRules(a),
	...ownRule(a),
];

export const software: Pack = {
	id: "software",
	title: "Rules for your software project and agents (early access)",
	headline: "Write down how your agents and your releases should run",
	valueLine: "Answer about 20 questions in 10 to 15 minutes. Get a one-page profile of your project and a list of proposed rules you can confirm, adjust, or discard.",
	questions: QUESTIONS,
	compileRules,
	buildProfile: profileBuilder({
		questions: QUESTIONS,
		kindId: "project_kind",
		kindFallback: "software",
		intro: (name, kind) => `${name} is a project of kind: ${kind}.`,
		summaryParts: (a) => [
			text(a, "team_setup") ? `Work is done by: ${text(a, "team_setup")}.` : "",
			text(a, "environments") ? `Environments: ${text(a, "environments")}.` : "",
			text(a, "answers_to") ? `Agents answer to: ${ANSWERS_TO[text(a, "answers_to")] ?? ANSWERS_TO.me}.` : "",
			text(a, "done_definition") ? `Done means ${text(a, "done_definition")}.` : "",
			text(a, "report_style") ? `Agents report ${text(a, "report_style")}.` : "",
		],
		neverList: (a) => [
			"Never deploy to production without approval.",
			a.never_destructive !== "no" ? "Never run destructive actions without approval." : "",
			a.never_secrets_ci !== "no" ? "Never change secrets, permissions, or the release pipeline without approval." : "",
			a.never_customer_message !== "ok" ? "Never message customers or users without approval." : "",
			a.never_post_public !== "ok" ? "Never post publicly without approval." : "",
			a.never_shared_state !== "no" ? "Never touch another agent's work or shared state without asking." : "",
			a.never_brand !== "no" ? "Never change the product logo, colours, fonts, or brand wording without approval." : "",
			a.never_review_reply === "never" ? "Never reply to bad reviews." : "",
			"Never wait silently; say why work stopped and what is needed.",
			text(a, "never_text"),
		],
	}),
};
