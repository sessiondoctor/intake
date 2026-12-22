import type { Group, Status } from "./types";

type Words = Record<Exclude<Status, "fail" | "optional" | "not-applicable">, string> & ({ fail: string } | { optional: string }) & { "not-applicable"?: string };

// Sentences for the owner. Plain words, statements only, no claim about ranking, safety or rules.
export const COPY = {
	"robots-file": {
		group: "found",
		pass: "The site has a robots.txt file, the page that tells visiting programs where they may go.",
		fail: "The site has no usable robots.txt file, so visiting programs get no instructions.",
		"could-not-check": "The robots.txt file could not be checked.",
	},
	"ai-crawlers": {
		group: "found",
		pass: "No well known AI crawler is turned away from the site.",
		fail: "At least one well known AI crawler is turned away from the site. If that is a choice, nothing needs to change.",
		"could-not-check": "The rules for AI crawlers could not be checked.",
	},
	sitemap: {
		group: "found",
		pass: "The site has a sitemap, a list of its pages that a program can read.",
		fail: "The site has no readable sitemap, so a program has no list of its pages.",
		"could-not-check": "The sitemap could not be checked.",
	},
	"llms-txt": {
		group: "found",
		pass: "The site has an llms.txt file, a short map written for AI tools.",
		fail: "The site has no llms.txt file. No AI vendor has confirmed that it reads this file, so it is a small extra.",
		"could-not-check": "The llms.txt file could not be checked.",
	},
	"ard-file": {
		group: "found",
		pass: "The site lists its resources for AI agents in an ard.json file.",
		optional: "The site has no ard.json file. This list for AI agents is new and optional, so nothing needs to change.",
		"could-not-check": "The ard.json file could not be checked.",
	},
	"ard-pointer": {
		group: "found",
		pass: "The site points AI agents to its resource list.",
		optional: "Nothing on the site points AI agents to a resource list. This pointer is new and optional, so nothing needs to change.",
		"could-not-check": "The pointer to a resource list could not be checked.",
	},
	"mcp-card": {
		group: "found",
		pass: "The site describes its AI tool server in a card that agents can read.",
		optional: "The site has no card that describes an AI tool server. Most small business sites do not need one.",
		"could-not-check": "The AI tool server card could not be checked.",
	},
	canonical: {
		group: "found",
		pass: "The home page names its one official address.",
		fail: "The home page does not name its one official address.",
		"could-not-check": "The official address of the home page could not be checked.",
	},
	"open-graph": {
		group: "found",
		pass: "The home page carries the title and description that programs use to show a link preview.",
		fail: "The home page is missing the title or description that programs use to show a link preview.",
		"could-not-check": "The link preview tags could not be checked.",
	},
	"structured-data": {
		group: "read",
		pass: "The home page carries structured data that a program can read without guessing.",
		fail: "The home page has no structured data that a program can read.",
		"could-not-check": "The structured data could not be checked.",
	},
	"business-type": {
		group: "read",
		pass: "The structured data says what kind of business this is.",
		fail: "The structured data does not say what kind of business this is.",
		"could-not-check": "The business type could not be checked.",
	},
	"fact-name": {
		group: "read",
		pass: "The business name is written as text on the home page.",
		fail: "The business name is not written as text on the home page. A name inside a picture cannot be read by a program.",
		"could-not-check": "The business name could not be checked.",
	},
	"fact-services": {
		group: "read",
		pass: "The services are written as text on the home page.",
		fail: "No list of services was found as text on the home page.",
		"could-not-check": "The services could not be checked.",
	},
	"fact-hours": {
		group: "read",
		pass: "Opening hours are written as text on the home page.",
		fail: "No opening hours were found as text on the home page. Hours inside a picture cannot be read by a program.",
		"could-not-check": "The opening hours could not be checked.",
		"not-applicable": "This looks like a software site, so a list of opening hours is not expected here and is not counted as a failure.",
	},
	"fact-phone": {
		group: "read",
		pass: "A phone number is written as text on the home page.",
		fail: "No phone number was found as text on the home page. A number inside a picture cannot be read by a program.",
		"could-not-check": "The phone number could not be checked.",
		"not-applicable": "This looks like a software site, so a phone number is not expected here and is not counted as a failure.",
	},
	"fact-email": {
		group: "read",
		pass: "An email address is written as text on the home page.",
		fail: "No email address was found as text on the home page.",
		"could-not-check": "The email address could not be checked.",
	},
	"fact-address": {
		group: "read",
		pass: "A street address is written as text on the home page.",
		fail: "No street address was found as text on the home page. An address inside a picture cannot be read by a program.",
		"could-not-check": "The street address could not be checked.",
		"not-applicable": "This looks like a software site, so a street address is not expected here and is not counted as a failure.",
	},
	headings: {
		group: "read",
		pass: "The home page has one main heading and the other headings follow in order.",
		fail: "The headings on the home page are out of order or the main heading is missing or repeated.",
		"could-not-check": "The headings could not be checked.",
	},
	"no-js-text": {
		group: "read",
		pass: "The home page carries its words in the page itself, so a program that does not run scripts can read them.",
		fail: "The home page carries almost no words in the page itself. A program that does not run scripts sees an empty page.",
		"could-not-check": "The text of the home page could not be checked.",
	},
	"alt-text": {
		group: "read",
		pass: "Every picture on the home page has a text description or is marked as decoration.",
		fail: "Some pictures on the home page have no text description, so a program cannot tell what they show.",
		"could-not-check": "The picture descriptions could not be checked.",
	},
	"contact-route": {
		group: "acted-on",
		pass: "A program can reach the business through a phone link, an email link or a form that needs no human-only step.",
		fail: "No contact route that a program can use was found. A form behind a captcha or a login stops a program.",
		"could-not-check": "The contact route could not be checked.",
	},
} satisfies Record<string, Words & { group: Group }>;

export type FindingId = keyof typeof COPY;

export const NOT_CHECKED: string[] = [
	"Content that only appears after JavaScript runs.",
	"Page speed.",
	"Accessibility beyond text descriptions of pictures.",
	"Whether the content is good, true or up to date.",
	"Anything behind a login.",
	"Pages other than the home page and the files named in this report.",
	"Whether any AI tool actually uses these files.",
];
