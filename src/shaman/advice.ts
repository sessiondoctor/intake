import type { FindingId } from "../audit/copy";
import type { Finding, Group } from "../audit/types";

export type Effort = "Easy" | "Medium" | "Hard";

export type Advice = { id: FindingId; effort: Effort; todo: string };

// Easiest first in each group. The order decides the item shown first on the page and the order of failed items in the email.
// The efforts are estimates. The sentences go into the fix list for an agent: our own words only, never text read from the website.
export const ADVICE: readonly Advice[] = [
	{ id: "canonical", effort: "Easy", todo: "Add a canonical link tag to the head of the home page that names its one official address." },
	{ id: "open-graph", effort: "Easy", todo: "Add a title and a description for link previews (og:title and og:description) to the head of the home page." },
	{ id: "sitemap", effort: "Easy", todo: "Publish a sitemap.xml file that lists the public pages, and name it in robots.txt." },
	{ id: "robots-file", effort: "Easy", todo: "Publish a robots.txt file at the root of the website that says where visiting programs may go." },
	{ id: "ai-crawlers", effort: "Easy", todo: "The owner decides whether AI crawlers may visit. If they may, remove the robots.txt rules that turn them away." },
	{ id: "llms-txt", effort: "Easy", todo: "Publish an llms.txt file, a short plain text map of the website for AI tools. This is a small extra." },
	{ id: "fact-email", effort: "Easy", todo: "Write the contact email address as text on the home page." },
	{ id: "fact-phone", effort: "Easy", todo: "Write the phone number as text on the home page." },
	{ id: "fact-hours", effort: "Easy", todo: "Write the opening hours as text on the home page." },
	{ id: "fact-address", effort: "Easy", todo: "Write the street address as text on the home page." },
	{ id: "fact-name", effort: "Easy", todo: "Write the business name as text in the title and the main heading of the home page." },
	{ id: "alt-text", effort: "Medium", todo: "Give each picture that carries meaning a short text description (alt). Give decoration an empty one." },
	{ id: "headings", effort: "Medium", todo: "Use one main heading (h1) on the home page and keep the other headings in order, with no level skipped." },
	{ id: "fact-services", effort: "Medium", todo: "List the services as text on the home page, under a heading that says so." },
	{ id: "structured-data", effort: "Medium", todo: "Add structured data (JSON-LD with schema.org types) to the home page that describes the business." },
	{ id: "business-type", effort: "Medium", todo: "Name the kind of business in the structured data, with the closest schema.org type." },
	{ id: "no-js-text", effort: "Hard", todo: "Put the words of the home page in the HTML that the server sends, so they are there without running scripts." },
	{ id: "contact-route", effort: "Medium", todo: "Add a phone link, an email link or a form that works without a captcha or a login." },
];

const place = (id: string): number => {
	// A page without words is probably the cause of the other Read failures, so it comes before them.
	if (id === "no-js-text") return -1;
	const i = ADVICE.findIndex((a) => a.id === id);
	return i < 0 ? ADVICE.length : i;
};

export const adviceFor = (id: string): Advice | undefined => ADVICE.find((a) => a.id === id);

// Pure: the failed findings of one group, the one to fix first at the front.
export const failedIn = (findings: readonly Finding[], group: Group): Finding[] => findings.filter((f) => f.group === group && f.status === "fail").sort((a, b) => place(a.id) - place(b.id));
