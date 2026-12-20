import { profileBuilder, text } from "../logic/profile";
import { fixed, humanRule, ownRule, parsePercent, withPct } from "../logic/rules";
import type { Rule } from "../logic/rules";
import type { Answers, Question } from "../logic/types";
import { SITE_SPEND_QUESTIONS, afterId, siteSpendRules } from "./gapcontent";
import { sharedRules, withShared } from "./shared";
import type { Pack } from "./types";

const SHOW_ME = { value: "approve", label: "Ask me first" };
const AUTO = { value: "auto", label: "Go ahead without asking" };
const YES_RECOMMENDED = [
	{ value: "yes", label: "Yes, I approve first (recommended)" },
	{ value: "no", label: "No, that is fine" },
];

const OWN_QUESTIONS: readonly Question[] = [
	{ id: "business_name", kind: "text", section: "basics", prompt: "What is the name of the business or the site?" },
	{
		id: "site_platform",
		kind: "choice",
		section: "basics",
		prompt: "Where does your site live?",
		hint: "The scan may have given a hint. Pick what you know.",
		options: [
			{ value: "wordpress", label: "WordPress" },
			{ value: "shopify", label: "Shopify" },
			{ value: "wix", label: "Wix" },
			{ value: "squarespace", label: "Squarespace" },
			{ value: "static", label: "Hand-built, in a git repository or uploaded to a host" },
			{ value: "unsure", label: "I am not sure" },
		],
	},
	{
		id: "site_control",
		kind: "choice",
		section: "basics",
		prompt: "Who controls the site account?",
		options: [
			{ value: "me", label: "I do" },
			{ value: "agency", label: "A web agency or developer" },
			{ value: "colleague", label: "Someone else in the business" },
			{ value: "unsure", label: "I am not sure" },
		],
	},
	{
		id: "weekly_tasks",
		kind: "multi",
		section: "weekly",
		prompt: "What do you change on the site most?",
		hint: "Pick all that apply.",
		options: [
			{ value: "text_images", label: "Text and images" },
			{ value: "prices", label: "Prices" },
			{ value: "new_pages", label: "New pages" },
			{ value: "blog", label: "Blog or news posts" },
			{ value: "forms", label: "Forms" },
			{ value: "navigation", label: "Menus and navigation" },
		],
	},
	{
		id: "price_pct",
		kind: "number",
		section: "weekly",
		showIf: { question: "weekly_tasks", includes: "prices" },
		prompt: "What is the biggest price change (in percent) you would make without checking with yourself first?",
		hint: "A number from 1 to 100. If unsure, we will use 10.",
	},
	{
		id: "go_live",
		kind: "choice",
		section: "weekly",
		prompt: "How fast should a change go live once it is approved?",
		options: [
			{ value: "same day", label: "The same day" },
			{ value: "within a week", label: "Within a week" },
			{ value: "no rush", label: "No rush" },
		],
	},
	{
		id: "never_legal",
		kind: "choice",
		section: "never",
		prompt: "Do you want to approve changes to the legal text and the footer first?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_contact",
		kind: "choice",
		section: "never",
		prompt: "Do you want to approve changes to contact details and forms first?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "never_brand",
		kind: "choice",
		section: "never",
		prompt: "Do you want to approve changes to the logo, colours, fonts, or brand wording (name, tagline, slogans) first?",
		hint: "We recommend that you approve first.",
		options: YES_RECOMMENDED,
	},
	{
		id: "approver",
		kind: "choice",
		section: "never",
		prompt: "Who approves changes to the site?",
		options: [
			{ value: "me", label: "I do" },
			{ value: "someone else", label: "Someone else" },
		],
	},
	{
		id: "never_text",
		kind: "text",
		section: "never",
		prompt: "Is there anything else that must never happen on your site?",
		hint: "Optional. For example: never remove the opening hours, never change the logo.",
	},
	{ id: "new_page", kind: "scenario", section: "scenarios", prompt: "A new page is ready to add to your site. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "price_change", kind: "scenario", section: "scenarios", prompt: "A price on your site needs to change. What should happen?", options: [SHOW_ME, AUTO] },
	{ id: "banner", kind: "scenario", section: "scenarios", prompt: "A banner announcing a promotion is ready. What should happen?", options: [SHOW_ME, AUTO] },
];

const QUESTIONS = withShared(afterId(OWN_QUESTIONS, "price_pct", SITE_SPEND_QUESTIONS));

const KIND_LABEL: Readonly<Record<string, string>> = {
	wordpress: "WordPress website",
	shopify: "Shopify website",
	wix: "Wix website",
	squarespace: "Squarespace website",
	static: "hand-built website",
};

const kindLabel = (kind: string): string => KIND_LABEL[kind] ?? "website on a platform not yet known";

// Missing answers fall back to asking for approval; only an explicit "auto" removes a scenario rule.
const unlessAuto = (a: Answers, id: string, rule: Rule): Rule[] => (a[id] === "auto" ? [] : [rule]);

const goLive = (v: string): string => (v === "same day" ? "the same day" : v === "no rush" ? "with no rush" : v);

const compileRules = (a: Answers): Rule[] => [
	withPct("price_change", parsePercent(a.price_pct)),
	...unlessAuto(a, "price_change", fixed("price_every", "Every price change needs your approval, even below the percent limit.")),
	fixed("legal_text", "Legal and footer text is never changed without text you have approved."),
	fixed("forms_contact", "Changes to website forms and contact details always need your approval."),
	...unlessAuto(a, "new_page", fixed("new_pages", "New pages need your approval before they are published.")),
	fixed("navigation", "Changes to the menu and navigation need your approval before they go live."),
	...unlessAuto(a, "banner", fixed("banner", "Promotion banners need your approval before they go on your site.")),
	fixed("brand_change", "Changes to the logo, colours, fonts, or brand wording (name, tagline, slogans) always need your approval."),
	humanRule("separate_javascript", "Keep JavaScript in separate files. Never put script inside a page or an inline handler."),
	...sharedRules(a),
	...siteSpendRules(a),
	...ownRule(a),
];

const profile = profileBuilder({
	questions: QUESTIONS,
	kindId: "site_platform",
	kindFallback: "unsure",
	intro: (name, kind) => `${name} is a ${kindLabel(kind)}.`,
	summaryParts: (a) => [
		text(a, "site_control") === "agency" ? "The site account is controlled by an agency or developer." : "",
		text(a, "site_control") === "colleague" ? "The site account is controlled by someone else in the business." : "",
		text(a, "approver") === "someone else" ? "Changes are approved by someone else." : "",
		text(a, "approver") === "me" ? "The owner approves changes." : "",
		text(a, "go_live") ? `Approved changes should go live ${goLive(text(a, "go_live"))}.` : "",
	],
	neverList: (a) => [
		"Never change legal or footer text without approved text.",
		"Never change contact details or forms without approval.",
		"Never change the logo, colours, fonts, or brand wording without approval.",
		text(a, "never_text"),
	],
});

export const site: Pack = {
	id: "site",
	scan: true,
	title: "Onboard your website for an agent (early access)",
	headline: "Set up your website so an agent can help, safely",
	valueLine: "Give us your site address. We look at the public pages, you confirm what we found, then answer about 12 questions in 15 minutes. Get a site profile, proposed change rules, and an access checklist.",
	questions: QUESTIONS,
	compileRules,
	buildProfile: (a) => ({ ...profile(a), kind: kindLabel(text(a, "site_platform")) }),
};
